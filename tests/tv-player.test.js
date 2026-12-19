'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderTvPlayer } = require('../providers/tv-player');

test('TV player wrapper accepts only explicit HTTPS player hosts and escapes the iframe URL', () => {
  const result = renderTvPlayer('https://walking-as.allarknow.online/?token=a%22%3E%3Cscript%3E&other=b');
  assert.ok(result);
  assert.match(result.html, /src="https:\/\/walking-as\.allarknow\.online\/\?token=a%22%3E%3Cscript%3E&amp;other=b"/);
  assert.doesNotMatch(result.html, /<script/);
  assert.equal(result.origin, 'https://walking-as.allarknow.online');
  for (const bad of [
    'http://walking-as.allarknow.online/',
    'https://walking-as.allarknow.online.evil.example/',
    'https://walking-as.allarknow.online@evil.example/',
    'https://evil.example@walking-as.allarknow.online/',
    'https://walking-as.allarknow.online:444/',
    'javascript:alert(1)',
    'https://127.0.0.1/',
    'https://walking-as.allarknow.online/' + 'x'.repeat(4096),
    ['https://walking-as.allarknow.online/']
  ]) assert.equal(renderTvPlayer(bad), null, String(bad));
});

test('HTTP route emits a sandboxed page with restricted frame origin, not a redirect', async t => {
  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/tv-player?url=`;
  const accepted = await fetch(base + encodeURIComponent('https://etelstan-as.stravers.live/?token=x'));
  assert.equal(accepted.status, 200);
  assert.equal(accepted.headers.get('location'), null);
  assert.equal(accepted.headers.get('referrer-policy'), 'origin');
  assert.equal(accepted.headers.get('cache-control'), 'no-store');
  assert.match(accepted.headers.get('content-security-policy'), /frame-src https:\/\/etelstan-as\.stravers\.live/);
  assert.match(await accepted.text(), /sandbox="allow-scripts allow-same-origin allow-forms"/);
  const rejected = await fetch(base + encodeURIComponent('https://evil.example/'));
  assert.equal(rejected.status, 400);
});
