'use strict';

// Known player origins returned by the current Kinogo and HDRezka resolvers.
// Keep exact hostnames; never follow or validate redirects on behalf of a client.
const PLAYER_HOSTS = new Set([
  'walking-as.allarknow.online',
  'etelstan-as.stravers.live',
  'cinemar.cc'
]);

function renderTvPlayer(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  let target;
  try { target = new URL(value); } catch { return null; }
  if (target.protocol !== 'https:' || target.username || target.password || target.port || !PLAYER_HOSTS.has(target.hostname)) return null;
  const safeUrl = target.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Плеер CineGram</title><style>html,body,iframe{width:100%;height:100%;margin:0;border:0;background:#000}body{overflow:hidden}</style>' +
    '</head><body><iframe src="' + safeUrl + '" title="Плеер" allow="autoplay; fullscreen; encrypted-media" allowfullscreen ' +
    'sandbox="allow-scripts allow-same-origin allow-forms"></iframe></body></html>';
  return { html, origin: target.origin };
}

function handleTvPlayer(req, res) {
  const result = renderTvPlayer(req.query.url);
  if (!result) return res.status(400).type('text').send('Плеер недоступен для телевизора');
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'origin');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-src " + result.origin + '; base-uri \'none\'; form-action \'none\'');
  return res.type('html').send(result.html);
}

module.exports = { renderTvPlayer, handleTvPlayer };
