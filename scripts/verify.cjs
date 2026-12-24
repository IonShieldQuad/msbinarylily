/* Verification harness for the site: loads every page in a real browser,
   collects console/page errors and failed requests, asserts the manifest-driven
   rendering, flips the RU/EN toggle, and writes desktop + mobile screenshots.

   Run:  node scripts/verify.cjs [baseUrl]        (playwright-core from the repo or
   ~/node_modules; NODE_PATH=<dir> also works)
   Default baseUrl is the file:// path of this repo (that is the "double-click
   index.html" case, which must work without a web server). */

const path = require('path');
const fs = require('fs');
const os = require('os');
let chromium;
try {
  ({ chromium } = require('playwright-core'));
} catch (e) {
  ({ chromium } = require(path.join(os.homedir(), 'node_modules', 'playwright-core')));
}

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.SHOT_DIR || path.join(ROOT, 'shots');
const CHROME = process.env.PW_CHROMIUM ||
  path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe');

const base = (process.argv[2] || 'file:///' + ROOT.replace(/\\/g, '/')).replace(/\/$/, '');
const url = (p) => (base.startsWith('file:') ? `${base}/${p}` : `${base}/${p}`);

/* Every page is loaded with an explicit browser locale: with no stored choice the
   site follows it, so a ru-* locale must land on RU (the source language) and any
   other locale on EN. The last entry starts in English on purpose. */
const pages = [
  ['index', 'index.html', 'ru-RU', 'ru'],
  ['projects', 'projects.html', 'ru-RU', 'ru'],
  ['services', 'services.html', 'ru-RU', 'ru'],
  ['about', 'about.html', 'ru-RU', 'ru'],
  ['laboratory', 'laboratory.html', 'ru-RU', 'ru'],
  ['lab-current-field', 'lab-current-field.html', 'ru-RU', 'ru'],
  ['lab-tn2-flash', 'lab-tn2-flash.html', 'ru-RU', 'ru'],
  ['lab-unreal', 'lab-unreal.html', 'ru-RU', 'ru'],
  ['lab-horizon-chamber', 'lab-horizon-chamber.html', 'ru-RU', 'ru'],
  ['lab-pid', 'lab-pid.html', 'ru-RU', 'ru'],
  ['lab-workflow', 'lab-workflow.html', 'ru-RU', 'ru'],
  ['contact', 'contact.html', 'ru-RU', 'ru'],
  ['case-n8n', 'case.html?project=n8n-workflows', 'ru-RU', 'ru'],
  ['case-hr', 'case.html?project=hr-coordinator', 'ru-RU', 'ru'],
  ['case-tg', 'case.html?project=tg-aggregator', 'ru-RU', 'ru'],
  ['case-ai', 'case.html?project=ai-agents-automation', 'ru-RU', 'ru'],
  ['case-mod', 'case.html?project=lilys-innovations', 'ru-RU', 'ru'],
  ['case-android', 'case.html?project=android-apps', 'ru-RU', 'ru'],
  ['case-compiler', 'case.html?project=compiler-translator', 'ru-RU', 'ru'],
  ['case-nn', 'case.html?project=neural-net-from-scratch', 'ru-RU', 'ru'],
  ['case-cpu', 'case.html?project=cpu-from-nand', 'ru-RU', 'ru'],
  ['case-compression', 'case.html?project=compression-algorithms', 'ru-RU', 'ru'],
  ['case-sorting', 'case.html?project=sorting-visualizer', 'ru-RU', 'ru'],
  ['case-design-kits', 'case.html?project=design-kits', 'ru-RU', 'ru'],
  ['case-lilythium', 'case.html?project=lilythium', 'ru-RU', 'ru'],
  ['case-mediaarchive', 'case.html?project=mediaarchive', 'ru-RU', 'ru'],
  ['case-attention', 'case.html?project=attention-dashboard', 'ru-RU', 'ru'],
  ['case-missing', 'case.html?project=does-not-exist', 'ru-RU', 'ru'],
  // the technical appendices are the public artefact two cases cite as evidence,
  // so they get the same gate as any other page
  ['appendix-symphony', 'symphony-cpu.html', 'ru-RU', 'ru'],
  ['appendix-tg', 'tg-aggregator-architecture.html', 'ru-RU', 'ru'],
  ['appendix-n8n', 'n8n-workflows.html', 'ru-RU', 'ru'],
  ['index-static', 'index.html?static', 'ru-RU', 'ru'],
  ['index-en-browser', 'index.html', 'en-US', 'en'],
  // a link can name the language it should open in: ?lang= outranks both the stored
  // choice and the browser locale, and every in-site link has to keep carrying it
  ['index-lang-en', 'index.html?lang=en', 'ru-RU', 'en'],
  ['case-lang-ru', 'case.html?project=tg-aggregator&lang=ru', 'en-US', 'ru'],
];

const NAV = ['index.html', 'projects.html', 'services.html', 'laboratory.html', 'about.html', 'contact.html'];

/* The taxonomy the site groups by. The manifest is the contract, so the checks read
   it and compare the rendered shelves against it — never the page against itself. */
const CATEGORIES = ['automation', 'design', 'technical', 'mods'];
const manifestCases = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cases.json'), 'utf8')).cases;

/* The approved theme-lab-a8 palette and material contract. Tokens are asserted
   exact: an old value (#2fb8ff accent, #ff7059 hot, #0b0c10 ground) must fail. */
const CSS_SRC = fs.readFileSync(path.join(ROOT, 'css', 'main.css'), 'utf8');
const MARK_SRC = fs.readFileSync(path.join(ROOT, 'js', 'mark.js'), 'utf8');
const THEME = {
  bg: '#04060a', panel: '#080d16', ink: '#e3ecf8', dim: '#8b9ab0',
  line: '#1a2434', line2: '#243247', accent: '#2f9bff', bright: '#8fd0ff',
  hot: '#ff3d5e', hotInk: '#ff9ab0',
};
const BINARY_STOPS = ['#2f9bff', '#7c5cff', '#ff3d5e'];
const ONLY = process.env.VERIFY_ONLY ? process.env.VERIFY_ONLY.split(',') : null;

/* Parse a linear-gradient() into its angle and colour stops (hex only). Handles
   both `#2f9bff, #7c5cff 50%, #ff3d5e` and the verbose `#2f9bff 0%, … 100%`. */
