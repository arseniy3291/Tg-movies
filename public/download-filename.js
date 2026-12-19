'use strict';

(function (root) {
  function cleanPart(value, maxBytes) {
    const text = String(value ?? '').normalize('NFC')
      .replace(/[<>:"/\\|?*\x00-\x1f\x7f-\x9f]/g, ' ')
      .replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
    let result = '';
    let bytes = 0;
    for (const char of text) {
      const code = char.codePointAt(0);
      bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
      if (bytes > maxBytes) break;
      result += char;
    }
    return result.replace(/[. ]+$/g, '');
  }

  function episodePart(value, prefix, label) {
    const text = cleanPart(value, 16);
    if (!text) return '';
    return /^\d+$/.test(text) ? prefix + text.padStart(2, '0') : `${label} ${text}`;
  }

  function formatDownloadFilename({ title, season, episode, quality, filename }) {
    if (typeof title !== 'string' || !title.trim()) return filename || 'CineGram.mp4';
    const movieTitle = cleanPart(title, 144) || 'CineGram';
    const seasonLabel = episodePart(season, 'S', 'Сезон');
    const episodeLabel = episodePart(episode, 'E', 'Серия');
    const episodic = seasonLabel.startsWith('S') && episodeLabel.startsWith('E') ? seasonLabel + episodeLabel : [seasonLabel, episodeLabel].filter(Boolean).join(' ');
    const qualityText = cleanPart(quality, 32);
    const resolution = /^\d{3,4}p?$/i.test(qualityText) ? parseInt(qualityText, 10) + 'p' : qualityText || 'Исходное качество';
    const extension = String(filename || '').match(/\.(mp4|webm|mov|m4v|mkv)$/i)?.[0].toLowerCase() || '.mp4';
    return [movieTitle, episodic, resolution].filter(Boolean).join(' - ') + extension;
  }

  if (typeof module === 'object' && module.exports) module.exports = formatDownloadFilename;
  else root.CinegramDownloadFilename = formatDownloadFilename;
})(globalThis);
