/* Samsung and Android TV remote support for CineGram's web interface. */
(function () {
  'use strict';
  document.documentElement.classList.add('cinegram-tv');

  var selector = 'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),.movie-card,.s-item,.hist-item,#btn-replay-intro,label.toggle-switch,iframe';
  var style = document.createElement('style');
  style.textContent = '[data-cinegram-tv-focus="true"]{outline:4px solid #fff!important;outline-offset:4px!important;box-shadow:0 0 0 7px #e9001b!important}';
  document.head.appendChild(style);

  function visible(el) {
    if (!el || !el.isConnected || el.disabled || el.closest('[hidden],.hidden,[aria-hidden="true"],.dismissed')) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    for (var node = el; node && node.nodeType === 1; node = node.parentElement) {
      var css = window.getComputedStyle(node);
      if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse' || Number(css.opacity) === 0) return false;
    }
    return true;
  }

  function scope() {
    // A visible overlay takes precedence over the screen underneath it.
    var overlays = ['.cg-download-dialog:not([hidden])', '.cg-player-settings:not([hidden])', '#cinegram-intro-container:not(.dismissed)', '#settings-overlay.active', '#search-overlay.active'];
    for (var i = 0; i < overlays.length; i++) {
      var overlay = document.querySelector(overlays[i]);
      if (visible(overlay)) return overlay;
    }
    return document;
  }

  var lastScreenFocus = null;

  function activeScreen() {
    return document.querySelector('.screen.active:not(.hidden)') || document.querySelector('.screen:not(.hidden)');
  }

  function elementsIn(root) {
    return root ? Array.prototype.filter.call(root.querySelectorAll(selector), visible) : [];
  }

  function candidates(current, direction) {
    var overlay = scope();
    if (overlay !== document) return elementsIn(overlay);
    var sidebar = document.getElementById('bottom-nav');
    var screen = activeScreen();
    if (sidebar && sidebar.contains(current)) {
      // Up/down stay in the sidebar; right explicitly returns to the screen.
      return direction === 'right' ? elementsIn(screen) : elementsIn(sidebar);
    }
    // Up/down within content must never jump sideways into the navigation.
    return elementsIn(screen);
  }

  function focus(el) {
    if (!el) return;
    if (!el.matches('button,a[href],input,select,textarea,iframe,[tabindex]')) el.setAttribute('tabindex', '-1');
    try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
    if (document.activeElement !== el) return;
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' }); }
    catch (_) { el.scrollIntoView(false); }
  }

  function nearest(items, current, direction) {
    var base = current.getBoundingClientRect();
    var cx = base.left + base.width / 2, cy = base.top + base.height / 2;
    var winner = null, best = Infinity;
    items.forEach(function (el) {
      if (el === current || current.contains(el) || el.contains(current)) return;
      var rect = el.getBoundingClientRect();
      var dx = rect.left + rect.width / 2 - cx, dy = rect.top + rect.height / 2 - cy;
      var forward = direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy;
      if (forward <= 1) return;
      var lateral = Math.abs(direction === 'left' || direction === 'right' ? dy : dx);
      // Prefer nearby items in the same row/column, with a gentle penalty for diagonals.
      var score = forward + lateral * 2 + lateral * lateral / Math.max(forward, 1);
      if (score < best) { best = score; winner = el; }
    });
    return winner;
  }

  function back() {
    var playerModal = document.querySelector('.cg-download-dialog:not([hidden]) [data-action="download-close"]') || document.querySelector('.cg-player-settings:not([hidden])');
    if (visible(playerModal)) {
      var close = playerModal.matches('button') ? playerModal : playerModal.closest('.cinegram-player').querySelector('[data-action="settings"]');
      if (close) { close.click(); return true; }
    }
    var closeIds = ['intro-skip-btn', 'btn-settings-close', 'btn-search-close-top', 'btn-player-close', 'btn-back', 'btn-secret-close'];
    for (var i = 0; i < closeIds.length; i++) {
      var button = document.getElementById(closeIds[i]);
      if (visible(button)) {
        button.click();
        if (closeIds[i] === 'btn-player-close') {
          var play = document.getElementById('btn-play');
          if (visible(play)) focus(play);
        }
        return true;
      }
    }
    var active = document.querySelector('.screen.active');
    if (active && active.id !== 'screen-home') {
      var home = document.querySelector('.nav-btn[data-screen="home"]');
      if (home) { home.click(); return true; }
    }
    // Leave the app rather than navigating to an unrelated browser history entry.
    if (window.tizen && window.tizen.application) {
      try { window.tizen.application.getCurrentApplication().exit(); return true; } catch (_) {}
    }
    return false;
  }
  window.CinegramTVBack = back;

  document.addEventListener('focusin', function (event) {
    var old = document.querySelector('[data-cinegram-tv-focus="true"]');
    if (old) old.removeAttribute('data-cinegram-tv-focus');
    if (event.target && event.target.matches(selector)) {
      event.target.setAttribute('data-cinegram-tv-focus', 'true');
      var screen = activeScreen();
      if (screen && screen.contains(event.target)) lastScreenFocus = event.target;
    }
  });
  document.addEventListener('focusout', function (event) {
    if (event.target) event.target.removeAttribute('data-cinegram-tv-focus');
  });
  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    var code = event.keyCode || event.which;
    var key = event.key;
    var current = document.activeElement;
    var textEditing = current && (current.isContentEditable || current.tagName === 'TEXTAREA' || (current.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit)$/.test(current.type)));
    var selecting = current && current.tagName === 'SELECT';
    var range = current && current.tagName === 'INPUT' && current.type === 'range';
    if (code === 10009 || code === 461 || key === 'BrowserBack' || key === 'Escape') {
      event.preventDefault();
      if (textEditing || selecting) {
        current.blur();
      } else back();
      return;
    }
    var direction = ({ 37: 'left', 38: 'up', 39: 'right', 40: 'down' })[code];
    if (direction) {
      // The on-screen keyboard, selection lists and sliders own their editing keys.
      if (textEditing || selecting || (range && (direction === 'left' || direction === 'right'))) return;
      var sidebar = document.getElementById('bottom-nav');
      var inSidebar = sidebar && sidebar.contains(current);
      var overlay = scope();
      // After opening a player, the first Down goes to its source controls,
      // even when a wide play button is geometrically closer to the iframe.
      var player = document.getElementById('kinobox-container');
      if (overlay === document && current && current.id === 'btn-play' && direction === 'down' && visible(player)) {
        var source = Array.prototype.filter.call(player.querySelectorAll('.cg-player-variants select, .cg-player-control-row button, #player-sources .source-btn'), visible)[0];
        event.preventDefault();
        if (source) focus(source);
        else {
          try { player.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'auto' }); }
          catch (_) { player.scrollIntoView(); }
        }
        return;
      }
      var items = candidates(current, direction);
      var next;
      if (inSidebar && direction === 'right' && lastScreenFocus && items.indexOf(lastScreenFocus) >= 0) {
        next = lastScreenFocus;
      } else {
        next = items.indexOf(current) < 0 ? items[0] : nearest(items, current, direction);
      }
      // Deliberate left from the leftmost screen control opens the sidebar.
      if (!next && !inSidebar && direction === 'left' && overlay === document) {
        next = nearest(elementsIn(sidebar), current, 'left');
      }
      if (next) { event.preventDefault(); focus(next); return; }
      // If there are no focusable elements below yet (for example, while
      // players are loading), allow the remote to scroll the current screen.
      var screen = activeScreen();
      var scroll = screen && screen.querySelector('.movie-page-scroll, .home-scroll');
      if (overlay === document && !inSidebar && scroll && (direction === 'down' || direction === 'up')) {
        var before = scroll.scrollTop;
        scroll.scrollTop += (direction === 'down' ? 1 : -1) * Math.max(120, scroll.clientHeight * 0.65);
        if (scroll.scrollTop !== before) event.preventDefault();
      }
      return;
    }
    if ((code === 13 || key === 'Enter') && current && !textEditing && !selecting && !range && current.matches(selector) && current.tagName !== 'IFRAME') {
      event.preventDefault();
      current.click();
    }
  });
})();
