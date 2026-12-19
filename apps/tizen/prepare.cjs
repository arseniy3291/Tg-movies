"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("../node_modules/sharp");
const root = path.resolve(__dirname, "../..");
const output = path.join(root, "apps/bundle/tizen");
(async () => {
  await fs.rm(output, {recursive: true, force: true});
  await fs.mkdir(output, {recursive: true});
  await fs.cp(path.join(root, "public"), output, {recursive: true});
  for (const file of ["config.xml", "remote.js", "api.js", "tv.css", "performance.css"]) {
    await fs.copyFile(path.join(__dirname, file), path.join(output, file));
  }
  const server = await fs.readFile(path.join(root, "server.js"), "utf8");
  const key = server.match(/const KP_KEY = '([^']+)'/);
  if (!key) throw new Error("Kinopoisk API key not found");
  await fs.writeFile(path.join(output, "tv-config.js"), "window.CINEGRAM_TV_API_KEY = " + JSON.stringify(key[1]) + ";\n");
  const index = path.join(output, "index.html");
  let html = await fs.readFile(index, "utf8");
  html = html.replace(/<base href="\/"\s*\/>/i, "")
    .replace(/(src|href)="\/(?!\/)/g, "$1=\"")
    .replace(/<link\b[^>]*\bhref="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*>/gi, "")
    .replace(/<script\b[^>]*\bsrc="https:\/\/telegram\.org\/js\/telegram-web-app\.js"[^>]*>\s*<\/script>/gi, "")
    .replace("</head>", "<link rel=\"stylesheet\" href=\"tv.css\">\n<link rel=\"stylesheet\" href=\"performance.css\">\n<script src=\"tv-config.js\"></script>\n<script src=\"api.js\"></script>\n<script src=\"remote.js\"></script>\n</head>");
  await fs.writeFile(index, html);
  // WGT pages have a file-like origin, so the website's root-relative
  // History API routes cannot be applied to the actual document URL.
  const corePath = path.join(output, "core.v20.js");
  let core = await fs.readFile(corePath, "utf8");
  core = core.replace(/window\.history\.(pushState|replaceState)/g, "window.CineGramTV.$1")
    .replace(/window\.location\.(pathname|search)/g, "window.CineGramTV.$1");
  core = core.replace('new URL(source.url, window.location.origin)', 'new URL(source.url)');
  core = require("./optimize.cjs")(core);
  await fs.writeFile(corePath, core);
  const logo = await sharp(path.join(root, "public/cinegram-icon.svg"), {density: 256})
    .resize(368, 368).png().toBuffer();
  const caption = Buffer.from(`<svg width="512" height="100" xmlns="http://www.w3.org/2000/svg"><text x="256" y="66" text-anchor="middle" fill="#fff" font-family="Arial, sans-serif" font-size="52" font-weight="700" letter-spacing="1">CineGram</text></svg>`);
  await sharp({create:{width:512,height:512,channels:4,background:"#080808"}})
    .composite([{input:logo,left:72,top:20},{input:caption,left:0,top:392}])
    .png().toFile(path.join(output, "icon.png"));
  console.log("Tizen app prepared:", output);
})().catch(error => { console.error(error); process.exitCode = 1; });
