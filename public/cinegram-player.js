'use strict';

(() => {
  const icons = {
    play: '<path fill="currentColor" stroke="none" d="M8 5v14l12-7z"/>',
    pause: '<path d="M9 5v14M15 5v14" stroke-width="3"/>',
    back: '<path d="M3 10a9 9 0 1 1 2 7M3 4v6h6"/><text x="12" y="16" font-size="8" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">10</text>',
    forward: '<path d="M21 10a9 9 0 1 0-2 7M21 4v6h-6"/><text x="12" y="16" font-size="8" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">10</text>',
    volume: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
    muted: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    fullscreen: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>',
    exitFullscreen: '<path d="M3 9h6V3m12 6h-6V3M9 21v-6H3m12 6v-6h6"/>',
    pip: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>'
  };

  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
  const time = seconds => {
    if (!Number.isFinite(seconds)) return '00:00';
    const n = Math.max(0, Math.floor(seconds));
    const min = Math.floor(n / 60) % 60;
    const sec = String(n % 60).padStart(2, '0');
    return n >= 3600 ? `${Math.floor(n / 3600)}:${String(min).padStart(2, '0')}:${sec}` : `${String(min).padStart(2, '0')}:${sec}`;
  };

  const preferencesKey = 'cinegram_player_preferences_v1';
  const lowPower = /Tizen|webOS|SMART-TV/i.test(navigator.userAgent) ||
    matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4);

  function loadPreferences() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(preferencesKey) || '{}') || {}; } catch {}
    return {
      volume: Number.isFinite(saved.volume) ? Math.max(0, Math.min(1, saved.volume)) : 1,
      muted: saved.muted === true,
      speed: [0.5, 0.75, 1, 1.25, 1.5, 2].includes(saved.speed) ? saved.speed : 1,
      quality: typeof saved.quality === 'string' ? saved.quality : 'Авто',
      autoplay: saved.autoplay !== false
    };
  }

  function storePreferences(preferences) {
    try { localStorage.setItem(preferencesKey, JSON.stringify(preferences)); } catch {}
  }

  function episodeKey(season, episode) {
    return episode == null || episode === '' ? '' : String(season ?? '') + ':' + String(episode);
  }

  function safeMediaURL(value, allowBlob = false) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value, location.origin);
      if (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === location.origin) || (allowBlob && url.protocol === 'blob:')) return url;
    } catch {}
    return null;
  }

  function downloadURL(value) {
    const url = safeMediaURL(value);
    return url?.origin === location.origin && url.pathname === '/api/download' ? url.href : null;
  }

  function getStreams(source) {
    if (!source || !['video', 'hls'].includes(source.type)) return [];
    const variants = Array.isArray(source.streams) ? source.streams : [source];
    return variants.flatMap(variant => {
      const stream = { ...source, ...variant };
      const url = safeMediaURL(stream.url, source.localFile === true);
      if (!url || !['video', 'hls'].includes(stream.type)) return [];
      return [{ ...stream, url: url.href, hls: stream.type === 'hls' || /\.m3u8$/i.test(url.pathname) }];
    });
  }

  function isUnreleased(seasons, season, episode) {
    if (!Array.isArray(seasons)) return false;
    const schedule = seasons.find(item => String(item.number) === String(season));
    if (!Array.isArray(schedule?.unreleased) || !schedule.unreleased.length) return false;
    // During an ongoing season, only advertise episodes confirmed by its release schedule.
    return schedule.unreleased.some(number => String(number) === String(episode)) ||
      (Array.isArray(schedule.episodes) && !schedule.episodes.some(number => String(number) === String(episode)));
  }

  function mediaKey(stream) {
    return JSON.stringify([stream.version, stream.season, stream.episode].map(value => String(value ?? '')));
  }

  function savedMediaKey(resume) {
    if (!resume) return null;
    // Older history entries serialized season and episode as numbers or strings.
    try {
      const key = JSON.parse(resume.mediaKey);
      if (Array.isArray(key) && key.length === 3) return JSON.stringify(key.map(value => String(value ?? '')));
    } catch {}
    return mediaKey(resume);
  }

  function sourceKey(source) {
    return JSON.stringify([source.type, source.source || '', source.name || '']);
  }

  const minimumQuality = 1080;

  function qualityHeight(label) {
    const value = String(label ?? '').trim().toLowerCase();
    const dimensions = value.match(/\d{3,5}\s*[x×]\s*(\d{3,5})/);
    if (dimensions) return Number(dimensions[1]);
    const resolution = value.match(/(?:^|\D)(\d{3,4})\s*p\b/) || value.match(/^(\d{3,4})$/);
    if (resolution) return Number(resolution[1]);
    if (/\b8\s*k\b/.test(value)) return 4320;
    if (/\b(?:4\s*k|uhd)\b/.test(value)) return 2160;
    if (/\b(?:2\s*k|qhd)\b/.test(value)) return 1440;
    if (/\b(?:full[ -]?hd|fhd)\b/.test(value)) return 1080;
    if (/^hd$/.test(value)) return 720;
    return 0;
  }

  function bestQualityOption(options, preferred) {
    const known = options.filter(option => qualityHeight(option.label) > 0);
    return known.sort((a, b) => qualityHeight(b.label) - qualityHeight(a.label) ||
      Number(b.label === preferred) - Number(a.label === preferred))[0];
  }

  function bestQualityStream(streams, candidate, preferred, allowOtherVoice = false) {
    if (!candidate) return candidate;
    const equivalent = streams.filter(stream => mediaKey(stream) === mediaKey(candidate) &&
      (allowOtherVoice || String(stream.translation ?? '') === String(candidate.translation ?? '')));
    const best = bestQualityOption(equivalent.map(stream => ({ label: String(stream.quality ?? ''), value: stream })), preferred);
    return best?.value || candidate;
  }

  function matchingStream(streams, resume) {
    const matches = streams.filter(stream => mediaKey(stream) === savedMediaKey(resume));
    return matches.find(stream => String(stream.translation ?? '') === String(resume?.translation ?? '') &&
      String(stream.quality ?? '') === String(resume?.quality ?? '')) ||
      matches.find(stream => String(stream.translation ?? '') === String(resume?.translation ?? '')) ||
      matches[0];
  }

  // Only a bounded set of frames is kept, and a second decoder is used
  // lazily for explicitly configured direct files on non-constrained devices.
  function createThumbnailPreview({ element, image, video, getStream, embedded }) {
    const cache = new Map();
    const maxFrames = lowPower ? 12 : 32;
    const interval = lowPower ? 20 : 10;
    let decoder;
    let requestTimer;
    let idleTimer;
    let pendingTime = null;
    let wantedTime = null;
    let sourceUrl = '';
    let requestedThumbnail = '';
    let disposed = false;

    function frameOf(media) {
      if (media.readyState < 2 || !media.videoWidth || !media.videoHeight) return null;
      const canvas = document.createElement('canvas');
      const scale = Math.min(160 / media.videoWidth, 100 / media.videoHeight);
      canvas.width = Math.max(1, Math.round(media.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(media.videoHeight * scale));
      try {
        canvas.getContext('2d').drawImage(media, 0, 0, canvas.width, canvas.height);
        return canvas;
      } catch {
        return null;
      }
    }

    function display(node) {
      image.replaceChildren();
      if (node) image.append(node);
      image.hidden = !node;
      element.classList.toggle('cg-preview-with-image', !!node);
    }

    function remember(at, canvas) {
      if (!canvas) return;
      const key = Math.floor(at / interval);
      cache.delete(key);
      cache.set(key, { at, canvas });
      while (cache.size > maxFrames) cache.delete(cache.keys().next().value);
    }

    function capture() {
      if (disposed || video.paused || video.seeking || document.hidden) return;
      const key = Math.floor(video.currentTime / interval);
      if (!cache.has(key)) remember(video.currentTime, frameOf(video));
    }

    function cachedFrame(at) {
      let closest;
      for (const item of cache.values()) {
        if (Math.abs(item.at - at) <= interval / 2 &&
          (!closest || Math.abs(item.at - at) < Math.abs(closest.at - at))) closest = item;
      }
      return closest?.canvas;
    }

    function stopDecoder() {
      clearTimeout(requestTimer);
      clearTimeout(idleTimer);
      pendingTime = null;
      if (!decoder) return;
      decoder.onloadedmetadata = decoder.onseeked = decoder.onerror = null;
      decoder.pause();
      decoder.removeAttribute('src');
      decoder.load();
      decoder = null;
      sourceUrl = '';
    }

    function requestFrame(at, stream) {
      if (embedded || lowPower || stream.hls || !stream.url || document.hidden) return;
      const url = safeMediaURL(stream.url, stream.localFile === true);
      if (!url) return;
      if (!decoder || sourceUrl !== url.href) {
        stopDecoder();
        decoder = document.createElement('video');
        decoder.preload = 'metadata';
        decoder.muted = true;
        decoder.playsInline = true;
        sourceUrl = url.href;
        decoder.onseeked = () => {
          if (!decoder || disposed) return;
          const frame = frameOf(decoder);
          remember(decoder.currentTime, frame);
          if (!element.hidden && wantedTime != null && Math.abs(decoder.currentTime - wantedTime) < 1.5) display(frame);
          if (pendingTime != null && Math.abs(decoder.currentTime - pendingTime) > 0.05) seekDecoder();
        };
        decoder.onloadedmetadata = seekDecoder;
        decoder.onerror = stopDecoder;
        decoder.src = sourceUrl;
      }
      pendingTime = at;
      seekDecoder();
      clearTimeout(idleTimer);
      idleTimer = setTimeout(stopDecoder, 7000);
    }

    function seekDecoder() {
      if (!decoder || decoder.seeking || decoder.readyState < 1 || pendingTime == null || !Number.isFinite(decoder.duration)) return;
      const at = Math.max(0, Math.min(pendingTime, Math.max(0, decoder.duration - 0.1)));
      if (Math.abs(decoder.currentTime - at) < 0.05 && decoder.readyState >= 2) {
        const frame = frameOf(decoder);
        remember(at, frame);
        if (!element.hidden && wantedTime != null && Math.abs(at - wantedTime) < 1.5) display(frame);
      } else {
        decoder.currentTime = at;
      }
    }

    function show(at) {
      if (disposed) return;
      wantedTime = at;
      const stream = getStream();
      clearTimeout(requestTimer);
      // An operator-supplied thumbnail can cover the whole timeline without a
      // second video decoder. Unsupported sources still keep the timestamp.
      const thumbnail = Array.isArray(stream.thumbnails) && stream.thumbnails.find(item =>
        Number.isFinite(item.start) && Number.isFinite(item.end) && at >= item.start && at < item.end);
      const url = thumbnail && safeMediaURL(thumbnail.url);
      if (url) {
        if (requestedThumbnail === url.href) return;
        requestedThumbnail = url.href;
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.onload = () => { if (!disposed && !element.hidden && requestedThumbnail === url.href) display(img); };
        img.onerror = () => { if (requestedThumbnail === url.href) display(cachedFrame(wantedTime)); };
        img.src = url.href;
        display(null);
        return;
      }
      requestedThumbnail = '';
      const cached = cachedFrame(at);
      display(cached);
      if (!cached) requestTimer = setTimeout(() => requestFrame(at, stream), 140);
    }

    function hide() {
      wantedTime = null;
      requestedThumbnail = '';
      clearTimeout(requestTimer);
      display(null);
    }

    function reset() {
      hide();
      stopDecoder();
      cache.clear();
    }

    return { show, capture, hide, reset, destroy() { disposed = true; reset(); } };
  }

  let hlsLibrary;
  function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!hlsLibrary) {
      hlsLibrary = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/vendor/hls-1.7.5.min.js';
        script.onload = () => window.Hls ? resolve(window.Hls) : reject(Error('HLS unavailable'));
        script.onerror = () => { script.remove(); reject(Error('HLS unavailable')); };
        document.head.appendChild(script);
      }).catch(error => { hlsLibrary = null; throw error; });
    }
    return hlsLibrary;
  }

  // Only the existing same-origin player endpoint exposes a controllable video.
  // Never treat a successful HTML navigation as evidence of playable media.
  function supportedSources(sources) {
    const direct = [];
    const embedded = [];
    const seen = new Set();
    for (const source of Array.isArray(sources) ? sources : []) {
      if (!source || source.trailer || source.localFile) continue;
      if (getStreams(source).length) {
        direct.push(source);
        continue;
      }
      const url = safeMediaURL(source.url);
      if (source.type !== 'iframe' || url?.origin !== location.origin ||
          url.pathname !== '/api/player-proxy' || seen.has(url.href)) continue;
      seen.add(url.href);
      embedded.push(source);
    }
    return [...direct, ...embedded];
  }

  // Some embeds replace their media element when the episode changes.
  function prepareEmbed(root, source, ready, fail, reset, isProbing) {
    const frame = document.createElement('iframe');
    frame.className = 'cg-media-frame';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-forms');
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    const ios = document.documentElement.matches('.cinegram-iphone, .cinegram-ipad');
    let emptyResponses = 0;
    let stopped = false;
    let timer;
    let attempted;
    let attemptedSrc;
    let interrupted = 0;
    let observer;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      observer?.disconnect();
      frame.remove();
    };
    function inspect() {
      if (stopped) return;
      const doc = frame.contentDocument;
      if (!doc) return fail(false);
      const status = frame.contentWindow.performance.getEntriesByType('navigation')[0]?.responseStatus;
      // WebKit can render a failed navigation as an empty document without
      // exposing responseStatus. Only retry before a player has initialized.
      const empty = !doc.body?.textContent?.trim() && !doc.querySelector('script, iframe, video');
      if (ios && empty && (!status || status === 422 || status >= 500)) {
        if (emptyResponses < 2) {
          const delay = emptyResponses === 0 ? 1200 : 3200;
          emptyResponses++;
          timer = setTimeout(() => {
            if (!stopped) frame.src = source.url;
          }, delay);
          return;
        }
        return fail(false, false, 'Источник вернул пустой ответ. Проверь подключение и повтори попытку.');
      }
      if (status >= 400) return fail(status === 404);
      const video = doc.querySelector('video');
      if (video?.error || doc.querySelector('.error_message__btn')?.getClientRects().length) return fail(true);
      if (!video && /недоступен в вашем регионе|фильм не найден/i.test(doc.body?.innerText || '')) return fail(true);
      if (video && video.readyState >= 2 && video.videoWidth) {
        frame.onload = null;
        const style = doc.querySelector('style[data-cg-video]') || doc.createElement('style');
        style.setAttribute('data-cg-video', '');
        style.textContent = `
          html, body { margin: 0 !important; background: #000 !important; overflow: hidden !important; }
          body * { visibility: hidden !important; }
          body video[data-cg-media] {
            visibility: visible !important; position: fixed !important; inset: 0 !important;
            width: 100% !important; height: 100% !important; object-fit: contain;
          }`;
        doc.head.append(style);
        video.setAttribute('data-cg-media', '');
        video.controls = false;
        frame.classList.add('cg-media-ready');
        observer = new MutationObserver(() => {
          if (stopped || video.isConnected) return;
          observer.disconnect();
          frame.classList.remove('cg-media-ready');
          reset(video);
          inspect();
        });
        observer.observe(doc.body, { childList: true, subtree: true });
        ready(video);
        return;
      }
      // Some players replace the source on the same element while play() is pending.
      // WebKit cancels that promise with AbortError before it has decoded a frame.
      const src = video && (video.currentSrc || video.src);
      if (video && (attempted !== video || attemptedSrc !== src)) {
        attempted = video;
        attemptedSrc = src;
        video.playsInline = true;
        video.preload = 'auto';
        if (isProbing()) video.muted = true;
        video.play().catch(error => {
          if (stopped || attempted !== video || attemptedSrc !== src) return;
          if (error.name === 'AbortError' && interrupted < 3) {
            interrupted++;
            attempted = null;
          }
        });
      }
      timer = setTimeout(inspect, 180);
    }
    frame.onload = () => {
      if (stopped) return;
      clearTimeout(timer);
      inspect();
    };
    frame.onerror = () => { if (!stopped) fail(false); };
    frame.src = source.url;
    root.append(frame);
    return stop;
  }

  function mount(options) {
    const { host, makeLoader, onState, onError } = options;
    const sources = [...options.sources];
    const savedKey = options.resume ? JSON.parse(savedMediaKey(options.resume)) : [];
    const saved = isUnreleased(options.seasons, savedKey[1], savedKey[2]) ? null : options.resume;
    const downloads = sources.filter(source => !source.trailer).flatMap(getStreams).filter(stream =>
      downloadURL(stream.downloadUrl) && !isUnreleased(options.seasons, stream.season, stream.episode));
    function sourcePriority(source) {
      const streams = getStreams(source).filter(stream => !isUnreleased(options.seasons, stream.season, stream.episode));
      const candidate = matchingStream(streams, saved) || (!saved?.episode ? streams[0] : null);
      const best = bestQualityStream(streams, candidate, saved?.quality, !saved?.translation);
      const height = qualityHeight(best?.quality);
      return height + (saved && sourceKey(source) === saved.sourceKey ? 0.1 : 0);
    }
    function declaredCeiling(source) {
      const streams = getStreams(source).filter(stream => !isUnreleased(options.seasons, stream.season, stream.episode));
      if (!streams.length) return null;
      const selected = matchingStream(streams, saved) || (!saved?.episode ? streams[0] : null);
      if (!selected) return 0;
      const candidates = streams.filter(stream => mediaKey(stream) === mediaKey(selected) &&
        (!saved?.translation || String(stream.translation ?? '') === String(selected.translation ?? '')));
      if (!candidates.length || candidates.some(stream => stream.hls || !qualityHeight(stream.quality))) return null;
      return Math.max(...candidates.map(stream => qualityHeight(stream.quality)));
    }

    function canImprove(from, height) {
      return sources.slice(from).some(source => {
        const ceiling = declaredCeiling(source);
        return ceiling === null || ceiling > height;
      });
    }

    sources.sort((a, b) => sourcePriority(b) - sourcePriority(a));
    let index = 0;
    let current;
    let stopEmbed;
    let deadline;
    let retryTimer;
    let retryCount = 0;
    let generation = 0;
    let activeAttempt = 0;
    let loading = false;
    let waitingForNetwork = false;
    let recovering = false;
    let autoplayIntent = true;
    const iosDevice = document.documentElement.matches('.cinegram-iphone, .cinegram-ipad');
    const iosDirectCatalogue = iosDevice && sources.every(source => getStreams(source).length);
    // Native HLS already adapts quality; iOS may defer decoding until a real play gesture.
    let checkingQuality = !iosDirectCatalogue;
    let parked = null;
    let qualityNoticeTimer;
    const networkListeners = new AbortController();
    let disposed = false;
    let missing = true;
    let sourceError;
    let resume = saved;
    let root;
    const preferences = loadPreferences();
    const watched = new Set(Array.isArray(options.resume?.watchedEpisodes) ? options.resume.watchedEpisodes : []);
    if (options.resume?.duration > 0 && options.resume.currentTime / options.resume.duration >= 0.9) {
      const completed = episodeKey(savedKey[1], savedKey[2]);
      if (completed) watched.add(completed);
    }
    const container = host.closest('.kb-container');

    function setTheater(enabled) {
      if (!container) return;
      container.classList.toggle('cg-theater', enabled);
      document.documentElement.classList.toggle('cinegram-theater', enabled);
      if (enabled) container.scrollIntoView({ block: 'center', behavior: 'instant' });
    }

    let frozenFrame = null;
    let hasFrame = false;

    function captureFrame(video) {
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      if (frozenFrame && root?.classList.contains('cg-loading')) return;
      hasFrame = true;
      // The canvas is displayed inside the player only. It is never read back
      // or serialized, and stays available if the browser replaces the video.
      const canvas = frozenFrame || document.createElement('canvas');
      const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.className = 'cg-frozen-frame';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.objectFit = video.style.objectFit || 'contain';
      try {
        const context = canvas.getContext('2d');
        if (!context) return;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        frozenFrame = canvas;
      } catch {
        // Some protected or platform video surfaces cannot be drawn to canvas.
        // Leave the actual video surface visible while it loads.
      }
    }

    function showFrozenFrame() {
      if (!root) return;
      root.classList.toggle('cg-has-frame', hasFrame);
      if (frozenFrame && frozenFrame.parentNode !== root) root.append(frozenFrame);
    }

    function releaseFrozenFrame() {
      frozenFrame?.remove();
      frozenFrame = null;
    }

    function showQualityNotice(height) {
      clearTimeout(qualityNoticeTimer);
      if (!root) return;
      let notice = root.querySelector('.cg-quality-notice');
      if (!height || height >= minimumQuality) {
        notice?.remove();
        return;
      }
      if (!notice) {
        notice = document.createElement('div');
        notice.className = 'cg-quality-notice';
        notice.setAttribute('role', 'status');
        root.append(notice);
      }
      notice.textContent = 'Пока найдено только низкое качество · ' + height + 'p';
      qualityNoticeTimer = setTimeout(() => notice.remove(), 6500);
    }

    function connectionNotice(message) {
      if (!root) return;
      let status = root.querySelector('.cg-network-notice');
      if (!message) {
        status?.remove();
        return;
      }
      if (!status) {
        status = document.createElement('div');
        status.className = 'cg-network-notice';
        status.setAttribute('role', 'status');
        root.append(status);
      }
      status.textContent = message;
    }

    function retryCurrent() {
      if (disposed || index === 0) return;
      waitingForNetwork = false;
      recovering = false;
      clearTimeout(retryTimer);
      if (current) autoplayIntent = current.prepareRecovery();
      index--;
      tryNext(true);
    }

    window.addEventListener('offline', () => {
      if (disposed || !loading) return;
      if (checkingQuality && parked) return useParked();
      waitingForNetwork = true;
      clearTimeout(deadline);
      clearTimeout(retryTimer);
      connectionNotice('Нет подключения к интернету');
    }, { signal: networkListeners.signal });

    window.addEventListener('online', () => {
      if (waitingForNetwork) retryCurrent();
    }, { signal: networkListeners.signal });

    function discardParked() {
      if (!parked) return;
      const previous = parked;
      parked = null;
      previous.controls?.destroy();
      previous.stopEmbed?.();
      previous.root?.remove();
    }

    function parkAttempt(height, position, attempt, accept) {
      discardParked();
      current?.resumePlayback(false);
      clearTimeout(deadline);
      clearTimeout(qualityNoticeTimer);
      parked = { height, position, attempt, accept, controls: current, stopEmbed, root };
      root.hidden = true;
      root.inert = true;
      current = null;
      stopEmbed = null;
      root = null;
      activeAttempt = 0;
    }

    function useParked() {
      if (!parked || disposed) return;
      const previous = parked;
      parked = null;
      activeAttempt = 0;
      clearAttempt();
      checkingQuality = false;
      index = previous.position + 1;
      activeAttempt = previous.attempt;
      current = previous.controls;
      stopEmbed = previous.stopEmbed;
      root = previous.root;
      root.hidden = false;
      root.inert = false;
      previous.accept();
    }

    function clearAttempt() {
      clearTimeout(deadline);
      clearTimeout(retryTimer);
      clearTimeout(qualityNoticeTimer);
      current?.destroy();
      current = null;
      stopEmbed?.();
      stopEmbed = null;
      root?.remove();
    }

    function tryNext(retrying = false) {
      const attempt = ++generation;
      activeAttempt = attempt;
      clearAttempt();
      recovering = false;
      if (!retrying) retryCount = 0;
      const episode = resume ? JSON.parse(savedMediaKey(resume))[2] : '';
      // Keep a saved episode intact if a direct source only serves other episodes.
      while (episode && index < sources.length && sources[index].type !== 'iframe' &&
        !matchingStream(getStreams(sources[index]), resume)) {
        missing = false;
        index++;
      }
      if (checkingQuality && parked) {
        if (!canImprove(index, parked.height)) return useParked();
        while (index < sources.length) {
          const ceiling = declaredCeiling(sources[index]);
          if (ceiling === null || ceiling > parked.height) break;
          index++;
        }
      }
      if (index >= sources.length) {
        if (checkingQuality && parked) return useParked();
        return onError(missing, sourceError);
      }
      const source = sources[index++];
      const probing = checkingQuality;
      let rejected = false;
      let decisionPending = false;
      let startedAfterProbe = false;
      let lastNoticeHeight = null;
      let extendedStartup = false;
      const key = resume ? JSON.parse(savedMediaKey(resume)) : [];
      const target = resume ? { ...resume, version: key[0], season: key[1], episode: key[2], quality: resume.quality || preferences.quality } : null;
      const restore = { target, done: !target, attempted: new Set() };
      function fail(notFound, networkError = false, message) {
        if (disposed || attempt !== activeAttempt || recovering) return;
        if (message) sourceError = message;
        if (!notFound && (navigator.onLine === false || (networkError && hasFrame && retryCount < 2))) {
          recovering = true;
          waitingForNetwork = navigator.onLine === false;
          if (current) autoplayIntent = current.prepareRecovery();
          clearTimeout(deadline);
          showFrozenFrame();
          connectionNotice(waitingForNetwork ? 'Нет подключения к интернету' : 'Восстанавливаем соединение');
          if (!waitingForNetwork) {
            retryCount++;
            retryTimer = setTimeout(retryCurrent, retryCount * 900);
          }
          return;
        }
        if (!checkingQuality && current) autoplayIntent = current.prepareRecovery();
        missing = missing && notFound;
        tryNext();
      }
      function stateChanged(state, height = 0) {
        if (disposed || attempt !== activeAttempt || rejected || decisionPending) return;
        clearTimeout(deadline);
        loading = state === 'loading';
        if (loading) {
          showFrozenFrame();
          if (navigator.onLine === false) {
            waitingForNetwork = true;
            connectionNotice('Нет подключения к интернету');
          } else if (!recovering) {
            const timeout = checkingQuality && (parked || index < sources.length) ? 7500 : 15000;
            function expire() {
              if (disposed || attempt !== activeAttempt || !loading) return;
              if (checkingQuality && parked) return tryNext();
              if (current) return current.failStream(false, true);
              // A slow embedded page can consume nearly the entire probe window
              // before WebKit starts buffering. Allow one extension for active media.
              if (iosDevice && !extendedStartup && source.type === 'iframe') {
                const video = root?.querySelector('iframe')?.contentDocument?.querySelector('video');
                if (video && !video.error && (video.currentSrc || video.src) &&
                    (video.networkState === HTMLMediaElement.NETWORK_LOADING || video.readyState > 0)) {
                  extendedStartup = true;
                  deadline = setTimeout(expire, 8000);
                  return;
                }
              }
              fail(false, true, 'Источник видео не ответил вовремя. Попробуй отключить VPN или сменить VPN-сервер.');
            }
            deadline = setTimeout(expire, timeout);
          }
        } else if (state === 'ready') {
          sourceError = undefined;
          if (checkingQuality) {
            const better = !parked || height > parked.height;
            const remainingCanImprove = canImprove(index, better ? height : parked.height);
            if ((parked && !better) || remainingCanImprove) {
              decisionPending = true;
              loading = true;
              queueMicrotask(() => {
                if (disposed || attempt !== activeAttempt) return;
                decisionPending = false;
                if (better) {
                  const position = index - 1;
                  parkAttempt(height, position, attempt, () => {
                    rejected = false;
                    stateChanged('ready', height);
                  });
                } else {
                  rejected = true;
                }
                tryNext();
              });
              return;
            }
            discardParked();
            checkingQuality = false;
          }
          if (probing && !startedAfterProbe) {
            startedAfterProbe = true;
            queueMicrotask(() => {
              if (!disposed && attempt === activeAttempt && !rejected) current?.resumePlayback(autoplayIntent);
            });
          }
          if (height !== lastNoticeHeight) {
            lastNoticeHeight = height;
            showQualityNotice(height);
          }
          hasFrame = true;
          waitingForNetwork = false;
          recovering = false;
          retryCount = 0;
          clearTimeout(retryTimer);
          root?.classList.add('cg-has-frame');
          connectionNotice('');
          releaseFrozenFrame();
        }
        onState(state);
      }
      function start(media) {
        if (disposed || attempt !== activeAttempt) return;
        try {
          current = createControls({
            ...options, root, source, media, downloads, resume, restore, captureFrame, preferences, watched, setTheater, isQualityProbe: () => checkingQuality, autoplay: autoplayIntent && !checkingQuality, onState: stateChanged, onError: fail,
            onTarget: target => { resume = target; },
            onProgress: options.onProgress && (progress => {
              if (checkingQuality || rejected || attempt !== activeAttempt) return;
              resume = progress;
              options.onProgress(progress);
            })
          });
        } catch { fail(false); }
      }
      stateChanged('loading');
      root = document.createElement('div');
      root.className = 'cinegram-player cg-loading';
      if (parked) host.append(root);
      else host.replaceChildren(root);
      showFrozenFrame();
      if (waitingForNetwork) connectionNotice('Нет подключения к интернету');
      if (source.type === 'iframe') {
        root.append(makeLoader());
        stopEmbed = prepareEmbed(root, source, start, fail, previousVideo => {
          if (disposed || attempt !== activeAttempt) return;
          captureFrame(previousVideo);
          current?.destroy();
          current = null;
          root.querySelector('.player-loading')?.remove();
          for (const child of root.children) {
            if (!child.matches('iframe, .cg-frozen-frame')) child.inert = true;
          }
          root.className = 'cinegram-player cg-loading';
          showFrozenFrame();
          root.append(makeLoader());
          stateChanged('loading');
        }, () => checkingQuality);
      } else {
        start(null);
      }
    }
    queueMicrotask(() => { if (!disposed) tryNext(); });
    return {
      destroy() {
        disposed = true;
        networkListeners.abort();
        clearAttempt();
        activeAttempt = 0;
        discardParked();
        releaseFrozenFrame();
        setTheater(false);
        for (const source of sources) {
          if (source.localFile && source.url.startsWith('blob:')) URL.revokeObjectURL(source.url);
        }
      }
    };
  }

  function createControls({ root, source, media, downloads, title, seasons, resume, restore, captureFrame, preferences, watched, setTheater, isQualityProbe, makeLoader, onState, onError, onProgress, onTarget, autoplay = true }) {
    const embedDocument = media?.ownerDocument;
    const nativeDirect = !media && document.documentElement.matches('.cinegram-iphone, .cinegram-ipad');
    const touchControls = document.documentElement.matches('.cinegram-iphone, .cinegram-ipad') ||
      (!document.documentElement.classList.contains('cinegram-tv') && !/Tizen|webOS|SMART-TV/i.test(navigator.userAgent) && matchMedia('(pointer: coarse)').matches);
    function episodeNumbers(text) {
      const match = text?.match(/(\d+)\s*сезон.*?(\d+)\s*сери/i);
      return match ? { season: match[1], episode: match[2] } : null;
    }
    function currentEpisode() {
      return episodeNumbers(embedDocument?.querySelector('[class*="top-left"] [class*="title"]')?.textContent);
    }
    const episode = currentEpisode();
    if (episode && isUnreleased(seasons, episode.season, episode.episode)) throw Error('Серия ещё не вышла');
    const streams = media ? [{ ...source, ...episode }] :
      getStreams(source).filter(stream => !isUnreleased(seasons, stream.season, stream.episode));
    if (!streams.length) throw Error('Нет вышедших серий');
    const failed = new Set();
    const dimensions = [['version', 'version'], ['season', 'season'], ['episode', 'episode'], ['translation', 'audio'], ['quality', 'quality']];
    const variantSettings = new Set();
    const catalogue = Array.isArray(seasons) ? seasons.filter(season => Array.isArray(season.episodes)) : [];
    const embedSelectors = new Map();
    let active = bestQualityStream(streams, matchingStream(streams, resume) || streams[0], resume?.quality || preferences.quality, !resume?.translation);
    let hls = null;
    let generation = 0;
    let disposed = false;
    let controlsTimer;
    let lastSaved = 0;
    let pendingTime = savedMediaKey(resume) === mediaKey(active) ? Math.max(0, Number(resume.currentTime) || 0) : 0;
    let progressReady = false;
    let restoringEmbed = Boolean(media && restore && !restore.done);
    let restoreTimer;
    let waitingForSelection;
    const preferred = { audio: resume?.translation, quality: resume?.quality || preferences.quality };
    const restoredTracks = new Set();
    let seeking = false;
    let loader = null;
    let loadState = 'ready';

    let animation;
    let lastAnimation = 0;
    let settingsTimer;
    let preferenceTimer;
    let countdownTimer;
    let countdownEnd;
    let playIntent = autoplay;
    let sleepTimer;
    let seekFeedback;
    let pendingTap;
    let lastTap = 0;
    let lastTapSide = 0;
    let downloadOpener;
    let downloadLookup;
    for (const child of [...root.children]) {
      if (!child.matches('iframe, .cg-frozen-frame')) child.remove();
    }
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', `Видеоплеер CineGram — ${title}`);
    root.classList.toggle('cg-touch', touchControls);
    const backControl = `<button type="button" data-action="back" aria-label="Назад 10 секунд" title="Назад 10 секунд">${icon('back')}</button>`;
    const forwardControl = `<button type="button" data-action="forward" aria-label="Вперёд 10 секунд" title="Вперёд 10 секунд">${icon('forward')}</button>`;
    const centerControl = `<button class="cg-player-center" type="button" aria-label="Воспроизвести">${icon('play')}</button>`;
    const timeLabel = '<span class="cg-player-time">00:00 / 00:00</span>';
    root.insertAdjacentHTML('beforeend', `
      ${media ? '' : '<video playsinline preload="auto"></video>'}
      <div class="cg-gesture"></div>
      <output class="cg-jump" hidden></output>
      <div class="cg-player-variants" role="group" aria-label="Выбор видео" hidden>
        <label hidden><span>Версия</span><select data-setting="version" aria-label="Версия"></select></label>
        <label hidden><span>Сезон</span><select data-setting="season" aria-label="Сезон"></select></label>
        <label hidden><span>Серия</span><select data-setting="episode" aria-label="Серия"></select></label>
        <label hidden><span>Озвучка</span><select data-setting="audio" aria-label="Озвучка"></select></label>
      </div>
      <button type="button" class="cg-skip-intro" hidden>Пропустить интро</button>
      <div class="cg-next-card" role="status" hidden>
        <span class="cg-next-count" aria-live="polite"></span>
        <div><button type="button" data-action="next-now">Смотреть</button><button type="button" data-action="next-cancel">Отмена</button></div>
      </div>
      ${touchControls ? `<div class="cg-touch-transport" role="group" aria-label="Управление воспроизведением">${backControl}${centerControl}${forwardControl}</div>` : centerControl}
      <div class="cg-player-controls">
        ${touchControls ? `<div class="cg-touch-time">${timeLabel}</div>` : ''}
        <div class="cg-timeline">
          <div class="cg-preview" hidden><div class="cg-preview-image" hidden></div><output class="cg-preview-time"></output></div>
          <input class="cg-player-seek" type="range" min="0" max="100" step="any" value="0" aria-label="Позиция воспроизведения">
        </div>
        <div class="cg-player-control-row">
          <button type="button" data-action="play" aria-label="Воспроизвести">${icon('play')}</button>
          ${touchControls ? '' : backControl + forwardControl}
          <button type="button" data-action="mute" aria-label="Выключить звук">${icon('volume')}</button>
          <input class="cg-player-volume" type="range" min="0" max="1" step="0.05" value="1" aria-label="Громкость">
          ${touchControls ? '' : timeLabel}
          <span class="cg-player-spacer"></span>
          <button type="button" data-action="next" aria-label="Следующая серия" title="Следующая серия" hidden>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 4v16l12-8zM18 4h2v16h-2z"/></svg>
          </button>
          <button type="button" data-action="settings" aria-label="Настройки" aria-expanded="false">${icon('settings')}</button>
          <label class="cg-quality-control" hidden><select data-setting="quality" aria-label="Качество" title="Качество"></select></label>
          <button type="button" data-action="download" aria-label="Скачать видео" title="Скачать видео" aria-haspopup="dialog">${icon('download')}</button>
          <button type="button" data-action="pip" aria-label="Картинка в картинке" hidden>${icon('pip')}</button>
          <button type="button" data-action="theater" aria-label="Кинотеатральный режим" aria-pressed="false" title="Кинотеатральный режим">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 3h10M7 21h10"/></svg>
          </button>
          <button type="button" data-action="fullscreen" aria-label="На весь экран">${icon('fullscreen')}</button>
        </div>
      </div>
      <div class="cg-player-settings" hidden>
        ${touchControls ? '<div class="cg-touch-settings-header"><span>Настройки</span><button type="button" data-action="settings-close" aria-label="Закрыть настройки">×</button></div>' : ''}
        <label><span>Скорость</span><select data-setting="speed" aria-label="Скорость воспроизведения"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>Обычная</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
        <label hidden><span>Субтитры</span><select data-setting="subtitles" aria-label="Субтитры"></select></label>
        <label><span>Изображение</span><select data-setting="fit" aria-label="Размер изображения"><option value="contain">Вписать</option><option value="cover">Заполнить</option></select></label>
        <label><span>Автопереход</span><select data-setting="autoplay" aria-label="Следующая серия автоматически"><option value="on">Вкл.</option><option value="off">Выкл.</option></select></label>
        <label><span>Кинотеатральный режим</span><select data-setting="theater" aria-label="Кинотеатральный режим"><option value="off">Выкл.</option><option value="on">Вкл.</option></select></label>
        <label><span>Таймер сна</span><select data-setting="sleep" aria-label="Таймер сна"><option value="0">Выкл.</option><option value="15">15 минут</option><option value="30">30 минут</option><option value="60">1 час</option></select></label>
        ${touchControls ? `<button type="button" class="cg-touch-pip-action" data-action="pip-settings" hidden>${icon('pip')} Картинка в картинке</button>` : ''}
        <button type="button" class="cg-download-action" data-action="download-settings" aria-haspopup="dialog">${icon('download')} Скачать видео</button>
      </div>
      <div class="cg-download-dialog" role="dialog" aria-modal="true" aria-label="Скачать видео" hidden>
        <div class="cg-download-card">
          <div class="cg-download-heading">
            <h2>Скачать видео</h2>
            <button type="button" data-action="download-close" aria-label="Закрыть">×</button>
          </div>
          <p class="cg-download-status" role="status" hidden></p>
          <div class="cg-download-options" hidden>
            <label hidden><span>Версия</span><select data-download="version" aria-label="Версия для скачивания"></select></label>
            <label hidden><span>Сезон</span><select data-download="season" aria-label="Сезон для скачивания"></select></label>
            <label hidden><span>Серия</span><select data-download="episode" aria-label="Серия для скачивания"></select></label>
            <label><span>Озвучка</span><select data-download="translation" aria-label="Озвучка для скачивания"></select></label>
            <label><span>Качество</span><select data-download="quality" aria-label="Качество для скачивания"></select></label>
            <a class="cg-download-file" data-action="download-file" download>${icon('download')} Скачать файл</a>
          </div>
        </div>
      </div>`);

    const video = media || root.querySelector('video');
    const preview = root.querySelector('.cg-preview');
    const previewTime = root.querySelector('.cg-preview-time');
    const previewImage = root.querySelector('.cg-preview-image');
    const thumbnails = createThumbnailPreview({ element: preview, image: previewImage, video, getStream: () => active, embedded: Boolean(media) });
    const nextCard = root.querySelector('.cg-next-card');
    const nextCount = root.querySelector('.cg-next-count');
    const feedback = root.querySelector('.cg-jump');
    const skipIntro = root.querySelector('.cg-skip-intro');
    const listeners = new AbortController();
    let introAction;
    let lastIntroCheck = -1;
    const gesture = root.querySelector('.cg-gesture');
    const seek = root.querySelector('.cg-player-seek');
    const volume = root.querySelector('.cg-player-volume');
    const clock = root.querySelector('.cg-player-time');
    const center = root.querySelector('.cg-player-center');
    const variants = root.querySelector('.cg-player-variants');
    const settings = root.querySelector('.cg-player-settings');
    const downloadDialog = root.querySelector('.cg-download-dialog');
    const button = action => root.querySelector(`[data-action="${action}"]`);
    const setting = name => root.querySelector(`[data-setting="${name}"]`);
    setting('speed').value = String(preferences.speed);
    setting('autoplay').value = preferences.autoplay ? 'on' : 'off';
    setting('theater').value = root.closest('.kb-container')?.classList.contains('cg-theater') ? 'on' : 'off';
    button('theater').setAttribute('aria-pressed', String(setting('theater').value === 'on'));
    if (media && !autoplay) video.pause();
    video.volume = preferences.volume;
    video.muted = preferences.muted;
    video.playbackRate = preferences.speed;
    const pipAvailable = Boolean(document.pictureInPictureEnabled && video.requestPictureInPicture || video.webkitSetPresentationMode);
    button('pip').hidden = !pipAvailable;
    if (touchControls) {
      button('pip-settings').hidden = !pipAvailable;
      if (!downloads.length && !source.localFile) {
        button('download').hidden = true;
        button('download-settings').hidden = true;
      }
    }

    function selectedLabel(name) {
      const select = setting(name);
      return select.parentElement.hidden ? '' : select.selectedOptions[0]?.text || '';
    }

    const downloadSelects = [...downloadDialog.querySelectorAll('[data-download]')];
    const downloadStatus = downloadDialog.querySelector('.cg-download-status');
    const downloadFields = downloadDialog.querySelector('.cg-download-options');
    const downloadLink = button('download-file');
    const downloadVariants = new Map();

    function availableDownloads() {
      return downloads.filter(stream => !failed.has(stream.url)).flatMap(stream => {
        if (stream.downloadKind !== 'hls') return [stream];
        const result = downloadVariants.get(stream.downloadUrl);
        if (!result) return [{ ...stream, downloadPending: true }];
        if (!result.variants.length) return [{ ...stream, downloadError: result.error || 'Нет доступных вариантов для скачивания.' }];
        return result.variants.map(({ height, audio, allAudio, quality, translation }) => {
          const url = new URL(stream.downloadUrl, location.origin);
          if (height) url.searchParams.set('height', String(height));
          if (audio) url.searchParams.set('audio', audio);
          if (allAudio) url.searchParams.set('allAudio', '1');
          return { ...stream, quality, translation,
            downloadUrl: url.href, downloadFilename: height ? stream.downloadFilename.replace(/\.mp4$/i, `-${height}p.mp4`) : stream.downloadFilename };
        });
      });
    }

    function renderDownloadOptions(selection) {
      let choices = availableDownloads();
      downloadFields.hidden = !choices.length;
      downloadStatus.hidden = !!choices.length;
      if (!choices.length) {
        downloadStatus.textContent = 'Для этого источника нет доступного файла с разрешением на скачивание.';
        downloadLink.removeAttribute('href');
        return;
      }

      const emptyLabels = { version: 'Оригинальная', season: 'Без сезона', episode: 'Фильм', translation: 'Исходная', quality: 'Исходное' };
      for (const select of downloadSelects) {
        const field = select.dataset.download;
        const values = [...new Set(choices.map(stream => String(stream[field] ?? '')))];
        if (field === 'quality') values.sort((a, b) => qualityHeight(b) - qualityHeight(a));
        if (field === 'season' || field === 'episode') values.sort((a, b) => Number(a) - Number(b));
        select.replaceChildren(...values.map(value => new Option(value || emptyLabels[field], value)));
        const requested = String(selection[field] ?? '');
        if (values.includes(requested) && (field !== 'quality' || requested)) select.value = requested;
        select.disabled = values.length < 2;
        select.parentElement.hidden = ['version', 'season', 'episode'].includes(field) && !values.some(Boolean);
        choices = choices.filter(stream => String(stream[field] ?? '') === select.value);
      }

      const ready = choices.filter(stream => !stream.downloadPending && !stream.downloadError);
      const selected = ready.find(stream => stream.downloadUrl === active.downloadUrl || stream.url === active.url) || ready[0] || choices[0];
      if (selected.downloadPending || selected.downloadError) {
        downloadLink.removeAttribute('href');
        downloadLink.setAttribute('aria-disabled', 'true');
        downloadStatus.textContent = selected.downloadError || 'Проверяем доступное качество и озвучку…';
        downloadStatus.hidden = false;
        return;
      }
      downloadLink.removeAttribute('aria-disabled');
      const quality = selected.quality || (selected.url === active.url && video.videoHeight ? `${video.videoHeight}p` : '');
      const url = new URL(downloadURL(selected.downloadUrl));
      url.searchParams.set('title', title || 'CineGram');
      if (quality) url.searchParams.set('nameQuality', quality);
      downloadLink.href = url.href;
      downloadLink.download = window.CinegramDownloadFilename({ title, season: selected.season, episode: selected.episode,
        quality, filename: selected.downloadFilename });
      downloadLink.title = downloadLink.download;
      downloadLink.dataset.kind = selected.downloadKind || '';
    }

    function downloadSelection() {
      return Object.fromEntries(downloadSelects.map(field => [field.dataset.download, field.value]));
    }

    async function updateDownloadOptions(selection) {
      downloadLookup?.abort();
      downloadLookup = null;
      renderDownloadOptions(selection);
      if (downloadFields.hidden) return;
      const current = downloadSelection();
      const pending = downloads.filter(stream => stream.downloadKind === 'hls' && !failed.has(stream.url) && !downloadVariants.has(stream.downloadUrl) &&
        ['version', 'season', 'episode'].every(field => String(stream[field] ?? '') === current[field]));
      if (!pending.length) return;
      const lookup = new AbortController();
      downloadLookup = lookup;
      const results = await Promise.all(pending.map(async stream => {
        try {
          const url = new URL(stream.downloadUrl, location.origin);
          url.searchParams.set('options', '1');
          const response = await fetch(url.href, { signal: lookup.signal, cache: 'no-store' });
          const result = await response.json();
          return { variants: response.ok && Array.isArray(result.variants) ? result.variants : [], error: result.error };
        } catch { return { variants: [], error: 'Не удалось получить варианты. Попробуйте открыть меню ещё раз.' }; }
      }));
      if (disposed || downloadLookup !== lookup || lookup.signal.aborted) return;
      for (const [index, stream] of pending.entries()) downloadVariants.set(stream.downloadUrl, results[index]);
      downloadLookup = null;
      renderDownloadOptions({ ...current, translation: selection.translation ?? current.translation, quality: selection.quality ?? current.quality });
    }

    function openDownloadDialog(event) {
      downloadOpener = event.currentTarget;
      for (const [url, result] of downloadVariants) if (result.error) downloadVariants.delete(url);
      downloadDialog.hidden = false;
      updateDownloadOptions({ ...active, translation: selectedLabel('audio') || active.translation,
        quality: selectedLabel('quality') || active.quality });
      showControls();
      button('download-close').focus({ preventScroll: true });
    }

    function closeDownloadDialog() {
      downloadLookup?.abort();
      downloadLookup = null;
      downloadDialog.hidden = true;
      showControls();
      const opener = downloadOpener?.getClientRects().length ? downloadOpener : button('settings');
      opener.focus({ preventScroll: true });
    }

    for (const select of downloadSelects) {
      select.onchange = () => updateDownloadOptions(downloadSelection());
    }
    button('download').onclick = button('download-settings').onclick = openDownloadDialog;
    button('download-close').onclick = closeDownloadDialog;
    downloadLink.onclick = () => {
      if (downloadLink.dataset.kind === 'hls') {
        downloadStatus.textContent = 'Собираем MP4. Скачивание начнётся автоматически.';
        downloadStatus.hidden = false;
      }
    };
    downloadDialog.onclick = event => { if (event.target === downloadDialog) closeDownloadDialog(); };

    function saveProgress(force = false) {
      if (disposed || !progressReady || restoringEmbed || !onProgress || !Number.isFinite(video.duration)) return;
      const key = episodeKey(active.season, active.episode);
      const completed = key && (video.ended || (video.duration > 0 && video.currentTime / video.duration >= 0.9));
      if (completed && !watched.has(key)) {
        watched.add(key);
        for (const option of setting('episode').options) {
          if (option.text.match(/\d+/)?.[0] === String(active.episode) && !option.text.endsWith(' ✓')) option.text += ' ✓';
        }
      }
      const now = Date.now();
      if (!force && now - lastSaved < 5000) return;
      lastSaved = now;
      onProgress({
        currentTime: Math.max(0, video.currentTime), duration: video.duration,
        mediaKey: mediaKey(active), version: active.version ?? '',
        season: active.season ?? '', episode: active.episode ?? '',
        translation: selectedLabel('audio') || active.translation || '',
        quality: selectedLabel('quality') || active.quality || '',
        sourceKey: sourceKey(source), watchedEpisodes: [...watched]
      });
    }

    function availableQuality() {
      const select = setting('quality');
      const heights = Array.from(select.options, option => qualityHeight(option.text));
      const decoded = Math.round(Math.max(video.videoHeight || 0, (video.videoWidth || 0) * 9 / 16));
      // Native adaptive HLS reports the currently decoded dimensions, not the maximum rendition.
      if (nativeDirect && active.hls && !hls && !variantSettings.has('quality')) return qualityHeight(active.quality);
      return Math.max(decoded, ...heights, qualityHeight(active.quality), 0);
    }

    function setLoading(loading, idleState = 'ready') {
      const state = loading ? 'loading' : idleState;
      if (disposed || state === loadState) return;
      loadState = state;
      if (loading && !loader) {
        captureFrame(video);
        loader = makeLoader();
        root.appendChild(loader);
      } else if (!loading && loader) {
        loader.remove();
        loader = null;
      }
      root.classList.toggle('cg-loading', loading);
      center.hidden = loading || (!touchControls && !video.paused);
      onState(state, state === 'ready' ? availableQuality() : 0);
    }

    function updatePlayUI() {
      if (disposed) return;
      const paused = video.paused || video.ended;
      button('play').innerHTML = icon(paused ? 'play' : 'pause');
      button('play').setAttribute('aria-label', paused ? 'Воспроизвести' : 'Пауза');
      if (touchControls) {
        center.innerHTML = icon(paused ? 'play' : 'pause');
        center.setAttribute('aria-label', paused ? 'Воспроизвести' : 'Пауза');
      }
      center.hidden = !!loader || (!touchControls && !paused);
      if (paused) showControls();
    }

    function updateSoundUI() {
      if (disposed) return;
      const muted = video.muted || video.volume === 0;
      button('mute').innerHTML = icon(muted ? 'muted' : 'volume');
      button('mute').setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
      volume.value = muted ? 0 : video.volume;
    }

    function updateTimeline() {
      if (seeking || disposed) return;
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const position = duration ? video.currentTime : 0;
      if (Number(seek.max) !== (duration || 100)) seek.max = duration || 100;
      if (seek.disabled !== !duration) seek.disabled = !duration;
      seek.value = position;
      seek.style.setProperty('--played', `${duration ? position / duration * 100 : 0}%`);
      const label = `${time(position)} / ${duration ? time(duration) : '—'}`;
      if (clock.textContent !== label) {
        clock.textContent = label;
        seek.setAttribute('aria-valuetext', label);
      }
    }

    function updateBuffer() {
      let buffered = 0;
      for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= video.currentTime + 0.1) buffered = video.buffered.end(i);
      }
      const percent = video.duration ? Math.min(100, buffered / video.duration * 100) : 0;
      seek.style.setProperty('--buffered', `${percent}%`);
    }

    function animateTimeline() {
      cancelAnimationFrame(animation);
      if (disposed) return;
      const now = performance.now();
      if (root.classList.contains('cg-controls-hidden') || document.hidden) return;
      if (!lowPower || now - lastAnimation >= 65) {
        lastAnimation = now;
        updateTimeline();
      }
      if (!video.paused && !video.ended && !loader) {
        animation = requestAnimationFrame(animateTimeline);
      }
    }

    function showPreview(fraction) {
      if (seek.disabled) return;
      const ratio = Math.max(0, Math.min(1, fraction));
      previewTime.textContent = time(ratio * video.duration);
      preview.style.setProperty('--preview-position', `${ratio * 100}%`);
      preview.hidden = false;
      thumbnails.show(ratio * video.duration);
    }

    function cancelCountdown() {
      clearTimeout(countdownTimer);
      countdownTimer = null;
      nextCard.hidden = true;
    }

    function playNext() {
      cancelCountdown();
      if (!button('next').hidden) button('next').click();
    }

    function startCountdown() {
      cancelCountdown();
      if (!preferences.autoplay || button('next').hidden) return;
      countdownEnd = Date.now() + 5000;
      nextCard.hidden = false;
      function tick() {
        const seconds = Math.max(0, Math.ceil((countdownEnd - Date.now()) / 1000));
        nextCount.textContent = 'Следующая серия через ' + seconds + ' с';
        if (!seconds) playNext();
        else countdownTimer = setTimeout(tick, 200);
      }
      tick();
    }

    button('next-now').onclick = playNext;
    button('next-cancel').onclick = cancelCountdown;
    function play() {
      cancelCountdown();
      playIntent = true;
      if (nativeDirect && video.readyState < 2) setLoading(true);
      video.play().catch(error => {
        if (disposed) return;
        if (nativeDirect && error.name === 'NotAllowedError') {
          setLoading(false, 'waiting-for-play');
        }
        updatePlayUI();
        showControls();
      });
    }
    function togglePlay() {
      cancelCountdown();
      if (video.paused) play();
      else { playIntent = false; video.pause(); }
    }
    function jump(seconds, reveal = true) {
      cancelCountdown();
      if (!Number.isFinite(video.duration)) return;
      const position = Math.max(0, Math.min(video.duration, video.currentTime + seconds));
      if (Math.abs(video.currentTime - position) > 0.01) {
        setLoading(true);
        video.currentTime = position;
      }
      feedback.textContent = seconds > 0 ? '+10 с' : '−10 с';
      feedback.dataset.direction = seconds > 0 ? 'forward' : 'back';
      feedback.hidden = false;
      clearTimeout(seekFeedback);
      seekFeedback = setTimeout(() => { feedback.hidden = true; }, touchControls ? 850 : 650);
      if (reveal) showControls();
    }
    function hideControls() {
      clearTimeout(controlsTimer);
      if (!video.paused && settings.hidden && downloadDialog.hidden && !seeking) {
        root.classList.add('cg-controls-hidden');
      }
    }
    function showControls() {
      if (disposed) return;
      clearTimeout(controlsTimer);
      const wasHidden = root.classList.contains('cg-controls-hidden');
      root.classList.remove('cg-controls-hidden');
      if (wasHidden) animateTimeline();
      if (!video.paused && settings.hidden && downloadDialog.hidden) {
        controlsTimer = setTimeout(() => {
          if (!seeking && !root.querySelector(':focus-visible')) hideControls();
        }, touchControls ? 4500 : 3000);
      }
    }

    function setOptions(name, options, value, change) {
      if (name === 'episode') options = options.map(option => {
        const number = option.label.match(/\d+/)?.[0];
        return watched.has(episodeKey(active.season, number)) ? { ...option, label: option.label + ' ✓' } : option;
      });
      const select = setting(name);
      const sameOptions = select.options.length === options.length &&
        options.every((option, index) => select.options[index].text === option.label &&
          select.options[index].value === String(option.value));
      if (!sameOptions) select.replaceChildren(...options.map(option => new Option(option.label, option.value)));
      select.parentElement.hidden = options.length === 0;
      select.disabled = options.length < 2;
      if (options.some(option => String(option.value) === String(value))) select.value = String(value);
      select.onchange = change ? event => {
        if (name === 'audio' || name === 'quality') preferred[name] = select.selectedOptions[0]?.text || '';
        if (name === 'quality') {
          preferences.quality = preferred.quality;
          storePreferences(preferences);
        }
        if (name === 'season' || name === 'episode') cancelCountdown();
        select.parentElement.classList.remove('cg-selection-changed');
        select.parentElement.offsetWidth;
        select.parentElement.classList.add('cg-selection-changed');
        // The current selection and time are captured before changing video elements.
        saveProgress(true);
        if (media && ['season', 'episode', 'audio', 'quality'].includes(name)) captureFrame(video);
        if (media && (name === 'season' || name === 'episode')) progressReady = false;
        change(event.target.value);
      } : null;
      variants.hidden = ![...variants.children].some(child => !child.hidden);
    }

    function beginEpisodeSelection(season, episode) {
      if (isUnreleased(catalogue, season, episode)) return;
      if (String(season) === String(active.season) && String(episode) === String(active.episode)) return;
      const target = {
        version: active.version ?? '', season, episode, currentTime: 0,
        duration: 0, translation: selectedLabel('audio'), quality: selectedLabel('quality'),
        sourceKey: sourceKey(source)
      };
      target.mediaKey = mediaKey(target);
      restore.target = target;
      restore.done = false;
      restore.attempted.clear();
      onTarget(target);
      restoringEmbed = true;
      playIntent = true;
      progressReady = false;
      clearTimeout(restoreTimer);
      waitingForSelection = null;
      setLoading(true);
      video.pause();
      restoreTimer = setTimeout(restoreEmbeddedPlayback, 0);
    }

    function registerEmbedOptions(name, options, value, change) {
      embedSelectors.set(name, { options, value, change });
      // Keep navigation to an actual exposed option separate from the complete catalogue.
      if (catalogue.length && (name === 'season' || name === 'episode')) return;
      setOptions(name, options, value, change);
    }

    function readEmbedOptions() {
      if (!media || disposed) return;
      const fields = {
        'Качество': 'quality', 'Озвучка': 'audio', 'Аудиодорожка': 'audio',
        'Субтитры': 'subtitles', 'Сезон': 'season', 'Сезоны': 'season',
        'Серия': 'episode', 'Серии': 'episode'
      };
      const groups = {};
      embedSelectors.clear();
      let field;
      for (const node of embedDocument.querySelectorAll('[class*="title_"], li')) {
        if (node.tagName !== 'LI') {
          field = fields[node.textContent.trim()];
          if (field) groups[field] = [];
        } else if (field && node.textContent.trim()) {
          groups[field].push(node);
        }
      }
      for (const [name, items] of Object.entries(groups)) {
        if (!items.length) continue;
        const selected = items.findIndex(item => item.className.includes('active') || item.getAttribute('aria-selected') === 'true');
        registerEmbedOptions(name, items.map((item, index) => ({ label: item.textContent.trim(), value: index })), selected,
          index => items[index]?.click());
      }
      // Use native selectors when the embedded player supplies them.
      for (const select of embedDocument.querySelectorAll('select')) {
        const label = select.getAttribute('aria-label') || select.labels?.[0]?.textContent.trim();
        const name = fields[label];
        if (!name || !select.options.length) continue;
        groups[name] = Array.from(select.options);
        registerEmbedOptions(name, Array.from(select.options, option => ({ label: option.text, value: option.value })), select.value,
          value => {
            select.value = value;
            select.dispatchEvent(new embedDocument.defaultView.Event('change', { bubbles: true }));
          });
      }

      const numbers = name => {
        const entry = embedSelectors.get(name);
        const option = entry?.options.find(option => String(option.value) === String(entry.value));
        return option?.label.match(/\d+/)?.[0] || '';
      };
      const now = currentEpisode() || (numbers('episode') ? { season: numbers('season'), episode: numbers('episode') } : null);
      const next = embedDocument.querySelector('button.episode-next');
      const prev = embedDocument.querySelector('button.episode-prev, button.episode-previous');
      const nextEpisode = episodeNumbers(next?.textContent);
      const nextUnavailable = nextEpisode && isUnreleased(catalogue, nextEpisode.season, nextEpisode.episode);
      const hasReleasedEpisodesAfter = now && catalogue.some(season => season.episodes.some(episode =>
        Number(season.number) > Number(now.season) || (String(season.number) === String(now.season) && Number(episode) > Number(now.episode))));
      const currentSeasonKnown = catalogue.some(season => String(season.number) === String(now?.season));
      const canGoNext = Boolean(next) && !nextUnavailable && (nextEpisode || !currentSeasonKnown || hasReleasedEpisodesAfter);
      button('next').hidden = !canGoNext;
      button('next').onclick = () => {
        if (!canGoNext) return;
        cancelCountdown();
        captureFrame(video);
        saveProgress(true);
        progressReady = false;
        next?.click();
      };
      if (now) {
        Object.assign(active, now);
        const choices = [{ ...now, action: null }];
        for (const control of [prev, next]) {
          const numbers = episodeNumbers(control?.textContent);
          if (numbers && !isUnreleased(catalogue, numbers.season, numbers.episode)) choices.push({ ...numbers, action: control });
        }
        choices.sort((a, b) => Number(a.season) - Number(b.season) || Number(a.episode) - Number(b.episode));
        if (!groups.season?.length) {
          const seasons = [...new Set(choices.map(choice => choice.season))];
          registerEmbedOptions('season', seasons.map(season => ({ label: season, value: season })), now.season,
            season => choices.find(choice => choice.season === season)?.action?.click());
        }
        if (!groups.episode?.length) {
          const episodes = choices.filter(choice => choice.season === now.season);
          registerEmbedOptions('episode', episodes.map(choice => ({ label: choice.episode, value: choice.episode })), now.episode,
            episode => episodes.find(choice => choice.episode === episode)?.action?.click());
        }
      }
      if (catalogue.length && now) {
        const currentReleased = !isUnreleased(catalogue, now.season, now.episode);
        const listedSeasons = [...new Set([...catalogue.filter(season => season.episodes.length).map(season => String(season.number)), ...(currentReleased ? [String(now.season)] : [])])]
          .sort((a, b) => Number(a) - Number(b));
        setOptions('season', listedSeasons.map(value => ({ label: value, value })), now.season, value => {
          const first = catalogue.find(season => String(season.number) === value)?.episodes[0];
          if (first != null) beginEpisodeSelection(value, String(first));
        });
        const season = catalogue.find(season => String(season.number) === String(now.season));
        const listedEpisodes = [...new Set([...(season?.episodes || []).map(String), ...(currentReleased ? [String(now.episode)] : [])])]
          .sort((a, b) => Number(a) - Number(b));
        setOptions('episode', listedEpisodes.map(value => ({ label: value, value })), now.episode,
          value => beginEpisodeSelection(now.season, value));
      }
      if (!groups.quality?.length && video.videoHeight) {
        setOptions('quality', [{ label: video.videoHeight + 'p', value: video.videoHeight }], video.videoHeight);
      }
    }

    function restoreEmbeddedPlayback() {
      if (disposed || !restoringEmbed || !video.isConnected) return;
      const target = restore.target;
      const key = savedMediaKey(target);
      readEmbedOptions();
      const actual = mediaKey(active);
      const schedule = () => { restoreTimer = setTimeout(restoreEmbeddedPlayback, 300); };
      if (waitingForSelection) {
        const { changed, until } = waitingForSelection;
        if ((!changed() || video.readyState < 2) && Date.now() < until) return schedule();
        waitingForSelection = null;
      }

      function selectOption(name, value, numeric = false) {
        const control = embedSelectors.get(name);
        const option = control?.options.find(option =>
          numeric ? option.label.match(/\d+/)?.[0] === String(value) : option.label === String(value));
        if (!option || String(control.value) === String(option.value)) return null;
        return { id: name + ':' + value, action: () => control.change(option.value) };
      }

      let action;
      if (actual !== key && target?.episode != null && target.episode !== '') {
        if (String(active.season ?? '') !== String(target.season ?? '')) {
          action = selectOption('season', target.season, true);
        } else {
          action = selectOption('episode', target.episode, true);
        }
        // Some players only supply the neighbouring episodes. Follow those controls
        // while their displayed titles move towards the saved episode.
        if (!action && active.episode != null && active.season != null) {
          const compare = (a, b) => Number(a.season) - Number(b.season) || Number(a.episode) - Number(b.episode);
          const forward = compare(target, active) > 0;
          const control = embedDocument.querySelector(forward ? 'button.episode-next' : 'button.episode-prev, button.episode-previous');
          const destination = episodeNumbers(control?.textContent);
          if (destination && !isUnreleased(catalogue, destination.season, destination.episode) && (forward ? compare(destination, active) > 0 && compare(destination, target) <= 0 :
            compare(destination, active) < 0 && compare(destination, target) >= 0)) {
            action = { id: 'episode:' + mediaKey(destination), action: () => control.click() };
          }
        }
      } else if (target?.translation) {
        action = selectOption('audio', target.translation);
      }
      if (!action && actual === key) {
        const control = embedSelectors.get('quality');
        const options = control?.options || [];
        const best = bestQualityOption(options, target?.quality || preferences.quality);
        const auto = (target?.quality || preferences.quality) === 'Авто' && options.find(option => option.label === 'Авто');
        const wanted = auto?.label || best?.label || target?.quality;
        if (wanted) action = selectOption('quality', wanted);
      }
      if (action) {
        const attemptKey = actual + action.id;
        if (!restore.attempted.has(attemptKey)) {
          restore.attempted.add(attemptKey);
          setLoading(true);
          onState('loading');
          const previousAudio = selectedLabel('audio');
          const previousQuality = selectedLabel('quality');
          waitingForSelection = {
            changed: () => mediaKey(active) !== actual || selectedLabel('audio') !== previousAudio ||
              selectedLabel('quality') !== previousQuality,
            until: Date.now() + 3500
          };
          action.action();
          return schedule();
        }
      }

      if (target.episode && actual !== key) {
        onError(false);
        return;
      }
      restore.done = true;
      restoringEmbed = false;
      pendingTime = actual === key ? Math.max(0, Number(target.currentTime) || 0) : 0;
      applyPosition();
      root.classList.remove('cg-loading');
      setLoading(false);
      onState('ready', availableQuality());
      updatePlayUI();
      showControls();
      if (playIntent && video.paused) play();
      else if (!playIntent) video.pause();
      animateTimeline();
    }

    function updateIntro() {
      const interval = media ? (lowPower ? 2 : 1) : 0.25;
      const slot = Math.floor(video.currentTime / interval);
      if (lastIntroCheck === slot) return;
      lastIntroCheck = slot;
      let action;
      let label;
      if (media) {
        readEmbedOptions();
        const control = [...embedDocument.querySelectorAll('button')].find(item =>
          /^Пропустить (?:интро|заставку|титры|финальные титры)$/i.test(item.textContent.trim()));
        if (control) {
          action = () => control.click();
          label = control.textContent.trim();
        }
      }
      const chapters = Array.from(video.textTracks || []).filter(track => track.kind === 'chapters')
        .flatMap(track => Array.from(track.cues || [])).map(cue => ({
          kind: /^(?:credits|outro|титры|финальные титры)$/i.test(String(cue.text || '').trim()) ? 'credits' :
            /^(?:intro|opening|интро|заставка)$/i.test(String(cue.text || '').trim()) ? 'intro' : '',
          start: cue.startTime, end: cue.endTime
        }));
      const segments = [...(Array.isArray(active.segments) ? active.segments : []), ...chapters];
      const segment = segments.find(item => ['intro', 'credits'].includes(item.kind) &&
        Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start &&
        video.currentTime >= item.start && video.currentTime < item.end);
      if (!action && segment) {
        label = segment.kind === 'credits' ? 'Пропустить титры' : 'Пропустить интро';
        action = () => {
          setLoading(true);
          video.currentTime = Math.min(video.duration, segment.end);
        };
      }
      introAction = action;
      skipIntro.textContent = label || '';
      skipIntro.hidden = !action;
    }
    skipIntro.onclick = () => {
      const action = introAction;
      introAction = null;
      skipIntro.hidden = true;
      action?.();
    };

    function restoreTrackChoice(name, desired) {
      const select = setting(name);
      const options = Array.from(select.options, option => ({ label: option.text, value: option.value }));
      const best = name === 'quality' ? bestQualityOption(options, desired) : null;
      const choice = options.find(option => option.label === desired);
      const automatic = desired === 'Авто' && choice;
      const option = name === 'quality' && !automatic ? best || choice : choice;
      if (!option || restoredTracks.has(name)) return;
      restoredTracks.add(name);
      if (select.value === option.value) return;
      select.value = option.value;
      select.dispatchEvent(new Event('change'));
    }

    function updateTracks() {
      if (disposed) return;
      if (!variantSettings.has('quality')) {
        const levels = hls?.levels || [];
        const qualities = levels.map((level, index) => ({ label: level.height ? level.height + 'p' : Math.round(level.bitrate / 1000) + ' кбит/с', value: index }));
        if (qualities.length > 1) qualities.unshift({ label: 'Авто', value: -1 });
        if (!qualities.length && nativeDirect && active.hls) qualities.push({ label: 'Авто', value: -1 });
        else if (!qualities.length && video.videoHeight) qualities.push({ label: video.videoHeight + 'p', value: video.videoHeight });
        setOptions('quality', qualities, hls?.manualLevel, value => { if (hls) hls.nextLevel = Number(value); });
      }
      if (!variantSettings.has('audio')) {
        const audio = Array.from(hls ? hls.audioTracks : video.audioTracks || []);
        const selected = hls ? hls.audioTrack : audio.findIndex(track => track.enabled);
        setOptions('audio', audio.map((track, index) => ({
          label: track.name || track.label || track.lang || track.language || 'Дорожка ' + (index + 1), value: index
        })), selected, value => {
          if (hls) hls.audioTrack = Number(value);
          else audio.forEach((track, index) => { track.enabled = index === Number(value); });
        });
      }
      const hlsSubtitles = hls?.subtitleTracks || [];
      const tracks = hlsSubtitles.length ? hlsSubtitles : Array.from(video.textTracks || []).filter(track => track.kind === 'subtitles' || track.kind === 'captions');
      if (tracks.length) {
        const selected = hlsSubtitles.length ? hls.subtitleTrack : tracks.findIndex(track => track.mode === 'showing');
        setOptions('subtitles', [{ label: 'Выключены', value: -1 }, ...tracks.map((track, index) => ({
          label: track.name || track.label || track.lang || track.language || 'Субтитры ' + (index + 1), value: index
        }))], selected, value => {
          if (hlsSubtitles.length) hls.subtitleTrack = Number(value);
          else tracks.forEach((track, index) => { track.mode = index === Number(value) ? 'showing' : 'disabled'; });
        });
      } else {
        setOptions('subtitles', []);
      }
      readEmbedOptions();
      if (!media) {
        for (const name of ['audio', 'quality']) {
          if (!variantSettings.has(name) && preferred[name] && (name !== 'quality' || !isQualityProbe())) restoreTrackChoice(name, String(preferred[name]));
        }
      } else if (!restoringEmbed && preferred.quality && !isQualityProbe()) {
        queueMicrotask(() => {
          if (!disposed && !restoringEmbed && !isQualityProbe()) restoreTrackChoice('quality', String(preferred.quality));
        });
      }
    }

    function switchStream(next, autoplay = !video.paused) {
      if (!next || next === active) return;
      cancelCountdown();
      playIntent = autoplay;
      const position = mediaKey(next) === mediaKey(active) ? video.currentTime || pendingTime : 0;
      saveProgress(true);
      progressReady = false;
      active = next;
      renderVariants();
      loadStream(position, autoplay);
    }

    function renderVariants() {
      if (media) {
        readEmbedOptions();
        return;
      }
      variantSettings.clear();
      let candidates = streams.filter(stream => !failed.has(stream.url));
      const episodes = candidates.filter(stream => stream.version === active.version && stream.episode != null)
        .sort((a, b) => Number(a.season || 0) - Number(b.season || 0) || Number(a.episode) - Number(b.episode));
      const nextEpisode = episodes.find(stream => Number(stream.season || 0) > Number(active.season || 0) ||
        (String(stream.season) === String(active.season) && Number(stream.episode) > Number(active.episode)));
      button('next').hidden = !nextEpisode;
      button('next').onclick = () => {
        const choices = episodes.filter(stream => nextEpisode && mediaKey(stream) === mediaKey(nextEpisode));
        const preferred = matchingStream(choices, { ...nextEpisode, translation: active.translation, quality: active.quality });
        switchStream(bestQualityStream(choices, preferred || nextEpisode, active.quality), true);
      };
      for (const [field, name] of dimensions) {
        const values = [...new Set(candidates.map(stream => stream[field]).filter(value => value != null && value !== '').map(String))];
        if (field === 'season' || field === 'episode') values.sort((a, b) => Number(a) - Number(b));
        if (!values.length) {
          setOptions(name, []);
          continue;
        }
        variantSettings.add(name);
        const choices = candidates;
        setOptions(name, values.map(value => ({ label: value, value })), active[field], value => {
          const matching = choices.filter(stream => String(stream[field]) === value);
          // Keep the remaining selections, including translation and quality, when available.
          const next = matching.find(stream => dimensions.every(([key]) => key === field || String(stream[key]) === String(active[key])));
          const sameVoice = matching.find(stream => String(stream.translation) === String(active.translation));
          const candidate = next || sameVoice || matching[0];
          switchStream(field === 'quality' ? candidate : bestQualityStream(choices, candidate, active.quality));
        });
        candidates = candidates.filter(stream => String(stream[field]) === String(active[field]));
      }
    }

    function failStream(notFound, networkError = false) {
      if (disposed) return;
      if (!notFound && networkError) return onError(false, true);
      failed.add(active.url);
      const choices = streams.filter(stream => !failed.has(stream.url) && mediaKey(stream) === mediaKey(active));
      const sameVoice = choices.find(stream => String(stream.translation ?? '') === String(active.translation ?? ''));
      const backup = bestQualityStream(choices, sameVoice || choices[0], active.quality);
      if (backup) switchStream(backup, true);
      else onError(notFound);
    }

    function clearMedia() {
      if (hls) { hls.destroy(); hls = null; }
      video.pause();
      if (media) return;
      video.removeAttribute('src');
      video.querySelectorAll('track').forEach(track => track.remove());
      video.load();
    }

    async function loadStream(position, autoplay) {
      const current = ++generation;
      progressReady = false;
      restoredTracks.clear();
      // Capture before the old source is removed, or the video surface may go black.
      setLoading(true);
      clearMedia();
      video.playbackRate = Number(setting('speed').value);
      seeking = false;
      preview.hidden = true;
      thumbnails.reset();
      lastIntroCheck = -1;
      skipIntro.hidden = true;
      pendingTime = position;
      lastSaved = 0;
      for (const name of ['quality', 'audio', 'subtitles']) {
        if (!variantSettings.has(name)) setOptions(name, []);
      }
      if (loader) onState('loading');
      setLoading(true);
      for (const subtitle of Array.isArray(active.subtitles) ? active.subtitles : []) {
        const url = safeMediaURL(subtitle?.url);
        if (!url) continue;
        const track = document.createElement('track');
        track.kind = 'subtitles';
        track.src = url.href;
        track.label = subtitle.label || subtitle.language || 'Субтитры';
        track.srclang = subtitle.language || 'ru';
        video.append(track);
      }
      try {
        if (active.hls && !video.canPlayType('application/vnd.apple.mpegurl')) {
          const Hls = await loadHls();
          if (disposed || generation !== current) return;
          if (!Hls.isSupported()) throw Error('HLS unavailable');
          hls = new Hls({
            enableWorker: true,
            capLevelToPlayerSize: true,
            maxBufferLength: lowPower ? 18 : 30,
            maxMaxBufferLength: lowPower ? 35 : 60,
            backBufferLength: lowPower ? 12 : 30,
            maxBufferSize: (lowPower ? 24 : 48) * 1024 * 1024
          });
          hls.on(Hls.Events.MANIFEST_PARSED, () => { updateTracks(); if (autoplay) play(); });
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, updateTracks);
          hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, updateTracks);
          hls.on(Hls.Events.ERROR, (_, data) => {
            if (data.fatal && !disposed && generation === current) {
              failStream(data.response?.code === 404, data.type === Hls.ErrorTypes.NETWORK_ERROR);
            }
          });
          hls.loadSource(active.url);
          hls.attachMedia(video);
        } else {
          video.src = active.url;
          if (autoplay) play();
          // Do not trap a paused native video behind the loading overlay.
          if (nativeDirect && video.paused) setLoading(false, 'waiting-for-play');
        }
      } catch { if (!disposed && generation === current) failStream(false); }
    }

    setting('speed').addEventListener('change', event => {
      preferences.speed = Number(event.target.value);
      video.playbackRate = preferences.speed;
      storePreferences(preferences);
    });
    setting('autoplay').onchange = event => {
      preferences.autoplay = event.target.value === 'on';
      storePreferences(preferences);
      if (!preferences.autoplay) cancelCountdown();
    };
    function toggleTheater(enabled) {
      setTheater(enabled);
      setting('theater').value = enabled ? 'on' : 'off';
      button('theater').setAttribute('aria-pressed', String(enabled));
      button('theater').setAttribute('aria-label', enabled ? 'Обычный режим' : 'Кинотеатральный режим');
      showControls();
    }
    setting('theater').onchange = event => toggleTheater(event.target.value === 'on');
    button('theater').onclick = () => toggleTheater(setting('theater').value !== 'on');
    async function fullscreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (document.webkitFullscreenElement) document.webkitExitFullscreen();
        else if (root.requestFullscreen) await root.requestFullscreen();
        else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
        else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      } catch { if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); }
    }
    function updateFullscreen() {
      const full = !!(document.fullscreenElement || document.webkitFullscreenElement);
      button('fullscreen').innerHTML = icon(full ? 'exitFullscreen' : 'fullscreen');
      button('fullscreen').setAttribute('aria-label', full ? 'Выйти из полноэкранного режима' : 'На весь экран');
    }

    button('play').onclick = center.onclick = togglePlay;
    setting('fit').onchange = event => { video.style.objectFit = event.target.value; };
    setting('sleep').onchange = event => {
      clearTimeout(sleepTimer);
      const minutes = Number(event.target.value);
      if (minutes) sleepTimer = setTimeout(() => {
        playIntent = false;
        video.pause();
        setting('sleep').value = '0';
      }, minutes * 60000);
    };
    gesture.onclick = event => {
      if (!settings.hidden) return button('settings').click();
      if (!touchControls && event.pointerType !== 'touch' && !event.sourceCapabilities?.firesTouchEvents) return togglePlay();
      const bounds = gesture.getBoundingClientRect();
      const fraction = (event.clientX - bounds.left) / bounds.width;
      const side = fraction < 0.42 ? -1 : fraction > 0.58 ? 1 : 0;
      const now = performance.now();
      clearTimeout(pendingTap);
      if (side && side === lastTapSide && lastTap && now - lastTap < 300) {
        lastTap = 0;
        jump(side * 10, !touchControls);
        return;
      }
      lastTap = now;
      lastTapSide = side;
      pendingTap = setTimeout(() => {
        lastTap = 0;
        if (!touchControls) togglePlay();
        else if (video.paused || root.classList.contains('cg-controls-hidden')) showControls();
        else hideControls();
      }, 300);
    };
    button('back').onclick = () => jump(-10);
    button('forward').onclick = () => jump(10);
    button('mute').onclick = () => { video.muted = !video.muted; if (!video.muted && video.volume === 0) video.volume = 1; };
    button('fullscreen').onclick = fullscreen;
    async function togglePiP() {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else if (video.requestPictureInPicture) await video.requestPictureInPicture();
        else if (video.webkitSetPresentationMode) video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      } catch {}
    }
    button('pip').onclick = togglePiP;
    if (touchControls) {
      button('pip-settings').onclick = togglePiP;
      button('settings-close').onclick = () => button('settings').click();
    }
    button('settings').onclick = () => {
      clearTimeout(settingsTimer);
      const expanded = button('settings').getAttribute('aria-expanded') === 'true';
      button('settings').setAttribute('aria-expanded', String(!expanded));
      if (!expanded) {
        settings.hidden = false;
        settings.classList.remove('cg-settings-closing');
        readEmbedOptions();
      } else {
        settings.classList.add('cg-settings-closing');
        settingsTimer = setTimeout(() => {
          settings.hidden = true;
          settings.classList.remove('cg-settings-closing');
          showControls();
        }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160);
      }
      showControls();
    };
    volume.addEventListener('input', () => { video.muted = false; video.volume = Number(volume.value); });
    seek.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' && !seek.disabled) {
        seeking = true;
        showControls();
      }
    });
    seek.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch' && !seeking) return;
      const bounds = seek.getBoundingClientRect();
      showPreview((event.clientX - bounds.left) / bounds.width);
    });
    seek.addEventListener('pointerleave', () => {
      if (!seeking) { preview.hidden = true; thumbnails.hide(); }
    });
    seek.addEventListener('pointercancel', () => {
      seeking = false;
      preview.hidden = true;
      thumbnails.hide();
      updateTimeline();
    });
    seek.addEventListener('input', () => {
      showPreview(Number(seek.value) / Number(seek.max));
      seeking = true;
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (duration) { seek.style.setProperty('--played', `${Number(seek.value) / duration * 100}%`); clock.textContent = `${time(Number(seek.value))} / ${time(duration)}`; }
    });
    function finishSeek() {
      if (Number.isFinite(video.duration) && Math.abs(video.currentTime - Number(seek.value)) > 0.01) {
        setLoading(true);
        video.currentTime = Number(seek.value);
      }
      seeking = false;
      preview.hidden = true;
      thumbnails.hide();
      updateTimeline();
      showControls();
    }
    seek.addEventListener('change', finishSeek);
    seek.addEventListener('pointerup', event => {
      if (event.pointerType === 'touch' && seeking) finishSeek();
    });
    function applyPosition() {
      if (pendingTime > 0 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(pendingTime, Math.max(0, video.duration - 0.1));
      }
      pendingTime = 0;
      progressReady = true;
      updateTimeline();
      updateBuffer();
      saveProgress(true);
    }

    function metadataReady() {
      if (video.playbackRate !== preferences.speed) video.playbackRate = preferences.speed;
      updateTracks();
      if (!restoringEmbed) applyPosition();
    }
    video.addEventListener('loadedmetadata', metadataReady, { signal: listeners.signal });
    video.addEventListener('progress', updateBuffer, { signal: listeners.signal });
    video.addEventListener('seeking', () => { cancelCountdown(); if (!restoringEmbed) setLoading(true); }, { signal: listeners.signal });
    video.addEventListener('seeked', () => {
      if (!restoringEmbed && video.readyState >= 2) setLoading(false);
      updateBuffer();
      saveProgress(true);
    }, { signal: listeners.signal });
    document.addEventListener('visibilitychange', animateTimeline);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(true); }, { signal: listeners.signal });
    window.addEventListener('pagehide', () => saveProgress(true), { signal: listeners.signal });
    video.addEventListener('canplay', () => {
      if (!video.videoWidth) return failStream(true);
      if (!restoringEmbed && !video.seeking) setLoading(false);
      animateTimeline();
    }, { signal: listeners.signal });
    video.addEventListener('playing', () => { if (!restoringEmbed) playIntent = true; if (!restoringEmbed && !video.seeking) setLoading(false); updatePlayUI(); showControls(); animateTimeline(); }, { signal: listeners.signal });
    video.addEventListener('waiting', () => { if (video.currentSrc && (!nativeDirect || !video.paused || video.seeking)) setLoading(true); }, { signal: listeners.signal });
    video.addEventListener('pause', () => {
      if (progressReady && !restoringEmbed && !video.ended) playIntent = false;
      updatePlayUI();
      saveProgress(true);
    }, { signal: listeners.signal });
    video.addEventListener('ended', () => {
      if (!restoringEmbed) setLoading(false);
      updatePlayUI();
      saveProgress(true);
      startCountdown();
    }, { signal: listeners.signal });
    video.addEventListener('timeupdate', () => { updateTimeline(); updateIntro(); thumbnails.capture(); saveProgress(); }, { signal: listeners.signal });
    video.addEventListener('durationchange', updateTimeline, { signal: listeners.signal });
    video.addEventListener('resize', updateTracks, { signal: listeners.signal });
    video.audioTracks?.addEventListener('change', updateTracks, { signal: listeners.signal });
    video.audioTracks?.addEventListener('addtrack', updateTracks, { signal: listeners.signal });
    video.addEventListener('volumechange', () => {
      updateSoundUI();
      preferences.volume = video.volume;
      preferences.muted = video.muted;
      clearTimeout(preferenceTimer);
      preferenceTimer = setTimeout(() => storePreferences(preferences), 140);
    }, { signal: listeners.signal });
    video.addEventListener('error', () => { if (!disposed && video.error && video.error.code !== 1) failStream(video.error.code === 4 && Boolean(media) && !source.localFile, video.error.code === 2 || navigator.onLine === false); }, { signal: listeners.signal });
    video.textTracks?.addEventListener('addtrack', updateTracks, { signal: listeners.signal });
    document.addEventListener('fullscreenchange', updateFullscreen);
    document.addEventListener('webkitfullscreenchange', updateFullscreen);
    for (const event of ['pointermove', 'pointerdown', 'focusin']) {
      root.addEventListener(event, interaction => {
        // A touch on the video surface is handled by the single/double-tap gesture.
        if (touchControls && interaction.target === gesture && event !== 'focusin') return;
        showControls();
      }, { signal: listeners.signal });
    }
    root.addEventListener('keydown', event => {
      if (document.documentElement.classList.contains('cinegram-tv') && /^Arrow/.test(event.key)) return;
      if (!downloadDialog.hidden) {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeDownloadDialog();
        } else if (event.key === 'Tab') {
          const controls = [...downloadDialog.querySelectorAll('button, select:not(:disabled), a[href]')].filter(control => control.getClientRects().length);
          const from = document.activeElement;
          const atBoundary = event.shiftKey ? from === controls[0] : from === controls[controls.length - 1];
          if (atBoundary) {
            event.preventDefault();
            controls[event.shiftKey ? controls.length - 1 : 0]?.focus();
          }
        }
        return;
      }
      if (event.key === 'Escape' && button('settings').getAttribute('aria-expanded') === 'true') return button('settings').click();
      if (event.key === 'Escape' && setting('theater').value === 'on' && !document.fullscreenElement) return toggleTheater(false);
      if (event.target.matches('input, select, a') || (event.key === ' ' && event.target.matches('button'))) return;
      const key = event.key.toLowerCase();
      if (key === ' ' || key === 'k') togglePlay();
      else if (key === 'arrowleft') jump(-10);
      else if (key === 'arrowright') jump(10);
      else if (key === 'arrowup' || key === 'arrowdown') {
        video.muted = false;
        video.volume = Math.max(0, Math.min(1, video.volume + (key === 'arrowup' ? 0.05 : -0.05)));
      }
      else if (/^[0-9]$/.test(key) && Number.isFinite(video.duration)) video.currentTime = video.duration * Number(key) / 10;
      else if (key === 'f') fullscreen();
      else if (key === 'm') button('mute').click();
      else return;
      event.preventDefault();
      showControls();
    }, { signal: listeners.signal });

    renderVariants();
    updateSoundUI();
    if (media) {
      metadataReady();
      if (restoringEmbed) {
        setLoading(true);
        restoreTimer = setTimeout(restoreEmbeddedPlayback, 0);
      } else {
        root.classList.remove('cg-loading');
        onState('ready', availableQuality());
        updatePlayUI();
        animateTimeline();
        showControls();
        if (playIntent && video.paused) play();
        else if (!playIntent) video.pause();
      }
    } else {
      loadStream(pendingTime, playIntent);
    }
    return {
      failStream,
      resumePlayback(enabled) {
        if (disposed) return;
        if (!isQualityProbe() && !variantSettings.has('quality') && preferred.quality) {
          restoreTrackChoice('quality', String(preferred.quality));
        }
        playIntent = enabled;
        if (enabled && video.paused) play();
        else if (!enabled) video.pause();
        saveProgress(true);
      },
      prepareRecovery() {
        saveProgress(true);
        captureFrame(video);
        if (!disposed) {
          setLoading(true);
          progressReady = false;
          video.pause();
        }
        return playIntent;
      },
      destroy() {
        if (disposed) return;
        downloadLookup?.abort();
        listeners.abort();
        saveProgress(true);
        disposed = true;
        generation++;
        clearTimeout(controlsTimer);
        clearTimeout(sleepTimer);
        clearTimeout(settingsTimer);
        clearTimeout(preferenceTimer);
        storePreferences(preferences);
        cancelCountdown();
        clearTimeout(restoreTimer);
        clearTimeout(pendingTap);
        clearTimeout(seekFeedback);
        cancelAnimationFrame(animation);
        thumbnails.destroy();
        document.removeEventListener('visibilitychange', animateTimeline);
        document.removeEventListener('fullscreenchange', updateFullscreen);
        document.removeEventListener('webkitfullscreenchange', updateFullscreen);
        video.textTracks?.removeEventListener('addtrack', updateTracks);
        clearMedia();
      }
    };
  }

  window.CinegramPlayer = { mount, supportedSources, downloadURL, qualityHeight, isUnreleased, isDirect: source => getStreams(source).length > 0 };
})();
