'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const axios = require('axios');
const express = require('express');
const { getOwnMediaSources, handleDownloadList, handleDownload } = require('../providers/own-media');
const formatDownloadFilename = require('../public/download-filename');

test('download filenames preserve the title, season, episode, resolution and video extension', () => {
  assert.equal(formatDownloadFilename({ title: 'Большой Бак', quality: '1080p', filename: 'stream.mp4' }), 'Большой Бак - 1080p.mp4');
  assert.equal(formatDownloadFilename({ title: 'Тестовый сериал', season: 2, episode: 3, quality: '720', filename: 'file.webm' }), 'Тестовый сериал - S02E03 - 720p.webm');
  assert.equal(formatDownloadFilename({ title: 'Фильм: \\ /?\r\n', quality: 'Исходное', filename: 'file.mkv' }), 'Фильм - Исходное.mkv');
  assert(Buffer.byteLength(formatDownloadFilename({ title: '🎬'.repeat(100), season: 'Очень длинный сезон', episode: 12, quality: '2160p', filename: 'file.mp4' })) <= 255);
});

test('download links are limited to configured video files and support byte ranges', async t => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cinegram-download-'));
  const catalogue = path.join(tmp, 'catalogue.json');
  const media = path.join(__dirname, '..', 'public', 'media');
  const filename = `cinegram-test-${randomUUID()}.mp4`;
  const fixture = path.join(media, filename);
  const body = Buffer.from('0123456789');
  const previousCatalogue = process.env.CINEGRAM_MEDIA_CATALOG;
  const previousAdapter = axios.defaults.adapter;
  t.after(async () => {
    axios.defaults.adapter = previousAdapter;
    if (previousCatalogue === undefined) delete process.env.CINEGRAM_MEDIA_CATALOG;
    else process.env.CINEGRAM_MEDIA_CATALOG = previousCatalogue;
    await fs.rm(fixture, { force: true });
    await fs.rm(tmp, { recursive: true, force: true });
  });
  await fs.mkdir(media, { recursive: true });
  await fs.writeFile(fixture, body);
  await fs.writeFile(catalogue, JSON.stringify({ '123': [
    { type: 'video', streams: [
      { url: '/media/' + filename, season: 1, episode: 2, quality: '1080p' },
      { url: 'https://media.example.invalid/episode.mp4', season: 1, episode: 2, quality: '2160p' },
      { url: '/media/disabled.mp4', download: false },
      { url: '/media/stream.m3u8' }
    ] },
    { type: 'video', url: '/media/trailer.mp4', trailer: true },
    { type: 'hls', url: '/media/playlist.m3u8' },
    { type: 'hls', url: '/media/playlist-1080.m3u8', quality: '1080p', translation: 'Дубляж', season: 2, episode: 1, downloadFile: '/media/' + filename },
    { type: 'video', url: '/media/blocked.mp4', download: false }
  ] }));
  process.env.CINEGRAM_MEDIA_CATALOG = catalogue;
  const app = express();
  app.get('/api/downloads', handleDownloadList);
  app.get('/api/download', handleDownload);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const list = await (await fetch(origin + '/api/downloads?id=123')).json();
  assert.equal(list.downloads.length, 3);
  const local = list.downloads.find(item => item.quality === '1080p' && item.season === 1);
  const remote = list.downloads.find(item => item.quality === '2160p');
  const hls = list.downloads.find(item => item.season === 2);
  assert.equal(local.episode, 2);
  assert.equal(local.downloadFilename, filename);
  assert.equal((await getOwnMediaSources('123'))[0].streams[0].downloadUrl, local.downloadUrl);
  assert.equal(Object.hasOwn(local, 'url'), false);
  const playback = (await getOwnMediaSources('123')).find(source => source.streams[0].season === 2).streams[0];
  assert.equal(playback.downloadUrl, hls.downloadUrl);
  assert.equal(Object.hasOwn(playback, 'downloadTarget'), false);
  assert.deepEqual(Buffer.from(await (await fetch(origin + hls.downloadUrl)).arrayBuffer()), body);

  const download = await fetch(origin + local.downloadUrl);
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /attachment/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), body);
  const named = await fetch(origin + local.downloadUrl + '&' + new URLSearchParams({ title: 'Тестовый сериал' }));
  const disposition = named.headers.get('content-disposition');
  assert.equal(decodeURIComponent(disposition.split("filename*=UTF-8''")[1]), 'Тестовый сериал - S01E02 - 1080p.mp4');
  assert.deepEqual(Buffer.from(await named.arrayBuffer()), body);
  const partial = await fetch(origin + local.downloadUrl, { headers: { Range: 'bytes=2-5' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await partial.text(), '2345');

  axios.defaults.adapter = async config => {
    assert.equal(config.url, 'https://media.example.invalid/episode.mp4');
    assert.equal(config.headers.get('Range'), 'bytes=2-5');
    return { status: 206, statusText: 'Partial Content', config, data: Readable.from([Buffer.from('2345')]), headers: {
      'content-type': 'video/mp4', 'content-length': '4', 'content-range': 'bytes 2-5/10', 'accept-ranges': 'bytes'
    } };
  };
  const remotePartial = await fetch(origin + remote.downloadUrl, { headers: { Range: 'bytes=2-5' } });
  assert.equal(remotePartial.status, 206);
  assert.equal(await remotePartial.text(), '2345');
  const forged = await fetch(origin + '/api/download?id=123&key=' + '0'.repeat(64));
  assert.equal(forged.status, 404);
  assert.deepEqual(await (await fetch(origin + '/api/downloads?id=unknown')).json(), { downloads: [] });
});

