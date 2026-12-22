/* Builds the icon set from the infall mark (picked params, logo-pick-2026-12-21).

   Writes:
     assets/favicon.svg        the small-size level of the mark (SMALL in favicon-geom.js):
                               solid two-arm spiral, the only level that reads at 16 px
     assets/favicon-16.png     raster of the same SVG
     assets/favicon-32.png
     assets/favicon-48.png
     assets/apple-touch-icon.png  180 px of the same small glyph on the --carbon plate,
                               because iOS drops transparency and the thin outer tails of
                               the full mark vanish at home-screen size

   Run: NODE_PATH=<npx cache with playwright-core> node scripts/make-icons.cjs    */

const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-core');
const G = require('./favicon-geom.js');

const ROOT = path.resolve(__dirname, '..');
const CHROME = process.env.PW_CHROMIUM ||
  path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe');
const PLATE = '#0b0c10';   // --carbon

const svgSmall = G.svg(G.SMALL, { size: 96 });
const urlSmall = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgSmall);

const TARGETS = [
  { file: 'favicon-16.png', size: 16, url: urlSmall, bg: 'transparent' },
  { file: 'favicon-32.png', size: 32, url: urlSmall, bg: 'transparent' },
  { file: 'favicon-48.png', size: 48, url: urlSmall, bg: 'transparent' },
  { file: 'apple-touch-icon.png', size: 180, url: urlSmall, bg: PLATE },
];

(async () => {
  fs.writeFileSync(path.join(ROOT, 'assets', 'favicon.svg'), svgSmall + '\n');
  console.log('favicon.svg'.padEnd(22) + svgSmall.length + ' bytes  (small-size level)');

  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  const page = await context.newPage();

  for (const t of TARGETS) {
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}</style>`
      + `<div id="box" style="width:${t.size}px;height:${t.size}px;background:${t.bg === 'transparent' ? 'transparent' : t.bg}">`
      + `<img id="m" src="${t.url}" width="${t.size}" height="${t.size}" style="display:block">`,
      { waitUntil: 'load' });
    await page.waitForFunction(() => {
      const i = document.getElementById('m');
      return i && i.complete && i.naturalWidth > 0;
    });
    const el = await page.$('#box');
    await el.screenshot({
      path: path.join(ROOT, 'assets', t.file),
      omitBackground: t.bg === 'transparent',
    });
    const bytes = fs.statSync(path.join(ROOT, 'assets', t.file)).size;
    console.log(`${t.file.padEnd(22)} ${t.size}x${t.size}  ${bytes} bytes  ${t.bg === 'transparent' ? 'transparent' : 'on ' + t.bg}`);
  }
  await browser.close();
})().catch((e) => { console.error('ICON FAILURE:', e); process.exit(1); });
