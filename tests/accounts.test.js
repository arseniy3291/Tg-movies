const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function environment({ local, base, remote, onRead, onWrite, authenticated = true, authFetch, config = {}, turnstile }) {
  const user = { id: 'user1', email: 'user@example.com' };
  const values = new Map([
    ['cinegram_account_session_v1', JSON.stringify(authenticated ? { user, access_token: 'token', refresh_token: 'refresh', expires_at: Date.now() / 1000 + 3600 } : null)],
    ['cinegram_account_base_v1_user1', JSON.stringify(base)]
  ]);
  const handlers = {};
  const elements = new Map();
  for (const match of fs.readFileSync('public/index.html', 'utf8').matchAll(/id="(account-[^"]+)"/g)) {
    const id = match[1];
    elements.set(id, { hidden: false, value: '', textContent: '', validity: { valid: true }, reportValidity: () => true, addEventListener: (event, handler) => { handlers[id + ':' + event] = handler; } });
  }
  let current = structuredClone(local);
  let cloud = structuredClone(remote);
  const context = {
    window: { turnstile, CINEGRAM_SUPABASE: { url: 'https://example.supabase.co', key: 'public-key', ...config }, CinegramValidation: require('../public/account-validation'), addEventListener() {}, CinegramAccountData: { read: () => current, write: v => { current = structuredClone(v); } } },
    document: { getElementById: id => elements.get(id), querySelectorAll: () => [] },
    localStorage: { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) },
    location: { hash: '', pathname: '/', search: '' }, history: {}, URLSearchParams, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      if (url.includes("/auth/") && authFetch) return { ok: true, json: async () => authFetch(url, JSON.parse(options.body)) };
      let result;
      if (url.endsWith('cinegram_read')) { result = structuredClone(cloud); if (onRead) onRead({ current, cloud }); }
      else if (url.endsWith('cinegram_write')) {
        const data = JSON.parse(options.body);
        if (onWrite) onWrite({ current, cloud });
        result = cloud.revision === data.expected_revision;
        if (result) cloud = { revision: cloud.revision + 1, history: data.new_history, watchlist: data.new_watchlist };
      } else result = {};
      return { ok: true, json: async () => result };
    }
  };
  vm.runInNewContext(fs.readFileSync('public/accounts.js', 'utf8'), context);
  return { sync: () => context.window.CinegramAccounts.sync(), current: () => current, cloud: () => cloud, handlers, values, elements };
}
test('merges offline edits, remote additions and local deletions', async () => {
  const env = environment({
    base: { history: { old: { url: 'old' } }, watchlist: [{ id: 1 }] },
    local: { history: { local: { url: 'local' } }, watchlist: [] },
    remote: { revision: 3, history: { old: { url: 'old' }, remote: { url: 'remote' } }, watchlist: [{ id: 1 }, { id: 2 }] }
  });
  await env.sync();
  assert.deepEqual(JSON.parse(JSON.stringify(env.current())), { history: { remote: { url: 'remote' }, local: { url: 'local' } }, watchlist: [{ id: 2 }] });
  assert.equal(env.cloud().revision, 4);
});
test('first login merges local records into remote records', async () => {
  const env = environment({ base: { history: {}, watchlist: [] }, local: { history: { a: { url: 'a' } }, watchlist: [{ id: 1 }] }, remote: { revision: 0, history: { b: { url: 'b' } }, watchlist: [{ id: 2 }] } });
  await env.sync();
  assert.deepEqual(Object.keys(env.current().history).sort(), ['a', 'b']);
  assert.deepEqual(Array.from(env.current().watchlist, x => x.id).sort(), [1, 2]);
});

test('retries a concurrent cloud update without losing either change', async () => {
  let first = true;
  const env = environment({ base: { history: {}, watchlist: [] }, local: { history: { a: { url: 'a' } }, watchlist: [] }, remote: { revision: 0, history: {}, watchlist: [] }, onWrite: ({ cloud }) => { if (first) { first = false; cloud.revision++; cloud.history.b = { url: 'b' }; } } });
  await env.sync();
  assert.deepEqual(Object.keys(env.current().history).sort(), ['a', 'b']);
  assert.equal(env.cloud().revision, 2);
});
test('preserves local edits made while a request is in flight', async () => {
  let first = true;
  const env = environment({ base: { history: {}, watchlist: [] }, local: { history: { a: { url: 'a' } }, watchlist: [] }, remote: { revision: 0, history: {}, watchlist: [] }, onWrite: ({ current }) => { if (first) { first = false; current.history.b = { url: 'b' }; } } });
  await env.sync();
  assert.deepEqual(Object.keys(env.cloud().history).sort(), ['a', 'b']);
});

