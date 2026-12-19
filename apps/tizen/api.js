/* Tizen catalogue adapter and remote CineGram player sources. */
(function () {
  'use strict';

  const originalFetch = window.fetch.bind(window);
  const apiOrigin = 'https://kinopoiskapiunofficial.tech';
  const playerOrigin = 'https://tg-movies-puce.vercel.app';
  const curated = {
    'netflix': [4365427, 915196, 1044004, 655800, 1301710, 1045553, 1046206, 716587],
    'hbo': [464963, 1178445, 839458, 1227803, 681831, 986788, 79848, 402955],
    'apple tv': [1309707, 1048143, 1343318, 462765, 4541515, 673871, 4397580],
    'кинопоиск': [1355059, 1405843, 1355060, 4642708, 4642803],
    'amazon prime': [460586, 1171895, 1209839, 982730, 1112513],
    'амедиатека': [863009, 277537, 1321182, 1197956, 2000461, 737644]
  };

  function imageUrl(value) {
    if (!value) return '';
    const raw = String(value);
    if (raw.indexOf('/api/image?') === 0) {
      return new URLSearchParams(raw.slice(raw.indexOf('?') + 1)).get('url') || '';
    }
    return raw;
  }
  // A TV widget can be loaded from a file URL: History API cannot navigate
  // from that origin to /movie/... . Keep application routes in memory instead.
  const tv = window.CineGramTV = window.CineGramTV || {};
  tv.pathname = '/';
  tv.search = '';
  function updateRoute(state, title, path) {
    if (path == null) return;
    const base = 'https://cinegram.invalid' + tv.pathname + tv.search;
    const next = new URL(String(path), base);
    if (next.origin !== 'https://cinegram.invalid') throw new Error('Недопустимый адрес приложения.');
    tv.pathname = next.pathname;
    tv.search = next.search;
  }
  tv.pushState = updateRoute;
  tv.replaceState = updateRoute;
  tv.imageUrl = imageUrl;

  function rating(raw) {
    if (raw === null || raw === undefined || raw === '' || raw === 'null') return '';
    const number = parseFloat(raw);
    if (!Number.isFinite(number) || number <= 0) return '';
    return (typeof raw === 'string' && raw.endsWith('%') ? number / 10 : number).toFixed(1);
  }
  function card(item) {
    if (!item) return null;
    const id = item.kinopoiskId || item.filmId;
    const poster = imageUrl(item.posterUrlPreview || item.posterUrl || '');
    if (!id || !poster || poster.includes('no-poster.png')) return null;
    const year = item.year && String(item.year) !== 'null' ? String(item.year) : '';
    const genres = (item.genres || []).map(g => g.genre).filter(Boolean);
    const kp = rating(item.ratingKinopoisk == null ? item.rating : item.ratingKinopoisk);
    const imdb = rating(item.ratingImdb);
    return { id: String(id), provider: 'kinopoisk', title: item.nameRu || item.nameOriginal || item.nameEn || 'Без названия',
      originalTitle: item.nameOriginal || item.nameEn || '', poster: poster, year: year,
      info: [year, genres.slice(0, 2).join(', ')].filter(Boolean).join(', '),
      rating: kp || imdb || rating(item.ratingAwait), ratingKp: kp, ratingImdb: imdb, url: '/movie/' + id };
  }
  function cards(items) { return (items || []).map(card).filter(Boolean); }

  async function kp(path) {
    const key = window.CINEGRAM_TV_API_KEY;
    if (typeof key !== 'string' || !key) throw new Error('Не настроен ключ каталога CineGram.');
    const response = await originalFetch(apiOrigin + path, { headers: { 'X-API-KEY': key } });
    if (!response.ok) throw new Error('Каталог недоступен: HTTP ' + response.status);
    return response.json();
  }
  function pageOf(params) { return Math.max(1, parseInt(params.get('page'), 10) || 1); }
  function append(params, key, value) { if (value) params.set(key, value); }

  async function popular(params) {
    let type = 'TOP_POPULAR_MOVIES';
    if (params.get('type') === 'series') type = params.get('sort') === 'rating' ? 'TOP_250_TV_SHOWS' : 'POPULAR_SERIES';
    else if (params.get('sort') === 'rating') type = 'TOP_250_MOVIES';
    const result = await kp('/api/v2.2/films/collections?type=' + type + '&page=' + pageOf(params));
    return cards(result.items);
  }
  async function discover(params) {
    const query = new URLSearchParams({ order: params.get('sort') === 'rating' ? 'RATING' : 'NUM_VOTE',
      ratingFrom: '6', page: String(pageOf(params)), type: params.get('type') === 'series' ? 'TV_SERIES' : 'FILM' });
    append(query, 'genres', params.get('genre'));
    const result = await kp('/api/v2.2/films?' + query.toString());
    return cards(result.items);
  }
  async function search(params) {
    const q = (params.get('q') || '').trim();
    const genre = params.get('genre') || '', year = params.get('year') || '', from = params.get('ratingFrom') || '';
    const page = pageOf(params);
    if (!q && !genre && !year && !from) return [];
    let pinned = [];
    const ids = curated[q.toLowerCase()];
    if (!genre && !year && !from && ids && page === 1) {
      pinned = cards(await Promise.all(ids.map(id => kp('/api/v2.2/films/' + id).catch(() => null))));
    }
    let result;
    if (!genre && !year && !from && q) {
      result = await kp('/api/v2.1/films/search-by-keyword?keyword=' + encodeURIComponent(q) + '&page=' + page);
      result = cards(result.films);
    } else {
      const query = new URLSearchParams({ order: 'NUM_VOTE', page: String(page) });
      append(query, 'keyword', q); append(query, 'genres', genre); append(query, 'ratingFrom', from);
      if (year) { const years = year.split('-'); query.set('yearFrom', years[0]); query.set('yearTo', years[1] || years[0]); }
      result = cards((await kp('/api/v2.2/films?' + query.toString())).items);
    }
    const seen = new Set();
    return pinned.concat(result).filter(item => { if (seen.has(item.id)) return false; seen.add(item.id); return true; });
  }
  async function movie(params) {
    const id = String(params.get('id') || params.get('url') || '').split('/').pop().trim();
    if (!/^\d+$/.test(id)) throw new Error('Неверный ID фильма Кинопоиска');
    const [data, staff] = await Promise.all([kp('/api/v2.2/films/' + id), kp('/api/v1/staff?filmId=' + id).catch(() => [])]);
    const people = Array.isArray(staff) ? staff : [];
    const names = (kind, count) => people.filter(s => s.professionKey === kind).slice(0, count).map(s => s.nameRu || s.nameEn).filter(Boolean).join(', ');
    const kpRating = rating(data.ratingKinopoisk), imdb = rating(data.ratingImdb);
    return { id: String(data.kinopoiskId || id), provider: 'kinopoisk', title: data.nameRu || data.nameOriginal || data.nameEn || 'Без названия',
      originalTitle: data.nameOriginal || data.nameEn || '', description: data.description || data.shortDescription || 'Нет описания',
      poster: imageUrl(data.posterUrl || ''), year: data.year ? String(data.year) : '', genre: (data.genres || []).map(g => g.genre).join(', '),
      rating: kpRating || imdb || rating(data.ratingAwait), ratingKp: kpRating, ratingImdb: imdb,
      ratingKpCount: data.ratingKinopoiskVoteCount || 0, ratingImdbCount: data.ratingImdbVoteCount || 0,
      countries: (data.countries || []).map(c => c.country).join(', '), length: data.filmLength ? data.filmLength + ' мин.' : '',
      directors: names('DIRECTOR', 3), actors: names('ACTOR', 8), url: '/movie/' + (data.kinopoiskId || id), videoSources: [] };
  }

  window.fetch = async function (input, init) {
    const raw = typeof input === 'string' ? input : input && input.url;
    // Only intercept the root-relative API calls made by CineGram itself.
    if (typeof raw !== 'string' || raw.indexOf('/api/') !== 0) return originalFetch(input, init);
    const parts = raw.split('?');
    const params = new URLSearchParams(parts.slice(1).join('?'));
    let data;
    switch (parts[0]) {
      case '/api/popular': data = await popular(params); break;
      case '/api/search': data = await search(params); break;
      case '/api/discover': data = await discover(params); break;
      case '/api/movie': data = await movie(params); break;
      case '/api/video-sources': {
        let response;
        try { response = await originalFetch(playerOrigin + raw, init); }
        catch (_) { throw new Error('Не удалось подключиться к серверу плееров. Проверьте подключение к интернету.'); }
        if (!response.ok) throw new Error('Сервер плееров недоступен: HTTP ' + response.status);
        data = await response.json();
        data.sources = (Array.isArray(data.sources) ? data.sources : []).map(function (source) {
          return Object.assign({}, source, { url: new URL(source.url, playerOrigin).href });
        });
        break;
      }
      case '/api/image': {
        const url = imageUrl(raw);
        if (!/^https:\/\//i.test(url)) throw new Error('Неверный адрес изображения.');
        return originalFetch(url, init);
      }
      default: throw new Error('Функция пока не поддерживается на телевизоре.');
    }
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  };
})();
