'use strict';

const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const axios = require('axios');
const formatDownloadFilename = require('../public/download-filename');

const run = promisify(execFile);
const mediaRoot = process.env.CINEGRAM_MEDIA_ROOT || path.join(__dirname, '..', 'public', 'media');
const localOrigin = 'https://cinegram.invalid';
const manifestLimit = 1024 * 1024;
const mediaExtension = /\.(?:ts|m4s|mp4|m4a|aac|mp3|mov|webm|mpeg|mpg)$/i;

class DownloadError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}

// Prefer the system executable. The Python package also supplies a compatible
// binary on developer machines where FFmpeg has already been installed that way.
let ffmpegPath;
async function findFfmpeg() {
  if (process.env.CINEGRAM_FFMPEG) return process.env.CINEGRAM_FFMPEG;
  if (ffmpegPath) return ffmpegPath;
  try {
    await run('ffmpeg', ['-version'], { timeout: 5000 });
    return ffmpegPath = 'ffmpeg';
  } catch {
    try {
      const { stdout } = await run('python3', ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], { timeout: 5000 });
      const binary = stdout.trim();
      await run(binary, ['-version'], { timeout: 5000 });
      return ffmpegPath = binary;
    } catch { throw new DownloadError('Для сборки HLS необходим FFmpeg', 503); }
  }
}

function resolveReference(reference, base) {
  const url = new URL(reference, base);
  if (url.protocol !== 'https:' || url.origin !== base.origin || url.username || url.password) {
    throw new DownloadError('Плейлист содержит неподдерживаемый адрес');
  }
  return url;
}

async function localPath(url) {
  const pathname = decodeURIComponent(url.pathname);
  if (!pathname.startsWith('/media/') || /[\r\n\x00]/.test(pathname)) throw new DownloadError('Неверный путь к видео');
  const root = await fs.realpath(mediaRoot);
  const file = await fs.realpath(path.join(root, pathname.slice('/media/'.length)));
  if (!file.startsWith(root + path.sep)) throw new DownloadError('Неверный путь к видео');
  return file;
}

async function readManifest(url, signal) {
  let text;
  if (url.origin === localOrigin) {
    const file = await localPath(url);
    if ((await fs.stat(file)).size > manifestLimit) throw new DownloadError('Плейлист слишком большой');
    text = await fs.readFile(file, { encoding: 'utf8', signal });
  } else {
    const response = await axios.get(url.href, { responseType: 'text', maxContentLength: manifestLimit, timeout: 15000, maxRedirects: 0, signal });
    text = response.data;
  }
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines[0] !== '#EXTM3U') throw new DownloadError('Источник не предоставил HLS-плейлист');
  for (const line of lines) {
    if (/^#EXT-X-(?:SESSION-)?KEY:/i.test(line) && attributes(line).METHOD !== 'NONE') {
      throw new DownloadError('Этот поток защищён и не предоставляется для сохранения');
    }
  }
  return lines;
}

function attributes(line) {
  return Object.fromEntries([...line.slice(line.indexOf(':') + 1).matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)].map(([, key, value]) => [key, value.replace(/^"|"$/g, '')]));
}

function masterVariants(lines) {
  const variants = lines.flatMap((line, index) => {
    if (!line.startsWith('#EXT-X-STREAM-INF:')) return [];
    const props = attributes(line);
    const uri = lines[index + 1];
    if (!uri || uri.startsWith('#')) throw new DownloadError('Некорректный список вариантов HLS');
    return [{ uri, height: Number(props.RESOLUTION?.split('x')[1]) || 0, bandwidth: Number(props.BANDWIDTH) || 0, audioGroup: props.AUDIO }];
  });
  const tracks = lines.filter(line => line.startsWith('#EXT-X-MEDIA:')).map(attributes).filter(track => track.TYPE === 'AUDIO');
  return { variants, tracks };
}

