'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const axios = require('axios');
const { handleHlsDownload, handleHlsOptions } = require('./hls-download');
const formatDownloadFilename = require('../public/download-filename');

// Only explicitly configured media owned by or licensed to the operator is
// returned. No requests are made to extract streams from other players.
function mediaURL(value) {
  if (typeof value !== 'string') return '';
  if (value.startsWith('/media/') && !value.includes('..') && !value.includes('\\')) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function normalizeStream(stream, defaultType) {
  if (!stream || typeof stream !== 'object') return null;
  const url = mediaURL(stream.url);
  const type = stream.type || defaultType || 'video';
  if (!url || !['video', 'hls'].includes(type)) return null;
  const result = { url, type };
  for (const field of ['version', 'season', 'episode', 'translation', 'quality']) {
    if (typeof stream[field] === 'string' || typeof stream[field] === 'number') result[field] = stream[field];
  }
  if (Array.isArray(stream.subtitles)) {
    result.subtitles = stream.subtitles.flatMap(subtitle => {
      const url = mediaURL(subtitle?.url);
      return url ? [{ url, language: String(subtitle.language || 'ru'), label: String(subtitle.label || 'Субтитры') }] : [];
    });
  }
  if (Array.isArray(stream.segments)) {
    result.segments = stream.segments.flatMap(segment => {
      const start = Number(segment?.start);
      const end = Number(segment?.end);
      return ['intro', 'credits'].includes(segment?.kind) && Number.isFinite(start) && Number.isFinite(end) &&
        start >= 0 && end > start ? [{ kind: segment.kind, start, end }] : [];
    });
  }
  if (Array.isArray(stream.thumbnails)) {
    result.thumbnails = stream.thumbnails.flatMap(thumbnail => {
      const url = mediaURL(thumbnail?.url);
      const start = Number(thumbnail?.start);
      const end = Number(thumbnail?.end);
      return url && Number.isFinite(start) && Number.isFinite(end) &&
        start >= 0 && end > start ? [{ url, start, end }] : [];
    });
  }
  return result;
}

function downloadDetails(id, stream, downloadFile, allowHlsDownload) {
  const isHls = stream.type === 'hls' || /\.m3u8$/i.test(new URL(stream.url, 'https://cinegram.invalid').pathname);
  const hls = downloadFile == null && isHls && allowHlsDownload;
  const playbackFile = hls || !isHls ? stream.url : '';
  const target = downloadFile != null ? mediaURL(downloadFile) : playbackFile;
  if (!target) return null;
  const url = new URL(target, 'https://cinegram.invalid');
  if (!hls && !/\.(mp4|webm|mov|m4v|mkv)$/i.test(url.pathname)) return null;
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return null; }
  if (target.startsWith('/media/') && !pathname.startsWith('/media/')) return null;
  const basename = path.basename(pathname).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const filename = hls ? (basename.replace(/\.m3u8$/i, '') || 'video') + '.mp4' : basename;
  const hash = createHash('sha256').update(JSON.stringify(stream));
  if (target !== stream.url) hash.update('\n' + target);
  const key = hash.digest('hex');
  return {
    downloadUrl: '/api/download?' + new URLSearchParams({ id, key }),
    downloadFilename: filename,
    downloadTarget: target,
    ...(hls ? { downloadKind: 'hls' } : {})
  };
}