test('registration rejects mismatched passwords before sending a request', async () => {
  let calls = 0;
  const env = environment({ authenticated: false, local: {history:{},watchlist:[]}, base: {}, remote: {}, authFetch: () => { calls++; } });
  env.handlers['account-signup:click']();
  for (const [id, value] of Object.entries({ 'account-email':'test@example.invalid', 'account-nickname':'Киноман_1', 'account-password':'StrongPass123!', 'account-repeat':'Different123!' })) env.elements.get(id).value = value;
  await env.handlers['account-form:submit']({preventDefault(){}});
  assert.equal(calls, 0);
  assert.match(env.elements.get('account-status').textContent, /не совпадают/);
});
test('signup clears passwords and confirmation adopts verified session without a second login', async () => {
  const calls = [];
  const env = environment({ authenticated: false, local: {history:{},watchlist:[]}, base: {}, remote: {revision:0,history:{},watchlist:[]}, authFetch: (url, body) => {
    calls.push({url, body});
    return url.endsWith('/verify') ? { access_token:'verified-token', refresh_token:'refresh', expires_in:3600, user: {id:'user1',email:'test@example.invalid',user_metadata:{nickname:'Киноман_1'}} } : {user:{id:'user1'}};
  }});
  env.handlers['account-signup:click']();
  for (const [id, value] of Object.entries({ 'account-email':'test@example.invalid', 'account-nickname':'Киноман_1', 'account-password':'Ab1!cde', 'account-repeat':'Ab1!cde' })) env.elements.get(id).value = value;
  await env.handlers['account-form:submit']({preventDefault(){}});
  assert.equal(calls[0].body.password, 'Ab1!cde');
  assert.equal(calls[0].body.data.nickname, 'Киноман_1');
  assert.equal(env.elements.get('account-password').value, '');
  assert.equal(env.elements.get('account-confirm').hidden, false);
  env.elements.get('account-confirm-code').value = '123456';
  await env.handlers['account-confirm:submit']({preventDefault(){}});
  assert.equal(calls.length, 2);
  assert.equal(env.elements.get('account-title').textContent, 'Киноман_1');
  assert.equal(env.elements.get('account-signed-in').hidden, false);
});
test('password and nickname validation', () => {
  const v = require('../public/account-validation');
  for (const value of ['Ab1!cd', 'longpassword1!', 'LONGPASSWORD1!', 'LongPassword!!', 'LongPassword12']) assert.equal(v.strongPassword(value), false);
  assert.equal(v.strongPassword('Ab1!cde'), true);
  assert.equal(v.strongPassword('LongPassword12!'), true);
  assert.equal(v.validNickname('Киноман_1'), true);
  for (const value of ['ab', '<script>', 'A'.repeat(25), 'two words']) assert.equal(v.validNickname(value), false);
});

test('CAPTCHA blocks signup until solved and token is sent to Supabase', async () => {
  let callbacks, calls = [];
  const turnstile = {render: (container, options) => { callbacks = options; return 1; }, remove(){}, reset(){}};
  const env = environment({authenticated:false,local:{history:{},watchlist:[]},base:{},remote:{},config:{turnstileSiteKey:'public-test-key'},turnstile,authFetch:(url, body)=>{calls.push(body);return {user:{}};}});
  env.handlers['account-signup:click']();
  for (const [id, value] of Object.entries({'account-email':'test@example.invalid','account-nickname':'Киноман_1','account-password':'StrongPass123!','account-repeat':'StrongPass123!'})) env.elements.get(id).value=value;
  await env.handlers['account-form:submit']({preventDefault(){}});
  assert.equal(calls.length,0);
  callbacks.callback('captcha-proof');
  await env.handlers['account-form:submit']({preventDefault(){}});
  assert.equal(calls[0].gotrue_meta_security.captcha_token,'captcha-proof');
  assert.equal(env.elements.get('account-confirm').hidden,false);
});