function completePlaylist(lines) {
  return lines.includes('#EXT-X-ENDLIST') && !lines.some(line => line.startsWith('#EXT-X-STREAM-INF:'));
}

function audioGroupTracks(variant, tracks) {
  return variant.audioGroup ? tracks.filter(track => track['GROUP-ID'] === variant.audioGroup && track.NAME) : [];
}

function canCombineAudio(tracks) {
  return tracks.length > 1 && tracks.filter(track => !track.URI).length <= 1;
}

async function mediaPlaylists(url, stream, { height, audio, allAudio, signal }) {
  const lines = await readManifest(url, signal);
  const declaredHeight = /^\d{3,4}p?$/i.test(String(stream.quality ?? '')) ? parseInt(stream.quality, 10) : 0;
  const { variants, tracks: audioTracks } = masterVariants(lines);
  if (!variants.length) {
    if (height && declaredHeight && height !== declaredHeight) throw new DownloadError('Выбранное качество недоступно для скачивания');
    if (audio && audio !== stream.translation) throw new DownloadError('Выбранная озвучка недоступна для скачивания');
    return { playlists: [{ url, lines }], mappings: [{ input: 0, optional: true, all: true }], height: declaredHeight || height };
  }

  const desired = height || declaredHeight;
  const compatible = variants.filter(variant => !desired || variant.height === desired).sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  if (!compatible.length) throw new DownloadError('Выбранное качество недоступно для скачивания');
  function chooseAudio(variant) {
    if (!variant.audioGroup) return audio && audio !== stream.translation ? undefined : [null];
    const tracks = audioGroupTracks(variant, audioTracks);
    if (allAudio) return canCombineAudio(tracks) ? tracks : undefined;
    const wanted = audio || stream.translation;
    const track = wanted ? tracks.find(track => track.NAME === wanted) || (!audio && tracks.length === 1 ? tracks[0] : undefined) :
      tracks.find(track => track.DEFAULT === 'YES') || tracks[0];
    return track ? [track] : undefined;
  }
  const selected = compatible.map(variant => ({ variant, tracks: chooseAudio(variant) })).find(item => item.tracks !== undefined);
  if (!selected) throw new DownloadError('Выбранная озвучка недоступна для скачивания');
  const { variant, tracks } = selected;
  const videoUrl = resolveReference(variant.uri, url);
  const playlists = [{ url: videoUrl, lines: await readManifest(videoUrl, signal) }];
  const mappings = [];
  for (const track of tracks) {
    let input = 0;
    if (track?.URI) {
      const audioUrl = resolveReference(track.URI, url);
      input = playlists.length;
      playlists.push({ url: audioUrl, lines: await readManifest(audioUrl, signal) });
    }
    mappings.push({ input, optional: !track, all: !track, name: track?.NAME, language: track?.LANGUAGE, default: track?.DEFAULT === 'YES' });
  }
  return { playlists, mappings, height: variant.height || declaredHeight || height };
}

