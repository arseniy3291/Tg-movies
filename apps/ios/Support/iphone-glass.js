/* Glass navigation for iPhone and iPad; existing screens remain the source of truth. */
(function () {
  'use strict';
  function init() {
    if (!document.documentElement.classList.contains('cinegram-iphone') && !document.documentElement.classList.contains('cinegram-native-glass')) return;
    if (document.getElementById('iphone-glass-nav')) return;
    var original = document.getElementById('bottom-nav');
    if (!original) return;
    var nav = document.createElement('nav');
    nav.id = 'iphone-glass-nav';
    nav.setAttribute('aria-label', 'Основная навигация');
    nav.innerHTML = '<div class="glass-tabs">' +
      '<button type="button" class="glass-tab" data-glass-screen="home" aria-label="Главная"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg><span>Главная</span></button>' +
      '<button type="button" class="glass-tab" data-glass-screen="collections" aria-label="Закладки"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg><span>Закладки</span></button>' +
      '<button type="button" class="glass-tab" data-glass-screen="profile" aria-label="Профиль"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg><span>Профиль</span></button>' +
      '</div><button type="button" class="glass-search" aria-label="Поиск"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg></button>';
    document.body.appendChild(nav);

    var selected = 'home';
    function originalButton(screen) { return original.querySelector('.nav-btn[data-screen="' + screen + '"]'); }
    function goHome() { var button = originalButton('home'); if (button) button.click(); }
    function animateScreen(element) {
      if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      element.animate([{opacity: 0, transform: 'translateX(18px)'}, {opacity: 1, transform: 'translateX(0)'}], {duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)'});
    }
    function sync() {
      nav.hidden = original.style.display === 'none';
      var active = original.querySelector('.nav-btn.active');
      var screen = active && active.dataset.screen;
      selected = !screen || screen === 'home' ? 'home' : screen === 'watchlist' ? 'collections' : 'profile';
      nav.querySelectorAll('.glass-tab').forEach(function (button) {
        var on = button.dataset.glassScreen === selected;
        button.classList.toggle('active', on);
        if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
      });
    }
    nav.querySelector('[data-glass-screen="home"]').addEventListener('click', function () {
      selected = 'home'; goHome(); animateScreen(document.getElementById('screen-home')); sync();
    });
    nav.querySelector('[data-glass-screen="collections"]').addEventListener('click', function () { var button = originalButton('watchlist'); if (button) button.click(); animateScreen(document.getElementById('screen-watchlist')); sync(); });
    nav.querySelector('[data-glass-screen="profile"]').addEventListener('click', function () {
      selected = 'profile';
      var button = originalButton('settings'); if (button) button.click();
      animateScreen(document.getElementById('screen-settings')); sync();
    });
    nav.querySelector('.glass-search').addEventListener('click', function () {
      if (!document.querySelector('#screen-home.active')) goHome();
      var search = document.getElementById('btn-search-open'); if (search) search.click();
    });
    new MutationObserver(sync).observe(original, { attributes: true, attributeFilter: ['style', 'class'], subtree: true });
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
