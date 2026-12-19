/* CineGram accounts: Supabase Auth and optimistic, per-item three-way synchronization. */
(() => {
  'use strict';
  const config = window.CINEGRAM_SUPABASE || {};
  const url = String(config.url || '').replace(/\/$/, '');
  const key = String(config.key || '');
  const store = localStorage;
  const sessionKey = 'cinegram_account_session_v1';
  const guestKey = 'cinegram_account_guest_v1';
  const empty = () => ({ history: {}, watchlist: [] });
  const copy = value => JSON.parse(JSON.stringify(value));
  const parse = (key, fallback) => { try { return JSON.parse(store.getItem(key)) ?? fallback; } catch { return fallback; } };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const normalize = data => ({ history: data && typeof data.history === 'object' && !Array.isArray(data.history) && data.history || {}, watchlist: Array.isArray(data?.watchlist) ? data.watchlist : [] });
  const accountKey = id => 'cinegram_account_data_v1_' + id;
  const baseKey = id => 'cinegram_account_base_v1_' + id;
  const indexWatch = items => Object.fromEntries(items.filter(item => item && item.id != null).map(item => [String(item.id), item]));
  function mergeMap(base, local, remote) {
    const result = { ...remote };
    for (const id of new Set([...Object.keys(base), ...Object.keys(local)])) {
      if (!same(base[id], local[id])) {
        if (Object.prototype.hasOwnProperty.call(local, id)) result[id] = local[id];
        else delete result[id];
      }
    }
    return result;
  }
  function merge(base, local, remote) {
    return { history: mergeMap(base.history, local.history, remote.history),
      watchlist: Object.values(mergeMap(indexWatch(base.watchlist), indexWatch(local.watchlist), indexWatch(remote.watchlist))) };
  }
  let session = parse(sessionKey, null);
  let syncPromise = null, timer = null, generation = 0;
  const status = document.getElementById('account-status');
  const form = document.getElementById('account-form');
  const signed = document.getElementById('account-signed-in');
  const reset = document.getElementById('account-reset');
  const recoveryForm = document.getElementById('account-recovery');
  const confirmForm = document.getElementById('account-confirm');
  const email = document.getElementById('account-email');
  const password = document.getElementById('account-password');
  const ready = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) && !!key && !key.startsWith('sb_secret_');
  const setStatus = message => { status.textContent = message; };
  const el = id => document.getElementById(id);
  const validation = window.CinegramValidation;
  let mode = 'login', busy = false, pendingEmail = '', resendAt = 0, recoverySession = null;
  let captchaToken = '', captchaWidget = null, captchaLoading = false;
  const displayName = () => session?.user?.user_metadata?.nickname || 'Мой аккаунт';
  function renderCaptcha() {
    const container = el('account-captcha');
    if (!config.turnstileSiteKey || session || !['login', 'signup', 'recover', 'confirm'].includes(mode)) return;
    if (window.turnstile) {
      if (captchaWidget !== null) window.turnstile.remove(captchaWidget);
      captchaToken = '';
      captchaWidget = window.turnstile.render(container, { sitekey: config.turnstileSiteKey, theme: 'auto', size: 'flexible',
        callback: token => { captchaToken = token; },
        'expired-callback': () => { captchaToken = ''; },
        'error-callback': () => { captchaToken = ''; setStatus('Не удалось загрузить проверку. Проверьте соединение и попробуйте снова.'); } });
    } else if (!captchaLoading) {
      captchaLoading = true;
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true; script.onload = renderCaptcha;
      script.onerror = () => { captchaLoading = false; setStatus('Проверка безопасности недоступна. Попробуйте позже.'); };
      document.head.appendChild(script);
    }
  }
  function security() {
    if (config.turnstileSiteKey && !captchaToken) throw new Error('Пройдите проверку «Я не робот».');
    return { gotrue_meta_security: { captcha_token: captchaToken || undefined } };
  }
  function updateUI(message) {
    const authed = !!session;
    el('account-captcha').hidden = authed || mode === 'recovery';
    form.hidden = authed || !ready || !['login', 'signup', 'recover'].includes(mode);
    signed.hidden = !authed;
    reset.hidden = authed || mode !== 'login' || !ready;
    confirmForm.hidden = authed || mode !== 'confirm';
    recoveryForm.hidden = authed || mode !== 'recovery';
    el('account-switch').hidden = authed || !['login', 'signup', 'recover'].includes(mode);
    el('account-nickname-field').hidden = mode !== 'signup';
    el('account-nickname').required = mode === 'signup';
    el('account-repeat-field').hidden = mode !== 'signup';
    el('account-repeat').required = mode === 'signup';
    el('account-strength').hidden = mode !== 'signup';
    el('account-password-field').hidden = mode === 'recover';
    password.required = mode !== 'recover';
    password.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    el('account-title').textContent = authed ? displayName() : ({ login: 'С возвращением', signup: 'Создать аккаунт', confirm: 'Подтвердите почту', recover: 'Забыли пароль?', recovery: 'Новый пароль' })[mode];
    el('account-submit').textContent = mode === 'signup' ? 'Зарегистрироваться' : mode === 'recover' ? 'Получить код' : 'Войти';
    el('account-switch-label').textContent = mode === 'login' ? 'Нет аккаунта?' : 'Уже есть аккаунт?';
    el('account-signup').textContent = mode === 'login' ? 'Зарегистрируйтесь' : 'Войти';
    el('account-profile-email').textContent = session?.user?.email || '';
    setStatus(message || (!ready ? 'Вход временно недоступен.' : authed ? 'История и избранное доступны на ваших устройствах.' : mode === 'signup' ? 'Ваши фильмы и сериалы — на любом устройстве.' : 'Войдите, чтобы продолжить просмотр.'));
  }
  function switchMode(next, message) {
    mode = next; password.value = ''; el('account-repeat').value = '';
    el('account-strength-meter').value = 0;
    el('account-strength-text').textContent = 'Не менее 7 символов, a–z, A–Z, цифра и спецсимвол.';
    updateUI(message); renderCaptcha();
  }
  async function action(work) {
    if (busy) return;
    busy = true;
    const buttons = document.querySelectorAll('.account-card button');
    buttons.forEach(button => { button.disabled = true; });
    try { await work(); } catch (err) { showError(err); }
    finally { busy = false; buttons.forEach(button => { button.disabled = false; }); captchaToken = ''; if (captchaWidget !== null) window.turnstile.reset(captchaWidget); }
  }
  async function request(path, options = {}, token) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let response;
    try { response = await fetch(url + path, { ...options, signal: controller.signal, headers: { apikey: key, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers } }); } finally { clearTimeout(timeout); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const err = new Error(data.msg || data.message || data.error_description || data.error || `Ошибка ${response.status}`); err.code = data.error_code || data.code; throw err; }
    return data;
  }
  function saveSession(value) { session = value; store.setItem(sessionKey, JSON.stringify(value)); }
  async function accessToken() {
    if (!session) throw new Error('Войдите в аккаунт');
    if (Date.now() / 1000 >= (session.expires_at || 0) - 60) {
      const old = session;
      const fresh = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: old.refresh_token }) });
      if (session !== old) throw new Error('Сеанс изменился');
      saveSession({ ...fresh, expires_at: Math.floor(Date.now() / 1000) + fresh.expires_in });
    }
    return session.access_token;
  }
  async function rpc(name, body, token) { return request('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) }, token); }
  function changed() {
    if (!session) return;
    store.setItem(accountKey(session.user.id), JSON.stringify(window.CinegramAccountData.read()));
    clearTimeout(timer); timer = setTimeout(() => sync().catch(showError), 1200);
  }
  function showError(err) {
    const messages = { invalid_credentials: 'Неверная почта или пароль.', email_not_confirmed: 'Почта ещё не подтверждена. Завершите регистрацию кодом из письма.', otp_expired: 'Код неверный или истёк. Запросите новый код.', weak_password: 'Пароль не соответствует требованиям безопасности.', captcha_failed: 'Проверка безопасности не пройдена. Повторите её.', user_already_exists: 'Аккаунт уже существует. Войдите или восстановите пароль.' };
    const message = String(err.message);
    setStatus(messages[err.code] || (/security purposes|rate limit|too many requests/i.test(message) ? 'Слишком много запросов. Подождите минуту и попробуйте снова.' : /Failed to fetch|NetworkError|Load failed|abort/i.test(message) ? 'Нет соединения. Проверьте интернет и попробуйте снова.' : message));
  }

  function sync() {
    if (!session || !ready) return Promise.resolve();
    if (syncPromise) return syncPromise;
    const currentGeneration = generation;
    syncPromise = (async () => {
      const id = session.user.id;
      setStatus('Синхронизация…');
      for (let attempt = 0; attempt < 8; attempt++) {
        const token = await accessToken();
        const remoteRaw = await rpc('cinegram_read', {}, token);
        if (generation !== currentGeneration) return;
        const remote = normalize(remoteRaw);
        const base = normalize(parse(baseKey(id), empty()));
        const local = copy(window.CinegramAccountData.read());
        const merged = merge(base, local, remote);
        if (!same(merged, remote)) {
          const written = await rpc('cinegram_write', { expected_revision: remoteRaw.revision, new_history: merged.history, new_watchlist: merged.watchlist }, token);
          if (generation !== currentGeneration) return;
          if (!written) continue;
        }
        // Keep edits made while requests were in flight; they remain pending against the new base.
        const latest = copy(window.CinegramAccountData.read());
        const updated = merge(local, latest, merged);
        store.setItem(baseKey(id), JSON.stringify(merged));
        store.setItem(accountKey(id), JSON.stringify(updated));
        window.CinegramAccountData.write(updated);
        if (!same(updated, merged)) continue;
        updateUI('Синхронизировано · ' + displayName());
        return;
      }
      throw new Error('Слишком много одновременных изменений, повторите попытку');
    })().finally(() => { syncPromise = null; });
    return syncPromise;
  }
  async function adoptSession(result) {
    if (!result.access_token || !result.user) throw new Error('Не удалось открыть сессию. Повторите вход.');
    const guest = copy(window.CinegramAccountData.read());
    store.setItem(guestKey, JSON.stringify(guest));
    saveSession({ ...result, expires_at: Math.floor(Date.now() / 1000) + result.expires_in });
    generation++;
    const saved = parse(accountKey(session.user.id), null);
    const accountData = normalize(saved || guest);
    window.CinegramAccountData.write(accountData);
    store.setItem(accountKey(session.user.id), JSON.stringify(accountData));
    password.value = ''; el('account-repeat').value = ''; store.removeItem('cinegram_pending_email');
    updateUI(); await sync();
  }
  password.addEventListener('input', () => {
    const score = validation.passwordRules(password.value).filter(Boolean).length;
    el('account-strength-meter').value = score;
    el('account-strength-text').textContent = score === 5 ? 'Пароль соответствует требованиям.' : 'Нужно не менее 7 символов, a–z, A–Z, цифра и спецсимвол.';
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    return action(async () => {
      const address = email.value.trim();
      if (mode === 'signup') {
        const nickname = el('account-nickname').value.trim();
        if (!validation.validNickname(nickname)) throw new Error('Никнейм: 3–24 буквы, цифры или подчёркивания.');
        if (!validation.strongPassword(password.value)) throw new Error('Пароль должен содержать не менее 7 символов, a–z, A–Z, цифру и спецсимвол.');
        if (password.value !== el('account-repeat').value) throw new Error('Пароли не совпадают.');
        const result = await request('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email: address, password: password.value, data: { nickname }, ...security() }) });
        pendingEmail = address; store.setItem('cinegram_pending_email', address); resendAt = Date.now() + 60000;
        if (result.access_token) await adoptSession(result);
        else switchMode('confirm', 'Введите код, отправленный на ' + pendingEmail + '. Если аккаунт уже подтверждён — войдите.');
      } else if (mode === 'recover') {
        await request('/auth/v1/recover', { method: 'POST', body: JSON.stringify({ email: address, ...security() }) });
        pendingEmail = address; recoverySession = null;
        switchMode('recovery', 'Если аккаунт существует, код отправлен на ' + pendingEmail + '.');
      } else {
        await adoptSession(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: address, password: password.value, ...security() }) }));
      }
    });
  });
  el('account-signup').addEventListener('click', () => switchMode(mode === 'login' ? 'signup' : 'login'));
  confirmForm.addEventListener('submit', e => {
    e.preventDefault(); if (!confirmForm.reportValidity()) return;
    return action(async () => {
      await adoptSession(await request('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ email: pendingEmail, token: el('account-confirm-code').value.trim(), type: 'signup' }) }));
      el('account-confirm-code').value = '';
    });
  });
  el('account-resend').addEventListener('click', () => action(async () => {
    if (Date.now() < resendAt) throw new Error('Повторная отправка будет доступна через ' + Math.ceil((resendAt - Date.now()) / 1000) + ' сек.');
    await request('/auth/v1/resend', { method: 'POST', body: JSON.stringify({ email: pendingEmail, type: 'signup', ...security() }) });
    resendAt = Date.now() + 60000; setStatus('Новый код отправлен. Проверьте также папку «Спам».');
  }));
  el('account-confirm-back').addEventListener('click', () => { store.removeItem('cinegram_pending_email'); switchMode('login'); });
  el('account-recovery-back').addEventListener('click', () => { recoverySession = null; switchMode('login'); });
  reset.addEventListener('click', () => switchMode('recover', 'Укажите почту аккаунта — пришлём код восстановления.'));
  recoveryForm.addEventListener('submit', e => {
    e.preventDefault(); if (!recoveryForm.reportValidity()) return;
    return action(async () => {
      const value = el('account-new-password').value;
      if (!validation.strongPassword(value)) throw new Error('Пароль должен содержать не менее 7 символов, a–z, A–Z, цифру и спецсимвол.');
      if (value !== el('account-new-repeat').value) throw new Error('Пароли не совпадают.');
      if (!recoverySession) recoverySession = await request('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ email: pendingEmail, token: el('account-recovery-code').value.trim(), type: 'recovery' }) });
      await request('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ password: value }) }, recoverySession.access_token);
      el('account-new-password').value = ''; el('account-new-repeat').value = ''; el('account-recovery-code').value = '';
      recoverySession = null; switchMode('login', 'Пароль изменён. Войдите с новым паролем.');
    });
  });
  document.getElementById('account-sync').addEventListener('click', () => sync().catch(showError));
  document.getElementById('account-logout').addEventListener('click', async () => {
    if (!session) return;
    try { await sync(); } catch { /* Unsynced changes remain stored for this account. */ }
    const old = session;
    generation++; session = null; store.removeItem(sessionKey);
    clearTimeout(timer);
    window.CinegramAccountData.write(normalize(parse(guestKey, empty())));
    switchMode('login');
    request('/auth/v1/logout', { method: 'POST' }, old.access_token).catch(() => {});
  });
  window.addEventListener('online', () => sync().catch(showError));
  window.addEventListener('focus', () => sync().catch(showError));
  window.CinegramAccounts = { changed, sync };
  updateUI();
  pendingEmail = store.getItem('cinegram_pending_email') || '';
  if (!session && pendingEmail) switchMode('confirm', 'Введите код из письма на ' + pendingEmail + '.');
  else renderCaptcha();
  if (session && ready) sync().catch(showError);
})();
