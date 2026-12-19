'use strict';

// Transform only the copied TV bundle. Fail rather than silently ship partial
// optimizations when upstream markers change.
function replaceRange(source, start, end, replacement) {
  const from = source.indexOf(start);
  if (from < 0 || source.indexOf(start, from + start.length) !== -1) {
    throw new Error('Tizen optimization marker missing or ambiguous: ' + start);
  }
  const to = source.indexOf(end, from + start.length);
  if (to < 0) throw new Error('Tizen optimization end marker missing: ' + end);
  return source.slice(0, from) + replacement + source.slice(to);
}

module.exports = function optimizeTizenCore(source) {
  if (typeof source !== 'string') throw new TypeError('Expected the original core script as text');

  source = replaceRange(source, '(function initAsciiBanner() {', '\n//',
    '// TV: the animated canvas is omitted.\n');
  source = replaceRange(source, 'function initAutoPerformanceDetector() {', 'function initCinegramIntro() {',
    '// TV uses a fixed lightweight UI; no continuous FPS measurement.\nfunction initAutoPerformanceDetector() {}\n\n');
  source = replaceRange(source, 'function initCinegramIntro() {', '(function init() {',
    'function initCinegramIntro() {\n  const container = byId(\'cinegram-intro-container\');\n  if (container) container.classList.add(\'dismissed\');\n}\n\n');
  source = replaceRange(source, '  let prefetchTimer = null;', '  return div;',
    '  // TV: avoid hover prefetch and keep watchlist controls in the details view.\n\n');
  const duplicatePlayListener = "byId('btn-play')?.addEventListener('click', launchKinobox);";
  if (!source.includes(duplicatePlayListener)) throw new Error('Play button marker missing');
  source = source.replace(duplicatePlayListener, '// The TV play button listener is already installed above.');
  return source;
};