const gradProfile = (s) => {
  const str = String(s || '').trim();
  if (!/^linear-gradient\(/i.test(str)) return null;
  const inner = str.slice(str.indexOf('(') + 1, str.lastIndexOf(')'));
  const angle = (inner.match(/^\s*(-?[\d.]+deg)/) || [])[1] || null;
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of inner) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const stops = [];
  for (const part of parts) {
    const hex = (part.match(/#[0-9a-f]{6}/i) || [])[0];
    if (!hex) continue;
    const m = part.match(/(\d+(?:\.\d+)?)%/);
    stops.push({ hex: hex.toLowerCase(), pos: m ? Number(m[1]) : null });
  }
  return { angle, stops };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const report = [];

  for (const [name, rel, locale, wantLang] of pages) {
    if (ONLY && !ONLY.includes(name)) continue;
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, locale });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText || ''}`));

    await page.goto(url(rel), { waitUntil: 'load' });
    await page.waitForTimeout(3200);
    // figures below the fold carry loading="lazy": a screenshot that is not
    // scrolled to has no naturalWidth yet, and "did not load" must mean the file
    // is broken, not that this harness never looked that far down the page
    await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll('.case-figure img')];
      imgs.forEach((i) => { i.loading = 'eager'; });
      await Promise.all(imgs.map((i) => (i.complete && i.naturalWidth > 0 ? null : new Promise((done) => {
        i.addEventListener('load', done, { once: true });
        i.addEventListener('error', done, { once: true });
        setTimeout(done, 5000);
      }))));
    });
    await page.waitForTimeout(250);

    const facts = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      navLinks: [...document.querySelectorAll('#site-nav a')]
        // the language parameter is per visit, not part of the nav contract
        .map((a) => (a.getAttribute('href') || '').replace(/[?&]lang=[^&#]*/, '')),
      // when the URL names a language, no in-site link may drop it — that is how a
      // shared link stays in its language one click deeper
      langLeak: (() => {
        const wanted = new URLSearchParams(location.search).get('lang');
        if (!wanted) return null;
        const lang = wanted.toLowerCase();
        const keep = new RegExp('[?&]lang=' + lang + '(&|#|$)');
        return [...document.querySelectorAll('a[href]')]
          .map((a) => a.getAttribute('href') || '')
          .filter((h) => h && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(h))
          .filter((h) => !keep.test(h))
          .slice(0, 6);
      })(),
      cards: document.querySelectorAll('.card').length,
      caseTitle: document.querySelector('#case-root h1')?.textContent?.trim() || null,
      sections: document.querySelectorAll('.case-section').length,
      ticker: document.querySelectorAll('#ticker-track span').length,
      ambient: !!document.querySelector('#ambient'),
      h1: document.querySelector('h1')?.textContent?.trim() || null,
      emptyState: document.querySelector('.empty-state')?.textContent?.trim() || null,
      notice: [...document.querySelectorAll('.notice')].filter((el) => !el.hidden).map((el) => el.textContent.trim().slice(0, 50)).join(' | ') || null,
      caseText: (document.querySelector('.case-section .prose, .case-section p')?.textContent || '').slice(0, 80),
      groups: (() => {
        const shelves = [...document.querySelectorAll('[data-shelf]')];
        if (!shelves.length) return null;
        return {
          cards: shelves.reduce((n, s) => n + s.querySelectorAll('.card').length, 0),
          shelves: shelves.map((s) => ({
            id: s.dataset.shelf, hidden: s.hidden, cards: s.querySelectorAll('.card').length,
          })),
        };
      })(),
      // the taxonomy as rendered: a card's label must name the shelf it sits on,
      // and carry both languages (a label that exists only in RU is a half-translation)
      cardCats: [...document.querySelectorAll('a.card[href*="case.html"]')].map((a) => {
        const chip = a.querySelector('.card-cat');
        return {
          id: decodeURIComponent(a.getAttribute('href') || '').replace(/.*project=/, ''),
          label: chip ? chip.textContent.trim() : '',
          cat: chip ? chip.getAttribute('data-category') : null,
          ru: chip ? chip.getAttribute('data-ru') : null,
          en: chip ? chip.getAttribute('data-en') : null,
        };
      }),
      // the case page's sidebar: its shelf chip, and the provenance block when the
      // case has one (the kicker is bilingual, so either language resolves it)
      caseTaxonomy: (() => {
        const root = document.getElementById('case-root');
        if (!root) return null;
        const chip = root.querySelector('.case-side [data-category]');
        const prov = [...root.querySelectorAll('.case-side .holo.clip')].find((b) =>
          /когда написано|when written/.test(b.querySelector('.kicker')?.textContent || ''));
        return {
          category: chip ? chip.getAttribute('data-category') : null,
          label: chip ? chip.textContent.trim() : '',
          ru: chip ? chip.getAttribute('data-ru') : null,
          en: chip ? chip.getAttribute('data-en') : null,
          provenance: prov ? (prov.textContent || '').trim().length : 0,
        };
      })(),
      formHidden: (() => {
        const b = document.getElementById('lead-form-block');
        return b ? b.hidden : null;
      })(),
      // WCAG 2.2 AA 2.5.8: the footer's link row is the site's last contact path,
      // and it used to be a 20px line box on a phone
      footerTap: (() => {
        const a = document.querySelector('.footer-links a');
        return a ? Math.round(a.getBoundingClientRect().height) : null;
      })(),
      // a case page must end with a way to act on it, not only prev/next case links
      caseCta: (() => {
        const root = document.getElementById('case-root');
        return root ? [...root.querySelectorAll('a')].filter((a) => /(^|\/)contact\.html/.test(a.getAttribute('href') || '')).length : null;
      })(),
      // the demonstrative link must be reachable from the case head, not only from
      // the sidebar — on a 390px phone the sidebar sits ~4,900px down the page
      caseVerify: (() => {
        const row = document.querySelector('.case-verify');
        if (!row) return { count: 0 };
        const links = [...row.querySelectorAll('a')];
        const first = links[0];
        const kicker = row.querySelector('.kicker');
        return {
          count: links.length,
          inHead: !!row.closest('.case-head'),
          // the verb is the bilingual part: a 60-character evidence label cannot be
          // translated in place without breaking the head, so the row names the
          // action in both languages and the link carries the label itself
          kickerRu: kicker ? kicker.getAttribute('data-ru') : null,
          kickerEn: kicker ? kicker.getAttribute('data-en') : null,
          firstHref: first ? first.getAttribute('href') : null,
          firstTarget: first ? first.getAttribute('target') : null,
          firstRel: first ? (first.getAttribute('rel') || '') : '',
          empty: links.filter((a) => !(a.textContent || '').trim()).length,
          outsideDocs: links.filter((a) => !/^https?:\/\//.test(a.getAttribute('href') || '')).length,
        };
      })(),
      // the line under the case title: role · period · stack. Role and period
      // are frontmatter pairs carried by the manifest; a case page without it
      // (or with either language missing) is back to a bare label.
      caseMeta: (() => {
        const el = document.querySelector('.case-head .case-meta');
        if (!el) return null;
        const h1 = el.closest('.case-head')?.querySelector('h1');
        const pairs = [...el.querySelectorAll('[data-ru][data-en]')].map((s) => ({
          ru: (s.getAttribute('data-ru') || '').trim(),
          en: (s.getAttribute('data-en') || '').trim(),
          text: (s.textContent || '').trim(),
        }));
        return {
          text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
          pairs,
          afterH1: !!(h1 && (h1.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)),
        };
      })(),
      vaultWording: /в заметках хранилища|\(vault note\)/.test(document.body.innerText),
      heroCoverage: (() => {
        const hero = document.querySelector('.hero');
        if (!hero) return null;
        return Math.round((hero.getBoundingClientRect().height / window.innerHeight) * 100);
      })(),
      btnLabels: [...document.querySelectorAll('a.btn')].filter((a) => {
        const sp = a.querySelector(':scope > span');
        if (!sp || !sp.textContent.trim()) return false;
        const r = sp.getBoundingClientRect();
        return r.height > 0 && r.width > 0 && getComputedStyle(sp).position === 'relative';
      }).length,
      btnTotal: document.querySelectorAll('a.btn').length,
      ringLayers: [...document.querySelectorAll('.ring')].every((el) => {
        const cs = getComputedStyle(el, '::before');
        return cs.backgroundImage !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
      }),
      primaryFill: (() => {
        // the primary CTA must keep its gradient plate on every surface
        const p = document.querySelector('.btn-primary');
        if (!p) return 'none';
        return getComputedStyle(p, '::after').backgroundImage.slice(0, 24);
      })(),
      ghostSurface: (() => {
        const b = document.querySelector('.btn:not(.btn-primary)');
        return b ? getComputedStyle(b, '::after').backgroundColor : null;
      })(),
      // the icon set and the header mark are the brand surface: an SVG-only favicon
      // leaves Safari with nothing, and the mark is blue/red (the engine's poles)
      // case visuals: an index card without a thumbnail, a figure without alt text,
      // an image that did not actually load, or a leftover [[SCREENSHOT: …]] marker
      visuals: {
        cards: document.querySelectorAll('.card').length,
        thumbs: document.querySelectorAll('.card-thumb img').length,
        thumbAlts: [...document.querySelectorAll('.card-thumb img')].filter((i) => (i.getAttribute('alt') || '').trim()).length,
        figures: [...document.querySelectorAll('.case-figure')].map((f) => {
          const img = f.querySelector('img');
          return {
            src: img?.getAttribute('src') || null,
            alt: (img?.getAttribute('alt') || '').trim(),
            loaded: !!img && img.complete && img.naturalWidth > 0,
            w: img?.naturalWidth || 0,
            caption: (f.querySelector('figcaption')?.textContent || '').trim(),
          };
        }),
        placeholders: (document.body.innerText.match(/\[\[\s*SCREENSHOT/gi) || []).length,
        // the evidence sidebar used to print "(vault note)" for a reference the
        // reader cannot open; the honesty line replaced it
        vaultNoteLeak: /vault note|в заметках хранилища/i.test(document.body.innerText),
        honestyLine: /по запросу|on request/i.test(document.body.innerText),
        ogImage: document.head.querySelector('meta[property="og:image"]')?.content || null,
        // links the case body itself offers (the footer's Telegram/GitHub are not
        // evidence for the case, so they must not satisfy the evidence gate)
        caseLinks: [...document.querySelectorAll('#case-root a[href^="http"]')].map((a) => a.getAttribute('href')),
        extLinks: [...document.querySelectorAll('a[href^="http"]')].map((a) => ({
          href: a.getAttribute('href'),
          target: a.getAttribute('target'),
          rel: a.getAttribute('rel') || '',
          text: (a.textContent || '').trim().slice(0, 40),
        })),
      },
      icons: [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')]
        .map((l) => l.getAttribute('href')),
      themeColor: document.head.querySelector('meta[name="theme-color"]')?.content || null,
      // the header mark is the infall canvas painter (js/mark.js), not an inline
      // SVG: the probe reads the canvas element and samples its painted pixels
      brandMark: (() => {
        const cv = document.querySelector('.brand canvas.brand-mark') || document.querySelector('.brand canvas');
        const svg = document.querySelector('.brand svg');
        if (!cv) return svg ? { tag: 'svg', hasDataMark: false, w: 0, h: 0, lit: 0, blue: 0, red: 0 } : null;
        const box = cv.getBoundingClientRect();
        let lit = 0, blue = 0, red = 0;
        try {
          const g = cv.getContext('2d');
          if (g && cv.width && cv.height) {
            const d = g.getImageData(0, 0, cv.width, cv.height).data;
            for (let i = 0; i < d.length; i += 4) {
              if (d[i + 3] < 40) continue;
              lit++;
              if (d[i + 2] > d[i] + 24) blue++;
              else if (d[i] > d[i + 2] + 24) red++;
            }
          }
        } catch (e) { /* a tainted canvas is a failure the lit count will show */ }
        return {
          tag: cv.tagName.toLowerCase(),
          hasDataMark: cv.hasAttribute('data-mark'),
          w: Math.round(box.width), h: Math.round(box.height),
          backing: [cv.width, cv.height],
          lit, blue, red,
        };
      })(),
      palette: (() => {
        const cs = getComputedStyle(document.documentElement);
        const v = (k) => (cs.getPropertyValue(k) || '').trim().toLowerCase();
        const paintEl = document.querySelector('.binary-text') || document.querySelector('.brand-name b') || document.querySelector('.holo-text');
        return {
          bg: v('--bg'), panel: v('--panel'), ink: v('--ink'), dim: v('--dim'),
          line: v('--line'), line2: v('--line2'),
          accent: v('--accent'), bright: v('--bright'),
          hot: v('--hot'), hotInk: v('--hot-ink'),
          holo: v('--hologlow'), binary: v('--binary'),
          binaryPaint: paintEl ? getComputedStyle(paintEl).backgroundImage : null,
          binaryPaintOn: paintEl ? (paintEl.className || paintEl.tagName.toLowerCase()) : null,
        };
      })(),
      theme: (() => {
        const q = (sel) => document.querySelector(sel);
        const css = (sel, pe) => { const el = q(sel); return el ? getComputedStyle(el, pe || null) : null; };
        const alpha = (v) => {
          const m = String(v || '').match(/rgba?\(([^)]+)\)/);
          if (!m) return 0;
          const p = m[1].split(',').map(Number);
          return p.length > 3 ? p[3] : 1;
        };
        const clear = (v) => alpha(v) === 0;
        const painted = (c) => !!c && (c.backgroundImage !== 'none' || alpha(c.backgroundColor) > 0);
        const img = (c) => (c && c.backgroundImage && c.backgroundImage !== 'none' ? c.backgroundImage : null);

        // the one ground plate: body keeps an opaque --bg colour and a covered
        // gradient (on body itself or its fixed ::before plate)
        const bodyCS = getComputedStyle(document.body);
        const bodyBefore = getComputedStyle(document.body, '::before');
        const ground = { color: bodyCS.backgroundColor, img: img(bodyCS) || img(bodyBefore) };

        const sections = ['.section-panel', '.section-carbon', '.case-head'].map((sel) => {
          const c = css(sel);
          return c ? { sel, clear: clear(c.backgroundColor) && !img(c) } : null;
        }).filter(Boolean);

        // button: chamfered rim + face inset 1px, no CSS border
        const btn = q('.btn');
        const btnCS = btn ? getComputedStyle(btn) : null;
        const btnB = btn ? getComputedStyle(btn, '::before') : null;
        const btnA = btn ? getComputedStyle(btn, '::after') : null;
        const inset1 = (c) => !!c && c.content !== 'none' &&
          [c.top, c.left, c.right, c.bottom].every((v) => Math.abs(parseFloat(v) - 1) < 0.5);
        const button = btnCS ? {
          border: [btnCS.borderTopWidth, btnCS.borderRightWidth, btnCS.borderBottomWidth, btnCS.borderLeftWidth],
          clip: btnCS.clipPath,
          layers: [painted(btnCS) ? 'self' : null, painted(btnB) ? '::before' : null, painted(btnA) ? '::after' : null].filter(Boolean),
          faceInset: inset1(btnB) || inset1(btnA),
          gradient: /gradient/.test([btnCS.backgroundImage, btnB.backgroundImage, btnA.backgroundImage].join(' ')),
        } : null;

        const hdr = css('.site-header');
        const header = hdr ? {
          position: hdr.position, top: hdr.top, z: parseInt(hdr.zIndex, 10) || 0,
          backdrop: hdr.backdropFilter || hdr.webkitBackdropFilter || 'none',
          bg: hdr.backgroundColor, alpha: alpha(hdr.backgroundColor),
        } : null;

        const navLink = q('#site-nav a:not([aria-current="page"])');
        const ul = navLink ? getComputedStyle(navLink, '::after') : null;
        const cur = q('#site-nav a[aria-current="page"]');
        const curCS = cur ? getComputedStyle(cur) : null;
        const curB = cur ? getComputedStyle(cur, '::before') : null;
        const nav = navLink ? {
          underline: img(ul),
          underlineRest: ul.opacity,
          hasCurrent: !!curCS,
          curClip: curCS ? curCS.clipPath : null,
          curFace: painted(curB) || painted(curCS),
        } : null;

        const lang = q('.lang');
        const toggle = q('.nav-toggle');
        const lBtns = lang ? [...lang.querySelectorAll('button')] : [];
        const lOn = lang ? lang.querySelector('button[aria-pressed="true"]') : null;
        const lOff = lang ? lang.querySelector('button[aria-pressed="false"]') : null;
        const langCS = lang ? getComputedStyle(lang) : null;
        const langInfo = lang ? {
          inNav: !!(lang.closest('.nav') || lang.closest('#site-nav')),
          beforeToggle: !!(toggle && (lang.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING)),
          cells: lBtns.length,
          pressedFill: lOn ? painted(getComputedStyle(lOn)) : false,
          distinct: !!(lOn && lOff && (getComputedStyle(lOn).backgroundImage !== getComputedStyle(lOff).backgroundImage
            || getComputedStyle(lOn).backgroundColor !== getComputedStyle(lOff).backgroundColor)),
          frame: !!langCS && (/polygon/.test(langCS.clipPath) || parseFloat(langCS.borderTopWidth) > 0 || parseFloat(langCS.borderTopLeftRadius) >= 4),
        } : null;

        const card = q('.card.ring') || q('.card');
        const cardCS = card ? getComputedStyle(card) : null;
        const cardB = card ? getComputedStyle(card, '::before') : null;
        const cardA = card ? getComputedStyle(card, '::after') : null;
        const thumb = card ? card.querySelector('.card-thumb') : null;
        const cards = card && card.classList.contains('ring') ? {
          rim: cardCS.backgroundColor, rimAlpha: alpha(cardCS.backgroundColor),
          rimImage: img(cardCS),                 // the hover tube: none at rest
          face: img(cardB), faceSpot: /radial-gradient/.test(img(cardB) || ''),
          faceInset: parseFloat(cardB.top),
          faceClip: cardB.clipPath,
          cardClip: cardCS.clipPath,
          tubePseudo: cardA ? {
            content: cardA.content, image: img(cardA),
            mask: cardA.maskImage || cardA.webkitMaskImage || 'none',
          } : null,
          thumbGloss: thumb ? img(getComputedStyle(thumb, '::after')) : null,
        } : null;

        const chip = css('.chip');
        const chipInfo = chip ? {
          radius: [chip.borderTopLeftRadius, chip.borderTopRightRadius, chip.borderBottomRightRadius, chip.borderBottomLeftRadius],
        } : null;

        const footer = css('.site-footer');
        const conduits = css('.conduits');
        const footerInfo = footer ? {
          position: footer.position, z: parseInt(footer.zIndex, 10) || 0,
          conduitZ: conduits ? (parseInt(conduits.zIndex, 10) || 0) : null,
        } : null;

        const specs = css('.specs');
        const caps = css('.caps');
        const stats = css('.hero-stats');
        const statB = css('.hero-stats b', '::after');
        const heroBits = (specs || caps || stats) ? {
          specs: specs ? specs.display : null,
          caps: caps ? caps.display : null,
          stats: stats ? stats.display : null,
          statDividers: (() => {
            const hs = q('.hero-stats');
            return hs ? [...hs.children].filter((d) => parseFloat(getComputedStyle(d).borderLeftWidth) > 0).length : null;
          })(),
          statUnderline: painted(statB),
        } : null;

        return { ground, sections, button, header, nav, lang: langInfo, cards, chip: chipInfo, footer: footerInfo, hero: heroBits };
      })(),
      ambience: null,
      cyrillic: (() => {
        const txt = document.querySelector('#case-root')?.textContent || '';
        const letters = [...txt].filter((ch) => /\p{L}/u.test(ch));
        const cyr = letters.filter((ch) => /[а-яёА-ЯЁ]/i.test(ch)).length;
        return letters.length ? Math.round((cyr / letters.length) * 100) : 0;
      })(),
      docTitle: document.title,
      h1Count: document.querySelectorAll('h1').length,
      // the hero visual + copy treatment: the mark must actually load, its pocket
      // must exist, the copy must carry its dark halo and the gradient wordmark
      // must not (a shadow behind transparent glyphs doubles the headline)
      hero: (() => {
        const g = (sel, prop) => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[prop] : null; };
        const logo = document.querySelector('.hero-logo');
        return {
          present: !!document.querySelector('.hero-visual'),
          halo: !!document.querySelector('.hero-visual-halo'),
          logoLoaded: logo ? logo.naturalWidth > 0 : null,
          copyShadow: g('.hero .lede', 'textShadow'),
          gradientShadow: g('.hero h1 .binary-text', 'textShadow'),
        };
      })(),
      // markdown markers must never reach a surface that renders plain text
      literalMd: (document.body.innerText.match(/\*\*[^*\n]{0,40}\*\*/g) || []).slice(0, 4),
      // internal process vocabulary has no place in client-facing copy ("Arctic Code
      // Vault Contributor" is a real GitHub badge, so that one phrase is allowed).
      // Code spans are exempt: a published instruction set says `[%adr]`, and that
      // mnemonic is machine text, not copy — the rule is about prose.
      vocabulary: (() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let prose = '';
        let n;
        while ((n = walker.nextNode())) {
          const el = n.parentElement;
          if (!el || !el.offsetParent || el.closest('script,style,code,pre,samp')) continue;
          prose += ' ' + n.textContent;
        }
        return (prose.match(/\bADR\b|(?<!Arctic Code )\bvault\b|премортем|pre-mortem|vanilla static site|SemVer|вычитка вручную|case-study-model|case-inventory|about-lily|модель кейс-стади|инвентарь кейсов/gi) || []).slice(0, 4);
      })(),
      // the Related block is authored in the vault; a bullet with no case link is a
      // note the visitor cannot open, so it must never ship
      relatedDead: (() => {
        const sec = document.querySelector('.case-section#related');
        if (!sec) return [];
        return [...sec.querySelectorAll('li')].filter((li) => !li.querySelector('a[href*="case.html"]'))
          .map((li) => li.innerText.trim().slice(0, 50)).slice(0, 4);
      })(),
      // a card teaser cut mid-word ("…персонализированного отв") reads as a bug
      cardTeasers: [...document.querySelectorAll('a.card[href*="case.html"] > p')]
        .map((p) => p.textContent.trim()).filter((s) => s && !/[.!?…»)]$/.test(s)).slice(0, 3),
      // the type floor (>=12px) is a standing UI constraint, so it is a test
      smallText: (() => {
        const out = [];
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const b = el.getBoundingClientRect();
          if (b.width < 2 || b.height < 2) continue;
          if (!el.textContent.trim()) continue;
          const fs = parseFloat(cs.fontSize);
          if (fs < 12) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}=${fs}px`);
        }
        return [...new Set(out)].slice(0, 6);
      })(),
      /* Every surface pair that broke contrast once: the label must BE one of the
         tokens that surface carries and must clear 4.5:1 on it. Token names are the
         theme-lab-a8 set (--bg --panel --ink --dim --line --line2 --accent --bright
         --hot --hot-ink). .card-flag may legitimately be --hot-ink on the card face
         or --hot inside .section-carbon; either is accepted against the card ground. */
      contrastPairs: (() => {
        const lum = (rgb) => {
          const s = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
          return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
        };
        const toRgb = (css) => {
          const probe = document.createElement('span');
          probe.style.cssText = `color:${css};position:absolute;top:-9999px;left:-9999px`;
          document.body.appendChild(probe);
          const c = getComputedStyle(probe).color;
          probe.remove();
          const m = c.match(/rgba?\(([^)]+)\)/);
          return m ? m[1].split(',').map(Number).slice(0, 3) : null;
        };
        const ratio = (a, b) => Math.round(((Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)) * 100) / 100;
        const pairs = [
          ['.case-head .lede', ['var(--dim)'], 'var(--bg)'],
          ['.case-head .chip', ['var(--dim)'], 'var(--bg)'],
          ['.case-head .kicker', ['var(--bright)'], 'var(--bg)'],
          ['.case-meta', ['var(--dim)'], 'var(--bg)'],
          ['.section-carbon .kicker', ['var(--bright)'], 'var(--bg)'],
          ['.holo.ring .footer-meta', ['var(--dim)'], 'var(--line2)'],
          ['.holo.ring .chip:not(.chip-neon)', ['var(--dim)'], 'var(--line2)'],
          ['.lab-controls button:not([aria-pressed="true"]):not([data-act])', ['var(--dim)'], 'var(--panel)'],
          ['.card-flag', ['var(--hot-ink)', 'var(--hot)'], 'var(--panel)'],
          ['.chip-neon[data-filter]', ['var(--bright)'], 'var(--panel)'],
          ['.holo.ring .chip-neon', ['var(--bright)'], 'var(--line2)'],
          ['.section-carbon .chip-neon', ['var(--bright)'], 'var(--bg)'],
          ['.lab-badge', ['var(--dim)'], 'var(--bg)'],
        ];
        const out = [];
        for (const [sel, fgExprs, bgExpr] of pairs) {
          const el = document.querySelector(sel);
          if (!el) continue;
          const fg = toRgb(getComputedStyle(el).color);
          if (!fg) continue;
          const accepts = fgExprs.map((e) => toRgb(e));
          out.push({
            sel,
            ratio: ratio(fg, toRgb(bgExpr)),
            tokenOk: accepts.some((a) => a && a.join() === fg.join()),
          });
        }
        return out;
      })(),
      // broad net: visible text on a solid surface below the AA floor (elements
      // painted over a gradient are skipped — the colour walk cannot know them)
      contrast: (() => {
        const lum = (rgb) => {
          const s = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
          return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
        };
        const parse = (s) => {
          const m = String(s).match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
          const p = m[1].split(',').map(Number);
          return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
        };
        const surface = (el) => {
          let n = el;
          while (n && n !== document.documentElement) {
            // an opaque background-color at this node wins, even when the same node
            // (or its pseudo) also carries a gradient: body paints --bg plus its
            // plate, .hero paints --bg under its scrim
            let gradient = false;
            for (const pe of ['::after', '::before', null]) {
              const cs = getComputedStyle(n, pe);
              if (pe && cs.content === 'none') continue;
              const c = parse(cs.backgroundColor);
              if (c && c.a > 0.85) return c.rgb;
              if (cs.backgroundImage && cs.backgroundImage !== 'none') gradient = true;
            }
            // only a node painted by a transparent/translucent gradient layer is
            // unscorable — a glass header or a Sunset card face cannot be told apart
            // from the plate behind it by colour alone
            if (gradient) return null;
            n = n.parentElement;
          }
          return [4, 6, 10];   // --bg #04060a, the one ground plate
        };
        const out = [];
        const seen = new Set();
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const b = el.getBoundingClientRect();
          if (b.width < 4 || b.height < 4) continue;
          if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
          const fg = parse(cs.color);
          if (!fg || fg.a < 0.5) continue;
          const bg = surface(el);
          if (!bg) continue;
          const l1 = lum(fg.rgb), l2 = lum(bg);
          const ratio = Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
          const px = parseFloat(cs.fontSize);
          const bold = parseInt(cs.fontWeight, 10) >= 700;
          const min = (px >= 24 || (px >= 18.66 && bold)) ? 3 : 4.5;
          const key = el.className + '|' + cs.color;
          if (ratio < min && !seen.has(key)) {
            seen.add(key);
            out.push({ sel: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : ''), text: el.textContent.trim().slice(0, 24), ratio, min });
          }
        }
        return out.slice(0, 6);
      })(),
    }));

    // theme interactions: the bar must hold when scrolled, a card must answer the
    // pointer with its tube + spotlight + lift, and a button must light on hover
    facts.themeHover = await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const h = document.documentElement;
      const prev = h.style.scrollBehavior;
      h.style.scrollBehavior = 'auto';
      const maxY = Math.max(0, h.scrollHeight - window.innerHeight);
      window.scrollTo(0, Math.min(1200, maxY));
      await wait(150);
      const hdr = document.querySelector('.site-header');
      const top = hdr ? Math.round(hdr.getBoundingClientRect().top) : null;
      const scrolled = Math.round(window.scrollY);
      window.scrollTo(0, 0);
      h.style.scrollBehavior = prev;
      await wait(80);
      return { stickyTop: top, scrolled, scrollable: maxY > 100 };
    });
    const cardEl = await page.$('.card.ring');
    if (cardEl) {
      await cardEl.evaluate((el) => {
        const h = document.documentElement, prev = h.style.scrollBehavior;
        h.style.scrollBehavior = 'auto';
        const r = el.getBoundingClientRect();
        window.scrollTo(0, Math.max(0, r.top + window.scrollY - 200));
        h.style.scrollBehavior = prev;
      });
      await page.waitForTimeout(350);
      const cb = await cardEl.boundingBox();
      if (cb) {
        await page.mouse.move(cb.x + cb.width * 0.42, cb.y + cb.height * 0.42);
        await page.waitForTimeout(550);
        facts.cardHover = await cardEl.evaluate((el) => {
          const cs = getComputedStyle(el), b = getComputedStyle(el, '::before');
          return {
            spot: (cs.getPropertyValue('--spot') || '').trim(),
            mx: (el.style.getPropertyValue('--mx') || '').trim(),
            my: (el.style.getPropertyValue('--my') || '').trim(),
            tube: cs.backgroundImage,
            faceInset: parseFloat(b.top),
            faceClip: b.clipPath,
            cardClip: cs.clipPath,
            face: b.backgroundImage,
            transform: cs.transform,
            filter: cs.filter,
          };
        });
        await page.mouse.move(2, 2);
        await page.waitForTimeout(500);
        facts.cardAfter = await cardEl.evaluate((el) => {
          const cs = getComputedStyle(el);
          return { spot: (cs.getPropertyValue('--spot') || '').trim(), tube: cs.backgroundImage };
        });
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);
    }
    const btnEl = await page.$('.btn');
    if (btnEl) {
      await btnEl.evaluate((el) => {
        const h = document.documentElement, prev = h.style.scrollBehavior;
        h.style.scrollBehavior = 'auto';
        const r = el.getBoundingClientRect();
        window.scrollTo(0, Math.max(0, r.top + window.scrollY - 200));
        h.style.scrollBehavior = prev;
      });
      await page.waitForTimeout(350);
      const snap = (el) => {
        const cs = getComputedStyle(el), b = getComputedStyle(el, '::before'), a = getComputedStyle(el, '::after');
        return { bg: cs.backgroundImage, color: cs.color, filter: cs.filter, face: b.backgroundImage, rim2: a.backgroundImage };
      };
      const rest = await btnEl.evaluate(snap);
      const bb = await btnEl.boundingBox();
      if (bb) {
        await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
        await page.waitForTimeout(500);
        const hot = await btnEl.evaluate(snap);
        await page.mouse.move(2, 2);
        facts.btnHover = {
          changed: rest.bg !== hot.bg || rest.face !== hot.face || rest.rim2 !== hot.rim2 || rest.filter !== hot.filter || rest.color !== hot.color,
          filter: hot.filter,
          bg: hot.bg,
        };
      }
      await page.evaluate(() => window.scrollTo(0, 0));
    }

    // prove the ambience reacts to the pointer instead of merely existing
    facts.ambience = await page.evaluate(async () => {
      const cv = document.getElementById('ambient');
      if (!cv) return null;
      const hash = () => {
        const g = cv.getContext('2d');
        if (!g) return 0;
        const d = g.getImageData(0, 0, cv.width, cv.height).data;
        let h = 0;
        for (let i = 0; i < d.length; i += 997) h = (h * 31 + d[i]) % 1e9;
        return h;
      };
      const before = hash();
      const r = cv.getBoundingClientRect();
      (cv.closest('.hero') || cv.parentElement).dispatchEvent(new PointerEvent('pointermove', {
        clientX: r.left + r.width * 0.25, clientY: r.top + r.height * 0.35, bubbles: true,
      }));
      await new Promise((res) => setTimeout(res, 600));
      const after = hash();
      return { reactsToPointer: after !== before, lit: before > 0 };
    });

    // the site follows the browser when nothing is stored, so an English browser
    // must never show a frame of the Russian source on load
    if (wantLang === 'en') {
      facts.bodyCyrillic = await page.evaluate(() => {
      const allow = [/^Тамбов/];
      const out = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const t = n.textContent.trim();
        if (!t || !/[а-яёА-ЯЁ]/.test(t)) continue;
        const el = n.parentElement;
        if (!el || !el.offsetParent || el.closest('script,style')) continue;
        if (allow.some((re) => re.test(t))) continue;
        out.push(t.slice(0, 40));
      }
      return [...new Set(out)].slice(0, 6);
      });
    }

    // language switch: the toggle must reach the other language, and once EN is on
    // nothing may stay in the source language
    let langFlip = null;
    const target = wantLang === 'ru' ? 'en' : 'ru';
    const toggle = await page.$(`[data-lang-btn="${target}"]`);
    if (toggle) {
      const before = await page.evaluate(() => ({
        title: document.title,
        first: document.querySelector('[data-ru]')?.textContent?.trim(),
      }));
      await toggle.click();
      await page.waitForTimeout(350);
      const after = await page.evaluate((lang) => ({
        lang: document.documentElement.lang,
        title: document.title,
        first: document.querySelector('[data-ru]')?.textContent?.trim(),
        pressed: document.querySelector(`[data-lang-btn="${lang}"]`)?.getAttribute('aria-pressed'),
        stored: localStorage.getItem('mbl-lang'),
        // pages that declare a bilingual pair must land on exactly that string;
        // a case page's tab title comes from the case data instead
        wantTitle: document.documentElement.dataset[lang === 'en' ? 'titleEn' : 'titleRu'] || null,
      }), target);
      langFlip = {
        target, before: before.first, after: after.first, lang: after.lang,
        title: after.title, wantTitle: after.wantTitle, titleChanged: before.title !== after.title,
        pressed: after.pressed, stored: after.stored, changed: before.first !== after.first,
      };
      if (target === 'en') {
        // nothing may stay in the source language once EN is on (a place name or the
        // language labels themselves are not translation leftovers)
        langFlip.leftoverCyrillic = await page.evaluate(() => {
      const allow = [/^Тамбов/];
      const out = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const t = n.textContent.trim();
        if (!t || !/[а-яёА-ЯЁ]/.test(t)) continue;
        const el = n.parentElement;
        if (!el || !el.offsetParent || el.closest('script,style')) continue;
        if (allow.some((re) => re.test(t))) continue;
        out.push(t.slice(0, 40));
      }
      return [...new Set(out)].slice(0, 6);
        });
      }
      if (name === 'index-en-browser') {
        // an explicit click is remembered, and it outranks the browser locale
        await page.reload({ waitUntil: 'load' });
        await page.waitForTimeout(1500);
        langFlip.sticky = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          title: document.title,
          stored: localStorage.getItem('mbl-lang'),
        }));
      }
      await page.click(`[data-lang-btn="${wantLang}"]`);
      await page.waitForTimeout(250);
    }

    const shot = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: shot, fullPage: false });

    // the acceptance for the case's proof names 1440 as well as a phone: a head
    // that grows (long evidence label, two of them) could push the link out of the
    // first desktop screen while the phone still looked fine
    facts.caseVerifyDesktop = await page.evaluate(() => {
      const a = document.querySelector('.case-verify a');
      if (!a) return null;
      const r = a.getBoundingClientRect();
      return { top: Math.round(r.top), vh: window.innerHeight, width: window.innerWidth, height: Math.round(r.height) };
    });

    if (['index', 'case-tg', 'projects', 'services', 'contact'].includes(name)) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, `${name}-mobile.png`), fullPage: false });
    }

    // 390 is the phone the card measures on; 360 is the width the layout promises
    // to hold. The proof has to be in the first screen of both.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(350);
    facts.caseVerifyPhone = await page.evaluate(() => {
      const a = document.querySelector('.case-verify a');
      if (!a) return null;
      const r = a.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight, height: Math.round(r.height) };
    });

    // 360px is the width the layout promises to hold: nothing may push it sideways
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(350);
    // and the case's own proof has to be inside the first phone screen, or it may
    // as well not exist: this is where the sidebar-only placement failed
    facts.caseVerifyMobile = await page.evaluate(() => {
      const a = document.querySelector('.case-verify a');
      if (!a) return null;
      const r = a.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight, height: Math.round(r.height) };
    });
    facts.overflow360 = await page.evaluate(() => {
      const de = document.documentElement;
      const off = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('.ticker') || el.classList.contains('skip-link')) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const b = el.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) continue;
        if (b.right > de.clientWidth + 1) off.push(el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : ''));
      }
      return {
        clientWidth: de.clientWidth, scrollWidth: de.scrollWidth,
        overflow: de.scrollWidth > de.clientWidth + 1,
        offenders: [...new Set(off)].slice(0, 5),
      };
    });

    report.push({ name, rel, locale, wantLang, errors, facts, langFlip, shot });
    await context.close();
  }

  // nav consistency across pages
  const navSets = report.filter((r) => r.facts.navLinks.length)
    .map((r) => JSON.stringify(r.facts.navLinks));
  const navConsistent = navSets.every((s) => s === navSets[0]) && JSON.parse(navSets[0] || '[]').join() === NAV.join();

  /* ------------------------------------------------------------------ asserts --
     Every defect found in QA keeps a check here, so it cannot come back silently. */
  const failures = [];
  const j = (v) => JSON.stringify(v);
  for (const r of report) {
    const f = r.facts;
    if (r.errors.length) failures.push(`${r.name}: ${r.errors.length} error(s) — ${r.errors[0]}`);
    if (f.lang !== r.wantLang) failures.push(`${r.name}: locale ${r.locale} loaded lang=${f.lang}, expected ${r.wantLang}`);
    if (f.langLeak && f.langLeak.length) {
      failures.push(`${r.name}: in-site link(s) dropped ?lang=${f.lang} — ${j(f.langLeak)}`);
    }
    if (f.bodyCyrillic && f.bodyCyrillic.length) failures.push(`${r.name}: Cyrillic visible in a page loaded as English — ${j(f.bodyCyrillic)}`);
    if (f.h1Count !== 1) failures.push(`${r.name}: ${f.h1Count} <h1> (exactly one expected)`);
    if (f.literalMd.length) failures.push(`${r.name}: markdown markers in plain text — ${j(f.literalMd)}`);
    if (f.vocabulary.length) failures.push(`${r.name}: internal vocabulary in visible copy — ${j(f.vocabulary)}`);
    if (f.relatedDead.length) failures.push(`${r.name}: related bullet(s) with nothing to open — ${j(f.relatedDead)}`);
    if (f.cardTeasers.length) failures.push(`${r.name}: card teaser cut mid-word — ${j(f.cardTeasers)}`);
    // the shorthands a returning visitor takes for granted: the footer link row and
    // the case page's own way out to contact are both measured, not assumed
    if (f.footerTap !== null && f.footerTap !== undefined && f.footerTap < 24) {
      failures.push(`${r.name}: footer link hit area is ${f.footerTap}px tall (24 minimum, WCAG 2.2 AA 2.5.8)`);
    }
    if (f.caseCta !== null && f.caseCta === 0 && f.caseTitle && !/not found|не найден/i.test(f.caseTitle)) {
      failures.push(`${r.name}: case page has no link to contact.html`);
    }
    // a real case page carries its own proof in the head; a page that has no
    // evidence at all (the missing-case state) is exempt
    if (f.caseTitle && !/not found|не найден/i.test(f.caseTitle) && f.caseTitle && r.name.startsWith('case-')) {
      const v = f.caseVerify || { count: 0 };
      if (!v.count) {
        failures.push(`${r.name}: no verify row in the case head — the evidence link is only in the sidebar`);
      } else {
        if (!v.inHead) failures.push(`${r.name}: verify row is outside .case-head`);
        if (v.empty) failures.push(`${r.name}: ${v.empty} verify link(s) with no text`);
        if (v.outsideDocs) failures.push(`${r.name}: ${v.outsideDocs} verify link(s) that are not absolute http(s) URLs — they must open off-site`);
        if (v.firstTarget !== '_blank') failures.push(`${r.name}: verify link target=${j(v.firstTarget)} (external links open in a new tab)`);
        if (!/noopener/.test(v.firstRel) || !/noreferrer/.test(v.firstRel)) failures.push(`${r.name}: verify link rel=${j(v.firstRel)} (needs noopener noreferrer)`);
        // bilingual: the row's verb must carry both languages...
        if (!v.kickerRu || !v.kickerEn) failures.push(`${r.name}: verify row verb is not bilingual (ru=${j(v.kickerRu)} en=${j(v.kickerEn)})`);
        // ...and the link must be inside the first screen of a phone and of a desktop
        for (const [label, pos] of [['phone 390', f.caseVerifyPhone], ['desktop 1440', f.caseVerifyDesktop]]) {
          if (!pos) failures.push(`${r.name}: verify row missing at ${label}`);
          else if (pos.top >= pos.vh) failures.push(`${r.name}: first verify link at y=${pos.top} of a ${pos.vh}px ${label} screen — not reachable without scrolling`);
        }
        const m = f.caseVerifyMobile;
        if (!m) failures.push(`${r.name}: verify row missing at 360px`);
        else {
          if (m.top >= m.vh) failures.push(`${r.name}: first verify link at y=${m.top} of a ${m.vh}px phone screen — not reachable without scrolling`);
          if (m.height < 24) failures.push(`${r.name}: verify link hit area ${m.height}px (24 minimum)`);
        }
      }
    }
    if (f.vaultWording) failures.push(`${r.name}: "(в заметках хранилища)"/"(vault note)" — internal storage wording on a client-facing page`);
    // the meta line under the case title: role and period must be on the page in
    // the language being shown, under the title, and the manifest must carry both
    if (r.name.startsWith('case-') && r.name !== 'case-missing' && f.caseTitle && !/not found|не найден/i.test(f.caseTitle)) {
      const m = f.caseMeta;
      if (!m) failures.push(`${r.name}: no .case-meta line under the case title`);
      else {
        if (!m.text) failures.push(`${r.name}: .case-meta is empty`);
        if (!m.afterH1) failures.push(`${r.name}: .case-meta is not under the <h1>`);
        if (m.pairs.length < 2) failures.push(`${r.name}: .case-meta carries ${m.pairs.length} bilingual field(s) (role and period expected)`);
        for (const p of m.pairs) {
          if (!p.ru || !p.en) {
            failures.push(`${r.name}: .case-meta field missing a language — ru=${j(p.ru)} en=${j(p.en)}`);
          } else if (p.text !== (r.wantLang === 'ru' ? p.ru : p.en)) {
            failures.push(`${r.name}: .case-meta shows ${j(p.text)} on a lang=${r.wantLang} page (expected ${j(r.wantLang === 'ru' ? p.ru : p.en)})`);
          }
        }
      }
    }
    if (f.hero && f.hero.present) {
      if (!f.hero.halo) failures.push(`${r.name}: hero mark has no dark pocket (.hero-visual-halo)`);
      if (f.hero.logoLoaded !== true) failures.push(`${r.name}: hero mark did not load (naturalWidth ${f.hero.logoLoaded})`);
      if (!f.hero.copyShadow || f.hero.copyShadow === 'none') failures.push(`${r.name}: hero copy lost its dark halo`);
      if (f.hero.gradientShadow !== 'none') failures.push(`${r.name}: the gradient wordmark carries a text-shadow (doubles the headline)`);
    }
    if (f.smallText.length) failures.push(`${r.name}: type below 12px — ${j(f.smallText)}`);
    if (f.overflow360.overflow) failures.push(`${r.name}: sideways at 360px (${f.overflow360.scrollWidth} > ${f.overflow360.clientWidth}) — ${j(f.overflow360.offenders)}`);
    if (f.contrast.length) failures.push(`${r.name}: contrast below the floor — ${j(f.contrast.slice(0, 3))}`);
    for (const p of f.contrastPairs) {
      if (!p.tokenOk) failures.push(`${r.name}: ${p.sel} does not use the token of its surface`);
      if (p.ratio < 4.5) failures.push(`${r.name}: ${p.sel} contrast ${p.ratio} < 4.5`);
    }
    if (f.ambient) {
      if (r.rel.includes('?static')) {
        if (f.ambience !== null) failures.push(`${r.name}: ?static must remove the canvas`);
      } else if (!f.ambience || !f.ambience.reactsToPointer || !f.ambience.lit) {
        failures.push(`${r.name}: ambience probe ${j(f.ambience)}`);
      }
    }
    if (r.langFlip) {
      if (!r.langFlip.changed) failures.push(`${r.name}: ${r.langFlip.target} toggle changed nothing`);
      if (r.langFlip.wantTitle && r.langFlip.title !== r.langFlip.wantTitle) {
        failures.push(`${r.name}: tab title ${j(r.langFlip.title)} is not the ${r.langFlip.target} pair ${j(r.langFlip.wantTitle)}`);
      }
      if (r.langFlip.pressed !== 'true') failures.push(`${r.name}: ${r.langFlip.target} button aria-pressed=${r.langFlip.pressed}`);
      if (r.langFlip.leftoverCyrillic && r.langFlip.leftoverCyrillic.length) failures.push(`${r.name}: Cyrillic left in EN mode — ${j(r.langFlip.leftoverCyrillic)}`);
      if (r.langFlip.stored !== r.langFlip.target) failures.push(`${r.name}: clicking ${r.langFlip.target} stored ${r.langFlip.stored}`);
      if (r.langFlip.sticky && r.langFlip.sticky.lang !== 'ru') failures.push(`${r.name}: the stored choice was ignored across a reload (lang=${r.langFlip.sticky.lang}, stored=${r.langFlip.sticky.stored})`);
    }
    if (r.name.startsWith('case-') && r.name !== 'case-missing' && f.h1 && !f.docTitle.includes(f.h1)) {
      failures.push(`${r.name}: document.title ${j(f.docTitle)} does not carry the case title`);
    }
  }
  if (!navConsistent) failures.push('nav is not identical on every page');

  /* ---- the shelves: category is data, the page is its projection ---- */
  for (const c of manifestCases) {
    if (!CATEGORIES.includes(c.category)) {
      failures.push(`case ${c.id}: category ${j(c.category)} is not one of ${CATEGORIES.join(' / ')}`);
    }
    if (c.provenance && (!c.provenance.ru || !c.provenance.en)) {
      failures.push(`case ${c.id}: provenance is missing a language — ${j(c.provenance)}`);
    }
    if (!c.roleShort || !c.roleShort.ru || !c.roleShort.en) {
      failures.push(`case ${c.id}: roleShort (the meta line under the title) is missing a language — ${j(c.roleShort)}`);
    }
    if (!c.period || !c.period.ru || !c.period.en) {
      failures.push(`case ${c.id}: period (the meta line under the title) is missing a language — ${j(c.period)}`);
    }
  }
  for (const r of report) {
    const f = r.facts;
    if (r.rel.startsWith('case.html?project=') && f.caseTitle && !/not found|не найден/i.test(f.caseTitle)) {
      const id = new URLSearchParams(r.rel.split('?')[1]).get('project');
      const c = manifestCases.find((x) => x.id === id);
      if (c) {
        const t = f.caseTaxonomy;
        if (!t || t.category !== c.category) {
          failures.push(`${r.name}: sidebar shelf chip ${j(t && t.category)} is not the manifest category ${j(c.category)}`);
        } else {
          if (!t.ru || !t.en) failures.push(`${r.name}: the sidebar shelf chip is not bilingual`);
          if (!t.label) failures.push(`${r.name}: the sidebar shelf chip has no text`);
          if (c.provenance && !(t.provenance > 40)) failures.push(`${r.name}: the case has provenance but the sidebar does not render it`);
        }
      }
    }
    if (r.name === 'index' || r.name === 'projects') {
      // every case card teaches the taxonomy: a card without a bilingual shelf
      // label would leave the front page flat, which is the change this pass made
      const unlabelled = f.cardCats.filter((x) => !x.cat || !x.label || !x.ru || !x.en);
      if (unlabelled.length) {
        failures.push(`${r.name}: ${unlabelled.length} case card(s) without a bilingual shelf label — ${j(unlabelled.slice(0, 3).map((x) => x.id))}`);
      }
    }
    if (r.name === 'projects') {
      if (!f.groups) failures.push('projects: no category shelf rendered');
      else {
        if (f.groups.cards !== manifestCases.length) {
          failures.push(`projects: ${f.groups.cards} card(s) on the shelves, ${manifestCases.length} case(s) in the manifest`);
        }
        const mislaid = f.cardCats.filter((x) => {
          const c = manifestCases.find((k) => k.id === x.id);
          return c && x.cat && c.category !== x.cat;
        });
        if (mislaid.length) failures.push(`projects: card(s) on a shelf their case does not belong to — ${j(mislaid.map((x) => x.id))}`);
        const emptyShown = f.groups.shelves.filter((s) => !s.hidden && s.cards === 0);
        if (emptyShown.length) failures.push(`projects: empty shelf rendered — ${j(emptyShown.map((s) => s.id))}`);
        const fullHidden = f.groups.shelves.filter((s) => s.hidden && s.cards > 0);
        if (fullHidden.length) failures.push(`projects: shelf hidden with cases on it — ${j(fullHidden.map((s) => s.id))}`);
      }
    }
  }

  /* The footer row is navigation too, and nothing was checking it: index.html and
     case.html used to end that row with "проекты" while the other pages ended with
     "контакты", so which pages offered a contact link in the footer was accidental. */
  const footerPages = ['index.html', 'projects.html', 'services.html', 'about.html',
    'laboratory.html', 'contact.html', 'case.html', 'lab-current-field.html',
    'lab-tn2-flash.html', 'lab-unreal.html', 'lab-horizon-chamber.html', 'lab-pid.html', 'lab-workflow.html'];
  for (const rel of footerPages) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const block = (html.match(/<div class="footer-links"[^>]*>([\s\S]*?)<\/div>/) || [])[1];
    if (!block) continue;
    const hrefs = [...block.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    const tail = hrefs[hrefs.length - 1];
    if (tail !== 'contact.html') failures.push(`${rel}: footer link row ends with ${j(tail)} — every page must end it with contact.html`);
  }

  /* The site sells one hourly rate, not three package floors (2026-12-21). The figure
     is repeated on purpose — services.html and the services teaser on index.html — so
     the acceptance rule is "the pages agree, and the number lives only in a price
     span". Read every span.price-num[data-price] with its data-ru/data-en pair out of
     both files, and refuse any ₽ that escaped such a span: a price in prose is exactly
     how the old notice drifted to a figure no card carried. RU is the source
     ("1 000 ₽/час"); the EN pair is a round USD approximation, not a conversion, so
     the two languages differ by design and both are asserted here. */
  const priceMap = (rel) => {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const amounts = {};
    const SPAN = /<span class="price-num" data-price="([^"]+)"([^>]*)>([^<]+)<\/span>/g;
    for (const m of html.matchAll(SPAN)) {
      const key = m[1], text = m[3].trim();
      const ru = (m[2].match(/data-ru="([^"]*)"/) || [null, text])[1];
      const en = (m[2].match(/data-en="([^"]*)"/) || [null, null])[1];
      const list = (amounts[key] = amounts[key] || []);
      if (!list.some((e) => e.ru === ru && e.en === en)) list.push({ ru, en, text });
    }
    const stripped = html.replace(/<span class="price-num" data-price="[^"]+"[^>]*>[^<]+<\/span>/g, '');
    return {
      amounts,
      figures: (html.match(/class="price-num"/g) || []).length,
      froms: (html.match(/class="price-from"/g) || []).length,
      leftovers: (stripped.match(/₽/g) || []).length,
    };
  };
  const priceSurfaces = { 'services.html': priceMap('services.html'), 'index.html': priceMap('index.html') };
  const offeredKeys = Object.keys(priceSurfaces['services.html'].amounts);
  if (offeredKeys.length !== 1) failures.push(`services.html quotes ${offeredKeys.length} price(s) — the site sells one hourly rate`);
  for (const [rel, p] of Object.entries(priceSurfaces)) {
    if (p.leftovers) failures.push(`${rel}: ${p.leftovers} ₽ figure(s) outside a data-price span`);
    if (p.froms !== p.figures) failures.push(`${rel}: ${p.figures} price(s) but ${p.froms} "от"/"from" labels`);
    for (const [key, list] of Object.entries(p.amounts)) {
      if (list.length > 1) failures.push(`${rel}: the "${key}" price is quoted as ${j(list.map((e) => e.ru))} on the same page`);
      const { ru, en } = list[0];
      if (!/^\d{1,3}( \d{3})* ₽\/час$/.test(ru)) failures.push(`${rel}: price "${key}" is not an hourly "N ₽/час" figure — ${j(ru)}`);
      if (!en) failures.push(`${rel}: price "${key}" has no data-en USD pair`);
      else if (!/^\$\d+(\/\w+)?$/.test(en)) failures.push(`${rel}: price "${key}" EN is not a plain USD figure — ${j(en)}`);
    }
  }
  for (const key of offeredKeys) {
    const a = priceSurfaces['services.html'].amounts[key][0];
    const b = (priceSurfaces['index.html'].amounts[key] || [])[0];
    if (!b) failures.push(`index.html does not quote the "${key}" price`);
    else if (b.ru !== a.ru || b.en !== a.en) failures.push(`price "${key}" disagrees: services.html ${j([a.ru, a.en])} vs index.html ${j([b.ru, b.en])}`);
  }
  for (const key of Object.keys(priceSurfaces['index.html'].amounts)) {
    if (!offeredKeys.includes(key)) failures.push(`index.html quotes a "${key}" price services.html does not offer`);
  }

  // the icon files must exist on disk, since a 404 favicon is silent in a browser
  for (const f of ['assets/favicon.svg', 'assets/favicon-16.png', 'assets/favicon-32.png',
                   'assets/apple-touch-icon.png']) {
    if (!fs.existsSync(path.join(ROOT, f))) failures.push(`missing icon file ${f}`);
  }
  const EXPECTED_ICONS = ['assets/favicon.svg', 'assets/favicon-32.png', 'assets/favicon-16.png', 'assets/apple-touch-icon.png'];

  /* ---- the painter's palette lives in js/mark.js, not in the DOM ---- */
  for (const c of ['#2f9bff', '#ff3d5e', '#8fd0ff', '#ff9ab0']) {
    if (!MARK_SRC.toLowerCase().includes(c)) failures.push(`js/mark.js: header mark painter lacks the approved colour ${c}`);
  }
  for (const c of ['#2fb8ff', '#ff7059', '#00e5ff']) {
    if (MARK_SRC.toLowerCase().includes(c)) failures.push(`js/mark.js: header mark painter still carries the old palette literal ${c}`);
  }
  if (!/@property\s+--spot\b/.test(CSS_SRC)) {
    failures.push('css/main.css: @property --spot is not registered — the card spotlight would snap instead of fading');
  }

  for (const r of report) {
    const f = r.facts;
    if (EXPECTED_ICONS.some((x) => !f.icons.includes(x))) failures.push(`${r.name}: icon links ${j(f.icons)}`);
    if (f.themeColor !== THEME.bg) failures.push(`${r.name}: theme-color ${j(f.themeColor)} (expected ${THEME.bg})`);

    /* ---- palette: exact theme-lab-a8 tokens, gradients, wordmark paint ---- */
    const pal = f.palette;
    for (const [k, want] of Object.entries(THEME)) {
      if (pal[k] !== want) {
        failures.push(`${r.name}: token --${k === 'hotInk' ? 'hot-ink' : k} is ${j(pal[k])}, expected ${want}`);
      }
    }
    for (const [k, v] of [['--hologlow', pal.holo], ['--binary', pal.binary]]) {
      const g = gradProfile(v);
      if (!g) { failures.push(`${r.name}: ${k} is not a linear-gradient — ${j(v)}`); continue; }
      if (g.angle !== '90deg') failures.push(`${r.name}: ${k} angle is ${j(g.angle)}, expected 90deg`);
      const got = g.stops.map((s) => s.hex);
      if (got.length !== BINARY_STOPS.length || BINARY_STOPS.some((c, i) => got[i] !== c)) {
        failures.push(`${r.name}: ${k} stops are ${j(got)}, expected ${BINARY_STOPS.join(' → ')}`);
      } else {
        const mid = g.stops[1];
        if (mid.pos !== null && mid.pos !== 50) failures.push(`${r.name}: ${k} violet bridge sits at ${mid.pos}%, expected 50%`);
        if (g.stops[0].pos) failures.push(`${r.name}: ${k} first stop starts at ${g.stops[0].pos}%`);
        if (g.stops[2].pos !== null && g.stops[2].pos !== 100) failures.push(`${r.name}: ${k} last stop ends at ${g.stops[2].pos}%`);
      }
    }
    const paint = pal.binaryPaint || '';
    const pIdx = ['rgb(47, 155, 255)', 'rgb(124, 92, 255)', 'rgb(255, 61, 94)'].map((c) => paint.indexOf(c));
    if (!paint || pIdx.some((i) => i < 0) || !(pIdx[0] < pIdx[1] && pIdx[1] < pIdx[2])) {
      failures.push(`${r.name}: ${j(pal.binaryPaintOn || '.binary-text')} does not paint the blue→violet→red gradient — ${j(paint)}`);
    }
    if (/00e5ff|2fb8ff|ff7059/i.test([pal.ink, pal.dim, pal.hotInk, pal.accent, pal.bright, pal.hot, pal.holo, pal.binary].join(' '))) {
      failures.push(`${r.name}: a palette token still holds an old cyan/hot literal`);
    }

    /* ---- header mark: canvas.brand-mark painted by js/mark.js ---- */
    if (!f.brandMark) failures.push(`${r.name}: no header mark (expected canvas.brand-mark[data-mark] in .brand)`);
    else {
      const bm = f.brandMark;
      if (bm.tag !== 'canvas' || !bm.hasDataMark) failures.push(`${r.name}: header mark is <${bm.tag}> data-mark=${bm.hasDataMark} (expected the canvas painter)`);
      if (bm.w !== 30 || bm.h !== 30) failures.push(`${r.name}: header mark is ${bm.w}×${bm.h} (expected 30×30)`);
      if (!(bm.lit > 20)) failures.push(`${r.name}: header mark canvas is blank (${bm.lit} painted pixel(s))`);
      if (!(bm.blue > 0) || !(bm.red > 0)) failures.push(`${r.name}: header mark is not the two-pole mark (blue=${bm.blue}px red=${bm.red}px)`);
    }

    /* ---- theme-lab-a8 material contract ---- */
    const th = f.theme;
    if (!th) { failures.push(`${r.name}: no theme probe data`); continue; }

    // one body ground plate (#04060a + glows/grid), transparent section plates
    if (!/rgb\(4,\s*6,\s*10\)/.test(th.ground.color) || !th.ground.img) {
      failures.push(`${r.name}: body ground is ${j(th.ground)} (expected --bg #04060a plus the glows/grid plate)`);
    }
    for (const s of th.sections) {
      if (!s.clear) failures.push(`${r.name}: ${s.sel} still paints a plate — sections must be transparent over the body ground`);
    }

    // rebuilt buttons: chamfered rim + 1px-inset face, no CSS border
    if (!th.button) failures.push(`${r.name}: no .btn found`);
    else {
      const b = th.button;
      if (b.border.some((w) => parseFloat(w) !== 0)) failures.push(`${r.name}: .btn carries a CSS border ${j(b.border)} — the rim must be painted, not bordered`);
      if (!/polygon/.test(b.clip || '')) failures.push(`${r.name}: .btn is not chamfered (clip-path ${j(b.clip)})`);
      if (b.layers.length < 2) failures.push(`${r.name}: .btn paints ${b.layers.length} layer(s) ${j(b.layers)} (rim + face expected)`);
      if (!b.faceInset) failures.push(`${r.name}: .btn face is not inset 1px behind the rim`);
      if (!b.gradient) failures.push(`${r.name}: .btn has no gradient face`);
      if (f.btnHover && !f.btnHover.changed) failures.push(`${r.name}: .btn has no hover state`);
    }

    // sticky glass header
    if (!th.header) failures.push(`${r.name}: no .site-header`);
    else {
      const h = th.header;
      if (h.position !== 'sticky' || h.top !== '0px') failures.push(`${r.name}: header is ${h.position}/${h.top} (expected sticky at top 0)`);
      if (!/blur/.test(h.backdrop || '')) failures.push(`${r.name}: header is not glass (backdrop-filter ${j(h.backdrop)})`);
      if (!(h.alpha > 0.4 && h.alpha < 1)) failures.push(`${r.name}: header tint alpha is ${h.alpha} (expected a translucent glass tint)`);
      if (!(h.z >= 40)) failures.push(`${r.name}: header z-index ${h.z} (expected >= 40)`);
      if (f.themeHover && (f.themeHover.stickyTop !== 0 || (f.themeHover.scrollable && !(f.themeHover.scrolled > 100)))) {
        failures.push(`${r.name}: header does not hold at the top when scrolled (top=${f.themeHover.stickyTop}, scrollY=${f.themeHover.scrolled})`);
      }
    }

    // nav: gradient underline + chamfered active chip
    if (!th.nav) failures.push(`${r.name}: no #site-nav links`);
    else {
      const n = th.nav;
      const ul = n.underline || '';
      if (!/linear-gradient/.test(ul) || !/rgb\(47,\s*155,\s*255\)/.test(ul) || !/rgb\(255,\s*61,\s*94\)/.test(ul)) {
        failures.push(`${r.name}: nav underline is ${j(ul)} (expected the --hologlow blue→violet→red gradient)`);
      }
      if (n.hasCurrent) {
        if (!/polygon/.test(n.curClip || '')) failures.push(`${r.name}: active nav chip is not chamfered (clip-path ${j(n.curClip)})`);
        if (!n.curFace) failures.push(`${r.name}: active nav chip has no painted face`);
      }
    }

    // segmented .lang control outside the nav, before the toggle
    if (!th.lang) failures.push(`${r.name}: no .lang switch`);
    else {
      const l = th.lang;
      if (l.inNav) failures.push(`${r.name}: .lang sits inside the nav — it must be a sibling control outside it`);
      if (!l.beforeToggle) failures.push(`${r.name}: .lang does not precede .nav-toggle in the header`);
      if (l.cells !== 2) failures.push(`${r.name}: .lang has ${l.cells} cell(s) (segmented RU/EN expected)`);
      if (!l.pressedFill) failures.push(`${r.name}: the pressed .lang cell is not filled`);
      if (!l.distinct) failures.push(`${r.name}: the .lang cells do not read as a segmented control (pressed and idle look identical)`);
      if (!l.frame) failures.push(`${r.name}: .lang has no frame`);
    }

    // chips: 6px radius
    if (th.chip && th.chip.radius.some((x) => x !== '6px')) {
      failures.push(`${r.name}: .chip radius is ${j(th.chip.radius)} (expected 6px on all corners)`);
    }

    // footer stacked above the conduit layer
    if (!th.footer) failures.push(`${r.name}: no .site-footer`);
    else {
      const ft = th.footer;
      if (ft.position === 'static') failures.push(`${r.name}: footer is static — it must stack above the conduit layer`);
      if (!(ft.z >= 1)) failures.push(`${r.name}: footer z-index ${ft.z} (expected above the conduit layer)`);
      if (ft.conduitZ !== null && !(ft.z > ft.conduitZ)) failures.push(`${r.name}: footer z-index ${ft.z} is not above the conduit layer (z=${ft.conduitZ})`);
    }

    // Sunset card material: hairline rim, layered face, hover tube + spotlight, gloss, lift
    if (th.cards) {
      const c = th.cards;
      const cutOf = (s) => { const m = /polygon\(\s*([\d.]+)px/.exec(s || ''); return m ? parseFloat(m[1]) : NaN; };
      const diagRim = (cardClip, faceClip, inset) => {
        const cc = cutOf(cardClip), fc = cutOf(faceClip);
        return [cc, fc, inset].every(Number.isFinite) ? (fc + 2 * inset - cc) / Math.SQRT2 : NaN;
      };
      if (!(c.rimAlpha > 0)) failures.push(`${r.name}: card has no rim (background-color ${j(c.rim)})`);
      if (c.rimImage) failures.push(`${r.name}: card hover tube is visible at rest (${j(c.rimImage)})`);
      if (!c.faceSpot) failures.push(`${r.name}: card face has no pointer spotlight radial-gradient`);
      if (!/linear-gradient/.test(c.face || '')) failures.push(`${r.name}: card face is not a layered dark gradient`);
      if (!(c.faceInset > 0.8 && c.faceInset < 1.2)) failures.push(`${r.name}: card face inset is ${j(c.faceInset)}px at rest (expected the 1px hairline rim)`);
      const restDiag = diagRim(c.cardClip, c.faceClip, c.faceInset);
      if (!(restDiag >= 0.8 && restDiag <= 1.2)) failures.push(`${r.name}: card diagonal rim is ${j(restDiag)}px at rest (expected ~1px on both 45° edges)`);
      if (c.tubePseudo && (c.tubePseudo.content !== 'none' || c.tubePseudo.image)) {
        failures.push(`${r.name}: card paints a ::after tube layer (${j(c.tubePseudo.image)}) — the rim must be the clipped element itself, not a rectangular mask ring`);
      }
      if (c.thumbGloss !== null && !/linear-gradient/.test(c.thumbGloss || '')) failures.push(`${r.name}: card thumb has no gloss sweep`);
      if (f.cardHover) {
        const hv = f.cardHover;
        if (!/linear-gradient/.test(hv.tube || '')) failures.push(`${r.name}: card hover tube is ${j(hv.tube)} (expected a gradient)`);
        else if (!(/rgb\(47,\s*155,\s*255\)/.test(hv.tube) && /rgb\(255,\s*61,\s*94\)/.test(hv.tube))) {
          failures.push(`${r.name}: card hover tube is not the blue→red gradient (${j(hv.tube)})`);
        }
        if (!(Math.abs(hv.faceInset - 1.5) <= 0.15)) failures.push(`${r.name}: card face inset is ${j(hv.faceInset)}px on hover (expected the 1.5px tube)`);
        const hovDiag = diagRim(hv.cardClip, hv.faceClip, hv.faceInset);
        if (!(hovDiag >= 1.2 && hovDiag <= 1.8)) failures.push(`${r.name}: card diagonal tube is ${j(hovDiag)}px on hover (expected ~1.5px on both 45° edges)`);
        if (!(parseFloat(hv.spot) >= 0.9)) failures.push(`${r.name}: card hover does not raise --spot (${j(hv.spot)})`);
        if (!/radial-gradient/.test(hv.face || '')) failures.push(`${r.name}: card face lost its spotlight while hovered`);
        if (hv.transform === 'none') failures.push(`${r.name}: card does not lift on hover`);
        if (!/drop-shadow/.test(hv.filter || '')) failures.push(`${r.name}: card hover has no glow/shadow`);
        if (!hv.mx || !hv.my) failures.push(`${r.name}: card pointer spotlight did not track the cursor (--mx ${j(hv.mx)}, --my ${j(hv.my)})`);
        if (f.cardAfter && f.cardAfter.tube && f.cardAfter.tube !== 'none') failures.push(`${r.name}: card tube stays lit after the pointer leaves (${j(f.cardAfter.tube)})`);
      }
    }

    // hero extras (.specs, .caps, .hero-stats) must be styled, not unknown classes
    if (th.hero) {
      const hb = th.hero;
      if (hb.specs === 'block') failures.push(`${r.name}: .specs has no layout rule (display block)`);
      if (hb.caps === 'block') failures.push(`${r.name}: .caps has no layout rule (display block)`);
      if (hb.stats !== 'grid') failures.push(`${r.name}: .hero-stats display ${j(hb.stats)} (expected a grid with dividers)`);
      if (!(hb.statDividers >= 1)) failures.push(`${r.name}: .hero-stats has no dividers`);
      if (!hb.statUnderline) failures.push(`${r.name}: .hero-stats b lacks the accent underline`);
    }
  }

  /* ---- case visuals: screenshots, alt text, captions, and link handling ---- */
  const caseData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cases.json'), 'utf8'));
  const assetManifestPath = path.join(ROOT, 'assets', 'cases', 'manifest.json');
  const assetManifest = fs.existsSync(assetManifestPath)
    ? JSON.parse(fs.readFileSync(assetManifestPath, 'utf8')) : { cases: {} };
  const manifestIds = Object.keys(assetManifest.cases || {});
  const withThumb = caseData.cases.filter((c) => c.thumb).length;
  for (const c of caseData.cases) {
    for (const f of c.visuals || []) {
      if (!fs.existsSync(path.join(ROOT, f.src))) failures.push(`case ${c.id}: visual ${f.src} is not on disk`);
      if (!f.alt || !f.alt.en || !f.alt.ru) failures.push(`case ${c.id}: visual ${f.src} lacks alt text in one language`);
    }
  }
  for (const id of manifestIds) {
    const c = caseData.cases.find((x) => x.id === id);
    if (!c) {
      const staged = assetManifest.cases[id] && assetManifest.cases[id].pending;
      if (!staged) failures.push(`assets/cases/manifest.json: '${id}' is not a case id`);
    // a figure is dropped by the generator when its file is missing or its alt is
    // empty — that must fail here rather than quietly ship a case with no evidence
    } else if (!(c.visuals || []).length) failures.push(`case ${id}: has assets in the manifest but no visual on the page`);
  }
  for (const r of report) {
    const v = r.facts.visuals;
    if (v.placeholders) failures.push(`${r.name}: ${v.placeholders} [[SCREENSHOT: …]] placeholder(s) left on the page`);
    if (v.vaultNoteLeak) failures.push(`${r.name}: the page still prints a "(vault note)" reference`);
    for (const a of v.extLinks) {
      if (a.target !== '_blank') failures.push(`${r.name}: external link ${j(a.text)} (${a.href}) does not open in a new tab`);
      if (!/\bnoopener\b/.test(a.rel) || !/\bnoreferrer\b/.test(a.rel)) failures.push(`${r.name}: external link ${j(a.text)} has rel=${j(a.rel)}`);
    }
    if (v.thumbs && v.thumbAlts !== v.thumbs) {
      failures.push(`${r.name}: ${v.thumbs - v.thumbAlts} case thumbnail(s) without alt text`);
    }
    if (r.name === 'projects' && v.thumbs !== withThumb) {
      failures.push(`projects: ${v.thumbs} thumbnail(s) rendered for ${withThumb} case(s) carrying one`);
    }
    if (r.rel.startsWith('case.html?project=')) {
      const id = new URLSearchParams(r.rel.split('?')[1]).get('project');
      const c = caseData.cases.find((x) => x.id === id);
      if (!c) continue;   // the not-found state: nothing to gate
      const want = (c.visuals || []).length;
      if (v.figures.length !== want) failures.push(`${r.name}: ${v.figures.length} figure(s) rendered, ${want} visual(s) in the manifest`);
      v.figures.forEach((f, i) => {
        if (!f.alt) failures.push(`${r.name}: figure ${i + 1} has no alt text`);
        if (!f.loaded) failures.push(`${r.name}: figure ${i + 1} (${f.src}) did not load`);
        if (!f.caption) failures.push(`${r.name}: figure ${i + 1} has no caption`);
      });
      if (want && !v.ogImage) failures.push(`${r.name}: no og:image for a case that has a visual`);
      // the evidence gate: an openable link, or a plain-line admission that there
      // is none — silence is the failure
      if (!v.caseLinks.length && !v.honestyLine) failures.push(`${r.name}: no external link and no honesty line about the code not being public`);
    }
  }

  await browser.close();
  console.log(JSON.stringify({ base, navConsistent, assertsOk: failures.length === 0, failures, report }, null, 2));
  if (failures.length) process.exitCode = 1;
})().catch((err) => { console.error('HARNESS FAILURE:', err); process.exit(1); });