test('HLS downloads require an opted-in catalogue entry and expose its resolution and audio choices', async t => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cinegram-hls-test-'));
  const catalogue = path.join(tmp, 'catalogue.json');
  const root = path.join(__dirname, '..', 'public', 'media');
  await fs.mkdir(root, { recursive: true });
  const media = await fs.mkdtemp(path.join(root, 'hls-test-'));
  const previousCatalogue = process.env.CINEGRAM_MEDIA_CATALOG;
  t.after(async () => {
    if (previousCatalogue === undefined) delete process.env.CINEGRAM_MEDIA_CATALOG;
    else process.env.CINEGRAM_MEDIA_CATALOG = previousCatalogue;
    await fs.rm(media, { recursive: true, force: true });
    await fs.rm(tmp, { recursive: true, force: true });
  });
  const url = name => '/media/' + path.basename(media) + '/' + name;
  const vod = '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\npart.ts\n#EXT-X-ENDLIST\n';
  await fs.writeFile(path.join(media, 'master.m3u8'), [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="voices",NAME="Original",DEFAULT=YES,URI="original.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="voices",NAME="Dub",DEFAULT=NO,URI="dub.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=320x180,AUDIO="voices"', '180.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360,AUDIO="voices"', '360.m3u8'
  ].join('\n'));
  for (const filename of ['180.m3u8', '360.m3u8', 'original.m3u8', 'dub.m3u8']) await fs.writeFile(path.join(media, filename), vod);
  await fs.writeFile(path.join(media, 'encrypted.m3u8'), vod.replace('#EXTM3U', '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"'));
  await fs.writeFile(path.join(media, 'live.m3u8'), vod.replace('#EXT-X-ENDLIST', ''));
  await fs.writeFile(catalogue, JSON.stringify({ '123': [{ type: 'hls', streams: [
    { url: url('master.m3u8'), season: 1, episode: 1, download: true },
    { url: url('360.m3u8'), season: 1, episode: 2 },
    { url: url('encrypted.m3u8'), season: 1, episode: 3, download: true },
    { url: url('live.m3u8'), season: 1, episode: 4, download: true }
  ] }] }));
  process.env.CINEGRAM_MEDIA_CATALOG = catalogue;
  const app = express();
  app.get('/api/downloads', handleDownloadList);
  app.get('/api/download', handleDownload);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const list = await (await fetch(origin + '/api/downloads?id=123')).json();
  assert.deepEqual(list.downloads.map(item => item.episode), [1, 3, 4]);
  assert.equal(list.downloads[0].downloadKind, 'hls');
  const master = origin + list.downloads[0].downloadUrl;
  const choices = await (await fetch(master + '&options=1')).json();
  assert.deepEqual(choices.variants.map(item => [item.height, item.audio || item.translation]), [[180, 'Original'], [180, 'Dub'], [180, 'Все озвучки'], [360, 'Original'], [360, 'Dub'], [360, 'Все озвучки']]);
  assert.equal(choices.variants.filter(item => item.allAudio).length, 2);
  assert.equal((await fetch(master + '&height=1080')).status, 422);
  assert.equal((await fetch(master + '&height=invalid')).status, 400);
  assert.equal((await fetch(master + '&height=360&allAudio=1&audio=Dub')).status, 400);
  for (const item of list.downloads.slice(1)) {
    assert.equal((await fetch(origin + item.downloadUrl + '&options=1')).status, 422);
    assert.equal((await fetch(origin + item.downloadUrl)).status, 422);
  }
});
