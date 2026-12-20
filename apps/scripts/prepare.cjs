'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const esbuild = require('esbuild');
const sharp = require('sharp');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const apps = path.join(root, 'apps');
const publicDir = path.join(root, 'public');

async function copyPublic(destination) {
  await fs.rm(destination, { recursive: true, force: true });
  await fs.cp(publicDir, destination, { recursive: true, filter: source => source !== path.join(publicDir, 'media') });
}

async function main() {
  const out = path.join(apps, 'bundle');
  await fs.mkdir(out, { recursive: true });
  await esbuild.build({ entryPoints: [path.join(apps, 'shared/backend.cjs')], outfile: path.join(out, 'backend.cjs'),
    bundle: true, platform: 'node', target: 'node22', format: 'cjs', nodePaths: [path.join(apps, 'node_modules')],
    define: { 'require.main': 'undefined' }, external: ['electron'], logLevel: 'info' });
  await copyPublic(path.join(out, 'public'));
  // The macOS shell marks the document before the catalogue initializes.
  const desktopIndex = path.join(out, 'public/index.html');
  let desktopHtml = await fs.readFile(desktopIndex, 'utf8');
  for (const asset of ['core.v20.js', 'cinegram-player.js', 'main.v20.css', 'cinegram-player.css']) {
    const hash = createHash('sha256').update(await fs.readFile(path.join(publicDir, asset))).digest('hex').slice(0, 12);
    desktopHtml = desktopHtml.replace(new RegExp('(/' + asset.replace(/\./g, '\\.') + ')(?:\\?[^"\']*)?(["\'])', 'g'), '$1?v=' + hash + '$2');
  }
  await fs.copyFile(path.join(apps, 'desktop/mac.css'), path.join(out, 'public/mac.css'));
  await fs.writeFile(desktopIndex, desktopHtml
    .replace(/<script\b[^>]*\bsrc=["']https:\/\/telegram\.org\/js\/telegram-web-app\.js["'][^>]*>\s*<\/script>/gi, '')
    .replace('</head>', '<script>if (window.cinegramDesktopMac) document.documentElement.classList.add("cinegram-mac");</script>\n<link rel="stylesheet" href="/mac.css?v=1"/>\n</head>'));
  const icon = await sharp(path.join(root, 'public/cinegram-icon.svg'), { density: 768 }).resize(1024, 1024)
    .flatten({ background: '#080808' }).png().toBuffer();
  await fs.writeFile(path.join(out, 'icon.png'), icon);
  if (process.argv.includes('android')) {
    const assets = path.join(apps, 'android/app/src/main/assets');
    await fs.mkdir(assets, { recursive: true });
    await copyPublic(path.join(assets, 'public'));
    // Bundle the helper so a clean build needs only apps/node_modules.
    const helper = path.join(out, 'shield-helper.cjs');
    await esbuild.build({ entryPoints: [path.join(root, 'providers/adblock.js')], outfile: helper,
      bundle: true, platform: 'node', target: 'node22', format: 'cjs', nodePaths: [path.join(apps, 'node_modules')] });
    const { buildClientShieldScript } = require(helper);
    const token = 'https://cinegram-origin.invalid/__SOURCE__';
    await fs.writeFile(path.join(assets, 'shield.html'), buildClientShieldScript(token));
    await fs.rm(helper);
    const java = path.join(apps, 'android/app/src/main/java/app/cinegram/AppConfig.java');
    // The metadata API key is the same configured in the existing server.
    const source = await fs.readFile(path.join(root, 'server.js'), 'utf8');
    const key = source.match(/const KP_KEY = '([^']+)'/)[1];
    await fs.writeFile(java, 'package app.cinegram;\nfinal class AppConfig { static final String KP_KEY = ' + JSON.stringify(key) + '; }\n');
    const res = path.join(apps, 'android/app/src/main/res/drawable');
    await fs.mkdir(res, { recursive: true });
    await sharp(icon).resize(192, 192).toFile(path.join(res, 'app_icon.png'));

    // The Android TV flavour shares the Android local API and the TV remote UI.
    const tvAssets = path.join(apps, 'android/app/src/tv/assets/public');
    await fs.rm(tvAssets, { recursive: true, force: true });
    await fs.mkdir(tvAssets, { recursive: true });
    for (const file of ['tv.css', 'performance.css', 'remote.js']) {
      await fs.copyFile(path.join(apps, 'tizen', file), path.join(tvAssets, file));
    }
    const html = await fs.readFile(path.join(publicDir, 'index.html'), 'utf8');
    await fs.writeFile(path.join(tvAssets, 'index.html'), html.replace('</head>',
      '<link rel="stylesheet" href="/tv.css">\n<link rel="stylesheet" href="/performance.css">\n<link rel="stylesheet" href="/android-tv.css">\n<script src="/remote.js" defer></script>\n</head>'));
    await fs.copyFile(path.join(apps, 'android/tv.css'), path.join(tvAssets, 'android-tv.css'));
    const tvRes = path.join(apps, 'android/app/src/tv/res/drawable');
    await fs.mkdir(tvRes, { recursive: true });
    const caption = Buffer.from('<svg width="220" height="180" xmlns="http://www.w3.org/2000/svg"><text x="110" y="100" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-size="29" font-weight="bold">CineGram</text></svg>');
    await sharp({create:{width:320,height:180,channels:4,background:'#080808'}})
      .composite([{input:await sharp(icon).resize(80,80).toBuffer(),left:16,top:50},{input:caption,left:100,top:0}])
      .png().toFile(path.join(tvRes, 'tv_banner.png'));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