async function handleHlsOptions(req, res, stream) {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  try {
    const url = new URL(stream.downloadTarget, localOrigin);
    const lines = await readManifest(url, controller.signal);
    const { variants, tracks } = masterVariants(lines);
    if (!variants.length) {
      if (!completePlaylist(lines)) throw new DownloadError('Скачивание доступно для завершённых HLS-записей');
      return res.json({ variants: [{ quality: stream.quality || '', translation: stream.translation || '' }] });
    }
    const choices = variants.flatMap(variant => {
      const height = variant.height || undefined;
      const quality = height ? height + 'p' : stream.quality || '';
      const audio = audioGroupTracks(variant, tracks);
      if (variant.audioGroup && !audio.length) return [];
      if (!audio.length) return [{ height, quality, translation: stream.translation || '', references: [variant.uri] }];
      const options = audio.map(track => ({ height, quality, audio: track.NAME, translation: track.NAME, references: [variant.uri, track.URI].filter(Boolean) }));
      if (canCombineAudio(audio)) options.push({ height, quality, allAudio: true, translation: 'Все озвучки', references: [variant.uri, ...audio.map(track => track.URI)].filter(Boolean) });
      return options;
    });
    const references = [...new Set(choices.flatMap(choice => choice.references))];
    const valid = new Set();
    for (let index = 0; index < references.length; index += 4) {
      await Promise.allSettled(references.slice(index, index + 4).map(async reference => {
        const playlist = await readManifest(resolveReference(reference, url), controller.signal);
        if (completePlaylist(playlist)) valid.add(reference);
      }));
      controller.signal.throwIfAborted();
    }
    const available = choices.filter(choice => choice.references.every(reference => valid.has(reference))).map(({ references, ...choice }) => choice);
    if (!available.length) throw new DownloadError('Нет доступных завершённых вариантов для скачивания');
    res.json({ variants: [...new Map(available.map(choice => [JSON.stringify(choice), choice])).values()] });
  } catch (error) {
    if (!res.destroyed) res.status(error.status || 502).json({ error: error instanceof DownloadError ? error.message : 'Не удалось получить варианты HLS' });
  }
}