async function getOwnMediaSources(id, includeDownloadTarget = false) {
  if (!id) return [];
  const file = process.env.CINEGRAM_MEDIA_CATALOG || path.join(__dirname, '..', 'media-sources.json');
  let catalogue;
  try { catalogue = JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const entries = Object.hasOwn(catalogue, id) ? catalogue[id] : [];
  if (!Array.isArray(entries)) return [];
  return entries.flatMap(entry => {
    if (!entry || !['video', 'hls'].includes(entry.type)) return [];
    const streams = (Array.isArray(entry.streams) ? entry.streams : [entry]).flatMap(variant => {
      const stream = normalizeStream(variant, entry.type);
      if (!stream) return [];
      const download = !entry.trailer && entry.download !== false && variant.download !== false &&
        downloadDetails(id, stream, variant.downloadFile, variant.download === true || entry.download === true);
      if (!download) return [stream];
      const { downloadTarget, ...details } = download;
      return [{ ...stream, ...details, ...(includeDownloadTarget ? { downloadTarget } : {}) }];
    });
    return streams.length ? [{ name: String(entry.name || 'CineGram'), type: entry.type, streams, trailer: entry.trailer === true }] : [];
  });
}

async function downloadableStreams(id) {
  const sources = await getOwnMediaSources(id, true);
  const downloads = sources.filter(source => !source.trailer).flatMap(source => source.streams
    .filter(stream => stream.downloadUrl).map(stream => ({ name: source.name, ...stream })));
  return [...new Map(downloads.map(stream => [stream.downloadUrl, stream])).values()];
}

async function handleDownloadList(req, res) {
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  if (!id) return res.status(400).json({ error: 'Требуется ID фильма' });
  res.setHeader('Cache-Control', 'no-store');
  const streams = await downloadableStreams(id);
  // Only metadata and the catalogue-issued download link are exposed here.
  res.json({ downloads: streams.map(({ name, version, season, episode, translation, quality, downloadUrl, downloadFilename, downloadKind }) => ({
    name, version, season, episode, translation, quality, downloadUrl, downloadFilename, downloadKind
  })) });
}

async function handleDownload(req, res) {
  const { id, key } = req.query;
  if (typeof id !== 'string' || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) {
    return res.status(400).json({ error: 'Неверная ссылка для скачивания' });
  }
  const downloadUrl = '/api/download?' + new URLSearchParams({ id, key });
  const stream = (await downloadableStreams(id)).find(item => item.downloadUrl === downloadUrl);
  if (!stream) return res.status(404).json({ error: 'Файл недоступен для скачивания' });
  res.setHeader('Cache-Control', 'private, no-store');
  if (stream.downloadKind === 'hls') {
    return req.query.options === '1' ? handleHlsOptions(req, res, stream) : handleHlsDownload(req, res, stream);
  }
  const filename = formatDownloadFilename({
    title: req.query.title, season: stream.season, episode: stream.episode,
    quality: stream.quality || (typeof req.query.nameQuality === 'string' ? req.query.nameQuality : ''),
    filename: stream.downloadFilename
  });

  if (stream.downloadTarget.startsWith('/media/')) {
    const pathname = decodeURIComponent(new URL(stream.downloadTarget, 'https://cinegram.invalid').pathname);
    if (!pathname.startsWith('/media/')) return res.sendStatus(404);
    return res.download(pathname.slice('/media/'.length), filename, {
      root: process.env.CINEGRAM_MEDIA_ROOT || path.join(__dirname, '..', 'public', 'media')
    }, error => {
      if (error && !res.headersSent) res.status(error.statusCode || 500).json({ error: 'Файл недоступен' });
    });
  }

  // Remote files must be explicit entries in the operator's own media catalogue.
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  try {
    const response = await axios({
      url: stream.downloadTarget, method: req.method === 'HEAD' ? 'HEAD' : 'GET', responseType: 'stream',
      signal: controller.signal, timeout: 15000, maxRedirects: 0, decompress: false,
      headers: { 'Accept-Encoding': 'identity', ...(req.headers.range ? { Range: req.headers.range } : {}) },
      validateStatus: status => [200, 206, 416].includes(status)
    });
    if (response.status === 416) {
      response.data.destroy();
      if (response.headers['content-range']) res.setHeader('Content-Range', response.headers['content-range']);
      return res.sendStatus(416);
    }
    if (!/^(video\/|application\/octet-stream)/i.test(response.headers['content-type'] || '')) {
      response.data.destroy();
      return res.status(502).json({ error: 'Источник не предоставил видеофайл' });
    }
    res.attachment(filename);
    res.status(response.status);
    for (const header of ['content-length', 'content-range', 'accept-ranges', 'content-type']) {
      if (response.headers[header] != null) res.setHeader(header, response.headers[header]);
    }
    if (req.method === 'HEAD') { response.data.destroy(); return res.end(); }
    await pipeline(response.data, res);
  } catch (error) {
    error.response?.data?.destroy?.();
    if (!res.headersSent && !res.destroyed) res.status(502).json({ error: 'Файл временно недоступен' });
  }
}

module.exports = { getOwnMediaSources, handleDownloadList, handleDownload };