async function mediaReference(reference, base, directory, cache, signal) {
  const url = resolveReference(reference, base);
  if (!mediaExtension.test(url.pathname)) throw new DownloadError('Неподдерживаемый формат сегмента HLS');
  if (cache.has(url.href)) return cache.get(url.href);
  const task = (async () => {
    let file;
    if (url.origin === localOrigin) {
      file = await localPath(url);
    } else {
      // Keep the converter offline. Fetch only validated same-origin resources,
      // without following redirects or passing along browser authentication.
      const name = createHash('sha256').update(url.href).digest('hex') + path.extname(url.pathname);
      file = path.join(directory, name);
      try {
        const response = await axios.get(url.href, { responseType: 'stream', timeout: 15000, maxRedirects: 0, signal });
        await pipeline(response.data, createWriteStream(file), { signal });
      } catch (error) {
        error.response?.data?.destroy?.();
        throw error;
      }
    }
    if (/["\r\n]/.test(file)) throw new DownloadError('Неверный путь к сегменту');
    return 'file:' + file;
  })();
  cache.set(url.href, task);
  return task;
}

// Rebuild the playlist with validated segment references. The converter never
// receives keys, nested playlists, or addresses taken from an embedded player.
async function writeMediaPlaylist({ url, lines }, filename, cache, signal) {
  let segmentCount = 0;
  const output = [];
  const references = [];
  for (const line of lines) {
    signal.throwIfAborted();
    if (!line.startsWith('#')) {
      references.push({ index: output.length, uri: line });
      output.push('');
      segmentCount++;
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const map = attributes(line);
      if (!map.URI) throw new DownloadError('Неверный сегмент инициализации HLS');
      references.push({ index: output.length, uri: map.URI, map });
      output.push('');
    } else if (/\bURI\s*=|^#EXT-X-(?:GAP(?:$|:)|PART:|PRELOAD-HINT:|DEFINE:)/i.test(line)) {
      throw new DownloadError('Плейлист содержит неподдерживаемые сегменты');
    } else {
      output.push(line);
    }
  }
  if (!segmentCount) throw new DownloadError('В плейлисте нет видео');
  const uris = [...new Set(references.map(reference => reference.uri))];
  // Four requests at a time keep downloads fast without opening a connection
  // for every segment of a feature-length film simultaneously.
  const resolved = new Map();
  for (let index = 0; index < uris.length; index += 4) {
    const batch = await Promise.allSettled(uris.slice(index, index + 4).map(async uri => {
      const file = await mediaReference(uri, url, path.dirname(filename), cache, signal);
      resolved.set(uri, file);
    }));
    const failed = batch.find(item => item.status === 'rejected');
    if (failed) throw failed.reason;
  }
  for (const reference of references) {
    const uri = resolved.get(reference.uri);
    output[reference.index] = reference.map ? `#EXT-X-MAP:URI="${uri}"${reference.map.BYTERANGE ? `,BYTERANGE="${reference.map.BYTERANGE}"` : ''}` : uri;
  }
  await fs.writeFile(filename, output.join('\n') + '\n', { signal });
}

async function handleHlsDownload(req, res, stream) {
  const requestedHeight = req.query.height;
  const height = requestedHeight === undefined ? 0 : Number(requestedHeight);
  const audio = req.query.audio;
  const allAudio = req.query.allAudio === '1';
  if ((requestedHeight != null && (typeof requestedHeight !== 'string' || !/^\d{1,4}$/.test(requestedHeight))) ||
      !Number.isInteger(height) || height < 0 || height > 4320 || (audio != null && (typeof audio !== 'string' || audio.length > 128)) ||
      (req.query.allAudio != null && !allAudio) || (allAudio && audio != null)) {
    return res.status(400).json({ error: 'Неверные параметры скачивания' });
  }
  const controller = new AbortController();
  const { signal } = controller;
  res.once('close', () => controller.abort());
  let directory;
  try {
    const url = new URL(stream.downloadTarget, localOrigin);
    const { playlists, mappings, height: selectedHeight } = await mediaPlaylists(url, stream, { height, audio, allAudio, signal });
    if (playlists.some(({ lines }) => !completePlaylist(lines))) {
      throw new DownloadError('Скачивание доступно для завершённых HLS-записей');
    }
    const ffmpeg = await findFfmpeg();
    const fallback = height ? stream.downloadFilename.replace(/\.mp4$/i, `-${height}p.mp4`) : stream.downloadFilename;
    const filename = formatDownloadFilename({ title: req.query.title, season: stream.season, episode: stream.episode,
      quality: selectedHeight ? selectedHeight + 'p' : stream.quality || (typeof req.query.nameQuality === 'string' ? req.query.nameQuality : ''), filename: fallback });
    if (req.method === 'HEAD') return res.attachment(filename).type('video/mp4').end();
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cinegram-hls-'));
    const args = ['-nostdin', '-v', 'error', '-y'];
    const cache = new Map();
    for (const [index, playlist] of playlists.entries()) {
      const input = path.join(directory, `input-${index}.m3u8`);
      await writeMediaPlaylist(playlist, input, cache, signal);
      args.push('-protocol_whitelist', 'file', '-i', input);
    }
    const output = path.join(directory, 'video.mp4');
    args.push('-map', '0:v:0');
    for (const mapping of mappings) args.push('-map', `${mapping.input}:a${mapping.all ? '' : ':0'}${mapping.optional ? '?' : ''}`);
    const defaultAudio = Math.max(0, mappings.findIndex(mapping => mapping.default));
    for (const [index, mapping] of mappings.entries()) {
      if (mapping.name) args.push(`-metadata:s:a:${index}`, `title=${mapping.name}`, `-metadata:s:a:${index}`, `handler_name=${mapping.name}`);
      if (/^[a-z]{3}$/i.test(mapping.language || '')) args.push(`-metadata:s:a:${index}`, `language=${mapping.language.toLowerCase()}`);
      if (mappings.length > 1) args.push(`-disposition:a:${index}`, index === defaultAudio ? 'default' : '0');
    }
    args.push('-c', 'copy', '-movflags', '+faststart', output);
    await run(ffmpeg, args, { signal, maxBuffer: 1024 * 1024 });
    if (!res.destroyed) {
      await new Promise(resolve => res.download(output, filename, error => {
        if (error && !res.headersSent && !res.destroyed) res.status(error.statusCode || 500).json({ error: 'Не удалось сохранить видеофайл' });
        resolve();
      }));
    }
  } catch (error) {
    if (!res.headersSent && !res.destroyed) res.status(error.status || 502).json({ error: error instanceof DownloadError ? error.message : 'Не удалось собрать видео из HLS' });
  } finally {
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { handleHlsDownload, handleHlsOptions };
