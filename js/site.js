/* MsBinaryLily portfolio — site behaviour (vanilla, no framework per ADR-001).
   Responsibilities: manifest loading, RU/EN toggle, case rendering, filters,
   scroll reveal, WebGL ambience with a ?static escape hatch. */

(() => {
  'use strict';

  const STORE_KEY = 'mbl-lang';
  const REQUIRED_LANG = new Set(['ru', 'en']);
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const wantsStatic = new URLSearchParams(location.search).has('static');

  /* A link may name the language it should open in: ?lang=en / ?lang=ru (case
     insensitive). It outranks both the stored choice and the browser, and once the
     URL carries it every in-site link keeps it, so a shared link stays in the
     language it was shared in for the whole visit. */
  const urlLang = (() => {
    const raw = new URLSearchParams(location.search).get('lang');
    const value = (raw || '').trim().toLowerCase();
    return REQUIRED_LANG.has(value) ? value : null;
  })();

  const state = {
    lang: 'ru',
    linkLang: urlLang !== null,
    manifest: null,
    cases: [],
    filter: 'all',
  };

  /* ------------------------------------------------------------------ i18n -- */

  function applyLang(lang, persist) {
    state.lang = lang;
    document.documentElement.lang = lang;
    // render first, translate second: every renderer emits [data-ru]/[data-en]
    // nodes, and translating before them left that content in the source language
    renderDynamic();
    applyStatic();
    localizeLinks();
    if (persist) {
      try { localStorage.setItem(STORE_KEY, lang); } catch (_) { /* private mode */ }
    }
  }

  /* The copy that lives in the markup, so it needs no manifest and can run before
     the fetch — that is what keeps a non-RU visitor from seeing a frame of the
     Russian source. `case.html`'s metadata is per case, so it carries no pair. */
  function applyStatic() {
    const lang = state.lang;
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-ru]').forEach((el) => {
      const value = lang === 'en' ? el.dataset.en || el.dataset.ru : el.dataset.ru;
      if (value == null) return;
      // buttons carry their label in an inner span (it has to paint above the
      // ring layers), so write into that span rather than nuking it
      const span = el.classList.contains('btn') ? el.querySelector(':scope > span') : null;
      (span || el).textContent = value;
    });
    document.querySelectorAll('[data-ru-html]').forEach((el) => {
      el.innerHTML = lang === 'en' ? el.dataset.enHtml || el.dataset.ruHtml : el.dataset.ruHtml;
    });
    document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.langBtn === lang));
    });
    const title = lang === 'en' ? document.documentElement.dataset.titleEn : document.documentElement.dataset.titleRu;
    if (title) document.title = title;
    const desc = lang === 'en' ? document.documentElement.dataset.descEn : document.documentElement.dataset.descRu;
    const meta = document.head.querySelector('meta[name="description"]');
    if (desc && meta) meta.setAttribute('content', desc);
  }

  /* No stored choice → follow the browser. RU is the source language, so any other
     visitor starts in English; the first tag they actually prefer wins. */
  function detectLang() {
    const tags = (navigator.languages && navigator.languages.length)
      ? navigator.languages : [navigator.language || ''];
    for (const tag of tags) {
      const base = String(tag || '').toLowerCase().split('-')[0];
      if (!base) continue;
      return REQUIRED_LANG.has(base) ? base : 'en';
    }
    return 'ru';
  }

  function storedLang() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (REQUIRED_LANG.has(saved)) return saved;
    } catch (_) { /* ignore */ }
    return detectLang();
  }

  /* The URL decides the language once it names one, so every anchor that stays on
     this site has to carry it forward: a visitor who opens someone else's ?lang=en
     link and then clicks "projects" would otherwise land back in their own
     language. Off-site anchors, fragments and protocol links are left alone. */
  function hrefWithLang(href) {
    if (!state.linkLang || !href) return href;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) return href;
    const hashAt = href.indexOf('#');
    const hash = hashAt >= 0 ? href.slice(hashAt) : '';
    const bare = hashAt >= 0 ? href.slice(0, hashAt) : href;
    const qAt = bare.indexOf('?');
    const path = qAt >= 0 ? bare.slice(0, qAt) : bare;
    const params = new URLSearchParams(qAt >= 0 ? bare.slice(qAt + 1) : '');
    params.set('lang', state.lang);
    return `${path}?${params.toString()}${hash}`;
  }

  function localizeLinks() {
    if (!state.linkLang) return;
    document.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href');
      const next = hrefWithLang(href);
      if (next !== href) a.setAttribute('href', next);
    });
  }

  /* A click on the toggle is the moment the visitor decided, so the address bar is
     brought in line with it — the URL that is then in the address bar is the one
     worth sending to someone else. `static` and other parameters are kept. */
  function syncUrlLang() {
    if (!state.linkLang) return;
    try {
      const u = new URL(location.href);
      u.searchParams.set('lang', state.lang);
      history.replaceState(null, '', `${u.pathname}${u.search}${u.hash}`);
    } catch (_) { /* file:// or a locked-down history API — links still carry it */ }
  }

  const t = (pair) => {
    if (pair == null) return '';
    if (typeof pair === 'string') return pair;
    return (state.lang === 'en' ? pair.en : pair.ru) || pair.ru || '';
  };

  /* --------------------------------------------------------- markdown mini -- */

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  /* the overview doubles as a teaser (cards, case lede, og:description) and those
     surfaces render plain text, so the markdown markers are stripped rather than
     converted — a teaser full of literal asterisks is what that looks like */
  function plainMd(src) {
    return String(src || '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/(?<![\w"'])\*([^*\n]+)\*(?![\w"'])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* a hard character cut lands mid-word — "…персонализированного отв" reads as a
     bug on every card — and slicing an already-escaped string can cut an entity in
     half, so cut the plain text on a space and mark the cut */
  function teaser(src, max) {
    const text = plainMd(String(src || '').split(/\n/)[0]);
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const space = cut.lastIndexOf(' ');
    const STOP = /(^|\s)(и|а|но|в|во|на|с|со|к|ко|о|об|от|до|по|за|из|для|при|что|как|the|a|an|of|to|in|on|for|with|and|or|by|as|at|from)$/i;
    let trimmed = (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[.,;:\u2014-]$/, '').trim();
    // a cut that lands before "по"/"the" leaves a dangling functional word
    while (STOP.test(trimmed)) trimmed = trimmed.replace(STOP, '');
    return `${trimmed}…`;
  }

  function inline(text) {
    return escapeHtml(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(?<![\w"'])\*([^*\n]+)\*(?![\w"'])/g, '<em>$1</em>')
      .replace(/\b(https?:\/\/[^\s<)]+)/g, (m) => {
        const url = m.replace(/[.,;]+$/, '');
        const tail = m.slice(url.length);
        return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${tail}`;
      });
  }

  function mdToHtml(src) {
    const out = [];
    let list = false;
    const closeList = () => { if (list) { out.push('</ul>'); list = false; } };
    for (const raw of String(src || '').split('\n')) {
      const line = raw.trimEnd();
      if (!line.trim()) { closeList(); continue; }
      const bullet = line.match(/^\s*[-*]\s+(.*)$/);
      if (bullet) {
        if (!list) { out.push('<ul>'); list = true; }
        out.push(`<li>${inline(bullet[1])}</li>`);
        continue;
      }
      closeList();
      const head = line.match(/^(#{3,4})\s+(.*)$/);
      if (head) { out.push(`<h4>${inline(head[2])}</h4>`); continue; }
      const num = line.match(/^\s*(\d+)\.\s+(.*)$/);
      if (num) {
        if (!list) { out.push('<ul>'); list = true; }
        out.push(`<li>${inline(num[2])}</li>`);
        continue;
      }
      out.push(`<p>${inline(line)}</p>`);
    }
    closeList();
    return out.join('');
  }

  /* page metadata for the single case template: one HTML file serves every case,
     so the title / description / og:* / canonical have to be written per case or
     every link previews as the same generic page */
  function setMeta(title, description, canonical, image) {
    document.title = title;
    const setMetaTag = (attr, key, value) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };
    if (description) setMetaTag('name', 'description', description);
    setMetaTag('property', 'og:title', title);
    if (description) setMetaTag('property', 'og:description', description);
    setMetaTag('property', 'og:url', canonical);
    setMetaTag('property', 'og:type', 'article');
    // a link preview with no image is a grey card: the case's first visual is the
    // only picture the site has for it, so it becomes og:image (absolute, since a
    // relative URL is ignored by every crawler)
    if (image) {
      setMetaTag('property', 'og:image', new URL(image, location.href).href);
      setMetaTag('name', 'twitter:card', 'summary_large_image');
    } else {
      setMetaTag('name', 'twitter:card', 'summary');
    }
    let link = document.head.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', canonical);
  }

  /* --------------------------------------------------------------- manifest -- */

  async function loadManifest() {
    if (window.MBL_CASES) return window.MBL_CASES;
    const res = await fetch('data/cases.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`cases.json → HTTP ${res.status}`);
    return res.json();
  }

  function caseById(id) {
    return state.cases.find((c) => c.id === id) || null;
  }

  /* one theme id does not survive toUpperCase(): `lowlevel` reads as a
     misspelling, so the label is spelled here and the rest stay derived */
  const THEME_LABELS = { lowlevel: 'LOW-LEVEL' };
  function themeLabel(theme) {
    if (!theme) return '';
    return THEME_LABELS[theme] || theme.toUpperCase();
  }

  /* The shelves, in the order the projects page renders them. The manifest carries
     the id; these labels are copy, so they live in both languages here. A shelf
     with no case renders nothing at all — `design` is in the taxonomy and off the
     page until a case lands on it, which is the honest state, not a bug. */
  const CATEGORIES = [
    { id: 'automation', ru: 'автоматизация', en: 'automation' },
    { id: 'design', ru: 'веб и дизайн', en: 'web & design' },
    { id: 'technical', ru: 'технические работы', en: 'technical work' },
    { id: 'mods', ru: 'моды', en: 'mods' },
  ];
  const categoryOf = (id) => CATEGORIES.find((c) => c.id === id) || null;
  function categoryChip(category, cls) {
    const cat = categoryOf(category);
    if (!cat) return '';
    return `<span class="${cls}" data-category="${cat.id}" data-ru="${cat.ru}" data-en="${cat.en}">${cat[state.lang]}</span>`;
  }

  /* ------------------------------------------------------------- rendering -- */

  function caseCard(c, index) {
    const title = t(c.title);
    const overview = t(c.overview);
    const chips = (c.stack || []).slice(0, 4)
      .map((s) => `<span class="chip">${escapeHtml(s)}</span>`).join('');
    // the front page is where a visitor learns the taxonomy, so the card's small
    // label is the shelf; the theme still drives the filter chips on projects
    const flag = c.featured
      ? `<span class="card-flag" data-ru="избранное" data-en="featured">избранное</span>`
      : '';
    // an index card carries a thumbnail when the case has a visual: the first
    // figure's alt text is reused, so the image is described exactly once
    const first = (c.visuals || [])[0];
    const thumb = c.thumb
      ? `<div class="card-thumb"><img src="${escapeHtml(c.thumb)}" alt="${escapeHtml(first ? t(first.alt) : title)}" loading="lazy" decoding="async"></div>`
      : '';
    return `
      <a class="card clip ring reveal" href="case.html?project=${encodeURIComponent(c.id)}" style="transition-delay:${Math.min(index * 60, 360)}ms">
        ${thumb}
        <div class="card-top">
          <span class="card-labels">${categoryChip(c.category, 'card-cat')}${flag}</span>
        </div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(teaser(overview, 210))}</p>
        <div class="chips">${chips}</div>
      </a>`;
  }

  function renderFeatured() {
    const host = document.getElementById('featured-cases');
    if (!host) return;
    const featured = state.cases.filter((c) => c.featured).slice(0, 4);
    host.innerHTML = featured.map(caseCard).join('') ||
      `<p class="empty-state">${state.lang === 'en' ? 'no featured cases yet' : 'избранных кейсов пока нет'}</p>`;
    observeReveals();
  }

  function renderFilterChips() {
    const host = document.getElementById('case-filters');
    if (!host) return;
    const themes = [...new Set(state.cases.filter((c) => c.theme).map((c) => c.theme))].sort();
    const all = `<button class="chip chip-neon" type="button" data-filter="all" aria-pressed="true" data-ru="все" data-en="all">все</button>`;
    host.innerHTML = all + themes.map((th) => {
      const active = state.filter === th;
      return `<button class="chip" type="button" data-filter="${th}" aria-pressed="${active}">${themeLabel(th)}</button>`;
    }).join('');
    host.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        host.querySelectorAll('[data-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', String(b === btn));
          b.classList.toggle('chip-neon', b === btn);
        });
        renderProjects();
      });
    });
  }

  function renderProjects() {
    const list = state.filter === 'all'
      ? state.cases
      : state.cases.filter((c) => c.theme === state.filter);
    const empty = `<p class="empty-state">${state.lang === 'en' ? 'no cases in this category yet' : 'в этом направлении кейсов пока нет'}</p>`;

    const single = document.getElementById('case-grid');
    if (single) {
      single.innerHTML = list.map(caseCard).join('') || empty;
      observeReveals();
      return;
    }

    // projects page: one shelf per category, in the taxonomy's own order. A shelf
    // with no case is hidden outright — no heading, no "coming soon" — so an empty
    // category is invisible rather than advertised.
    let shown = 0;
    for (const cat of CATEGORIES) {
      const grid = document.getElementById(`case-grid-${cat.id}`);
      if (!grid) continue;
      const subset = list.filter((c) => c.category === cat.id);
      grid.innerHTML = subset.map(caseCard).join('');
      shown += subset.length;
      const shelf = grid.closest('[data-shelf]');
      if (shelf) shelf.hidden = subset.length === 0;
    }
    const none = document.getElementById('projects-empty');
    if (none) none.hidden = shown > 0;
    observeReveals();
  }

  /* one case-page figure: the alt text is the description a screen reader gets,
     the caption is what a sighted reader gets — both come from the asset manifest */
  function figureBlock(fig, index) {
    const alt = t(fig.alt);
    const caption = t(fig.caption);
    // a workflow canvas or a code window is unreadable at column width; the
    // figure opens its own file so the reader can actually look at the evidence
    const open = state.lang === 'en' ? 'Open the full-size image' : 'Открыть в полном размере';
    return `<figure class="case-figure">
            <a class="case-figure-open" data-open="${open}" href="${escapeHtml(fig.src)}" target="_blank" rel="noopener noreferrer" title="${open}">
              <img src="${escapeHtml(fig.src)}" alt="${escapeHtml(alt)}" ${index === 0 ? 'loading="eager"' : 'loading="lazy"'} decoding="async">
            </a>
            ${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}
          </figure>`;
  }

  function renderCasePage() {
    const host = document.getElementById('case-root');
    if (!host) return;
    // the first pass runs before the manifest lands; rendering now would paint
    // the case-not-found state for a case that exists
    if (!state.manifest) return;
    const id = new URLSearchParams(location.search).get('project');
    const c = caseById(id);
    const caseUrl = (cid) => `${location.href.split('?')[0]}?project=${encodeURIComponent(cid)}`;
    // anchors stay relative so the language parameter can ride along; only the
    // canonical/og URL is built absolute
    const caseHref = (cid) => `case.html?project=${encodeURIComponent(cid)}`;
    if (!c) {
      setMeta(state.lang === 'en' ? 'Case not found — MsBinaryLily' : 'Кейс не найден — MsBinaryLily',
        state.lang === 'en' ? 'No case with that id. All projects are on the projects page.' : 'Кейса с таким идентификатором нет. Все проекты — на странице проектов.',
        `${location.href.split('?')[0].replace(/case\.html$/, 'projects.html')}`);
      host.innerHTML = `<section class="section-panel"><div class="wrap">
        <p class="kicker">404</p>
        <h1 class="page-title">${state.lang === 'en' ? 'Case not found' : 'Кейс не найден'}</h1>
        <p class="lede">${state.lang === 'en' ? 'No case with the id' : 'Нет кейса с идентификатором'} <code>${escapeHtml(id || '')}</code>.</p>
        <p><a class="btn" href="projects.html"><span>${state.lang === 'en' ? 'All projects' : 'Все проекты'}</span></a></p>
      </div></section>`;
      return;
    }
    setMeta(`${t(c.title)} — MsBinaryLily`,
      teaser(t(c.overview), 180), caseUrl(c.id),
      (c.visuals || [])[0] ? (c.visuals[0].src) : null);

    /* the Related section is authored in the vault with links to notes a visitor
       cannot open, and the renderer used to print them as dead bullets ("модель
       кейс-стади — модель, которой следует этот кейс"). Only a link to another
       case is worth shipping, so an item that resolves to nothing is dropped. */
    const slugOf = (s) => String(s).toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-+|-+$/g, '');
    const relatedHtml = (text) => {
      const items = String(text || '').split('\n')
        .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
        .filter(Boolean)
        .map((line) => {
          // "Name — tail" or "Name: tail": a colon is the cheaper separator when
          // the dash budget is tight, both resolve to the same case link
          const rel = line.match(/^(.*?)(?:\s+—\s+|:\s+)(.*)$/);
          const head = (rel ? rel[1] : line).trim();
          const rest = (rel ? rel[2] : '').trim();
          const key = slugOf(head);
          const target = state.cases.find((x) => x.id === key || slugOf(t(x.title)) === key);
          if (!target || target.id === c.id) return '';
          return `<li><a href="${caseHref(target.id)}">${escapeHtml(t(target.title))}</a>${rest ? ` — ${escapeHtml(rest)}` : ''}</li>`;
        })
        .filter(Boolean);
      return items.length ? `<ul>${items.join('')}</ul>` : '';
    };
    const order = state.cases;
    const i = order.indexOf(c);
    const prev = order[i - 1];
    const next = order[i + 1];
    const sections = [
      ['overview', 'concept', { ru: 'Замысел', en: 'Concept' }],
      ['deepDive', 'technical-detail', { ru: 'Как это сделано', en: 'Technical detail' }],
      ['features', 'features', { ru: 'Что внутри', en: 'Features' }],
      ['development', 'development', { ru: 'Ход разработки', en: 'Development' }],
      ['skills', 'skills', { ru: 'Навыки', en: 'Skills' }],
      ['credits', 'credits', { ru: 'Авторы и лицензии', en: 'Credits' }],
      ['related', 'related', { ru: 'Связанное', en: 'Related' }],
    ].filter(([key]) => c[key] && t(c[key]) && (key !== 'related' || relatedHtml(t(c[key]))));

    const status = (c.translation || {})[state.lang] || 'missing';
    const notice = status !== 'missing' ? '' : (state.lang === 'ru'
      ? `<p class="notice">Перевод на русский готовится — сейчас показан английский оригинал кейса.</p>`
      : `<p class="notice">EN translation pending — showing the RU source.</p>`);
    // the translation status is data for the pipeline (generate.py warns about
    // unreviewed RU), never a line on the page: "вычитка вручную ещё не сделана"
    // told every client the case was machine output nobody had checked

    const figures = c.visuals || [];
    // the artefact that proves the case belongs in the case head: the sidebar copy
    // of this list lands ~4,900px down a 390px phone, which reads as "no demo"
    const verifyLinks = (c.evidence || []).filter((e) => e.url);
    const category = categoryChip(c.category, 'chip chip-neon');
    // when the work was written, where artefacts support the claim — one sentence,
    // from the case's own frontmatter, never inferred here
    const provenance = t(c.provenance);

    // the one line under the title that says what the reader is looking at:
    // who did the work, when, on what. Role and period are frontmatter fields
    // carried by the manifest (the `role` section is prose and the timeline is
    // dates); the stack is its first few entries — the full list is the chip
    // row below the lede.
    const metaPairs = [c.roleShort, c.period].filter((pair) => pair && pair.ru && pair.en);
    const metaSpans = metaPairs.map((pair) =>
      `<span data-ru="${escapeHtml(pair.ru)}" data-en="${escapeHtml(pair.en)}">${escapeHtml(t(pair))}</span>`);
    const stackShort = (c.stack || []).slice(0, 3).join(', ');
    if (stackShort) metaSpans.push(`<span>${escapeHtml(stackShort)}</span>`);
    const caseMeta = metaSpans.length
      ? `<p class="case-meta">${metaSpans.join('<span class="case-meta-sep" aria-hidden="true">·</span>')}</p>`
      : '';

    host.innerHTML = `
      <section class="case-head">
        <div class="wrap">
          <p class="kicker">${themeLabel(c.theme)} · ${state.lang === 'en' ? 'case' : 'кейс'}</p>
          <h1>${escapeHtml(t(c.title))}</h1>
          ${caseMeta}
          ${verifyLinks.length ? `
          <p class="case-verify">
            <span class="kicker" data-ru="проверить" data-en="verify">проверить</span>
            ${verifyLinks.map((e) => {
              const label = e.titled && e.label && typeof e.label === 'object' ? e.label : null;
              const pair = label && label.ru && label.en
                ? ` data-ru="${escapeHtml(label.ru)}" data-en="${escapeHtml(label.en)}"` : '';
              const text = label ? t(label) : e.url.replace(/^https?:\/\//, '');
              return `<a href="${escapeHtml(e.url)}" target="_blank" rel="noopener noreferrer"${pair}>${escapeHtml(text)}</a>`;
            }).join('<span class="case-verify-sep" aria-hidden="true">·</span>')}
          </p>` : ''}
          <p class="lede">${escapeHtml(plainMd((t(c.context) || t(c.overview)).split(/\n/)[0]))}</p>
          <div class="chips">${(c.stack || []).map((s) => `<span class="chip">${escapeHtml(s)}</span>`).join('')}</div>
        </div>
      </section>
      ${figures.length ? `
      <section class="section-panel case-gallery-band">
        <div class="wrap">
          <div class="case-gallery">
            ${figures.map(figureBlock).join('')}
          </div>
        </div>
      </section>` : ''}
      <section class="section-panel">
        <div class="wrap">
          ${notice}
          <div class="case-body">
            <div class="prose">
              ${sections.map(([key, id, label]) => `
                <div class="case-section" id="${id}">
                  <h2>${escapeHtml(t(label))}</h2>
                  ${key === 'related' ? relatedHtml(t(c[key])) : mdToHtml(t(c[key]))}
                </div>`).join('')}
            </div>
            <aside class="case-side">
              ${category ? `<div class="holo clip case-cat">
                <span class="kicker" data-ru="категория" data-en="category">категория</span>
                ${category}
              </div>` : ''}
              <div class="holo clip">
                <p class="kicker">timeline</p>
                <p>${escapeHtml(t(c.timeline))}</p>
              </div>
              ${provenance ? `
              <div class="holo clip">
                <p class="kicker" data-ru="когда написано" data-en="when written">когда написано</p>
                <p>${escapeHtml(provenance)}</p>
              </div>` : ''}
              ${(c.evidence || []).length ? `
              <div>
                <p class="kicker">evidence</p>
                <ul class="evidence">
                  ${c.evidence.map((e) => {
                    if (!e.url) {
                      return `<li><span class="empty-state">${escapeHtml(t(e.label))} <span data-ru="(по запросу)" data-en="(on request)">(по запросу)</span></span></li>`;
                    }
                    const text = e.titled && e.label ? t(e.label) : e.url.replace(/^https?:\/\//, '');
                    return `<li><a href="${escapeHtml(e.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a></li>`;
                  }).join('')}
                </ul>
              </div>` : ''}
            </aside>
          </div>
          <nav class="pager">
            ${prev ? `<a href="case.html?project=${prev.id}" data-ru="← ${escapeHtml(t(prev.title))}" data-en="← ${escapeHtml(t(prev.title))}">← ${escapeHtml(t(prev.title))}</a>` : '<span></span>'}
            ${next ? `<a href="case.html?project=${next.id}" data-ru="${escapeHtml(t(next.title))} →" data-en="${escapeHtml(t(next.title))} →">${escapeHtml(t(next.title))} →</a>` : '<span></span>'}
          </nav>
          <div class="holo clip-lg ring" style="margin-top:2.4rem">
            <p class="kicker" data-ru="дальше" data-en="next">дальше</p>
            <h3 data-ru="Похожая задача?" data-en="A similar problem?">Похожая задача?</h3>
            <p class="lede" data-ru="Опишите её в двух абзацах — скажу, реально ли это, сколько примерно займёт и что я бы сделала первым шагом." data-en="Describe it in two paragraphs — I will tell you whether it is realistic, roughly how long it takes, and what I would do first.">Опишите её в двух абзацах — скажу, реально ли это, сколько примерно займёт и что я бы сделала первым шагом.</p>
            <div class="hero-cta" style="margin-top:1.2rem">
              <a class="btn btn-primary" href="contact.html" data-ru="описать задачу" data-en="describe your task"><span>описать задачу</span></a>
              <a class="btn" href="services.html" data-ru="услуги и цены" data-en="services and prices"><span>услуги и цены</span></a>
            </div>
          </div>
        </div>
      </section>`;
  }

  /* the hero states how many cases are documented; that number lives in the
     manifest, so it is written from there rather than typed into the markup */
  function applyCaseCount() {
    const n = (state.cases || []).length;
    if (!n) return;
    document.querySelectorAll('[data-case-count]').forEach((el) => { el.textContent = String(n); });
  }

  function renderDynamic() {
    applyCaseCount();
    renderFeatured();
    renderProjects();
    renderFilterChips();
    renderCasePage();
    applyTicker();
  }

  function applyTicker() {
    const track = document.getElementById('ticker-track');
    if (!track || track.dataset.built === '1') return;
    track.innerHTML = '';
    const items = (track.dataset.items || '').split('|').map((s) => s.trim()).filter(Boolean);
    // duplicated once so the -50% marquee translate loops seamlessly
    track.innerHTML = `<span>${items.map((s) => escapeHtml(s)).join('</span><span>')}</span>`.repeat(2);
    track.dataset.built = '1';
  }

  /* ---------------------------------------------------------------- reveal -- */

  let observer = null;
  function observeReveals() {
    const targets = document.querySelectorAll('.reveal:not(.is-visible)');
    if (!targets.length) return;
    if (prefersReduced.matches || !('IntersectionObserver' in window)) {
      targets.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    if (!observer) {
      observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    }
    targets.forEach((el) => observer.observe(el));
  }

  /* ------------------------------------------------------------------ boot -- */

  function initChrome() {
    const toggle = document.querySelector('.nav-toggle');
    const nav = document.getElementById('site-nav');
    if (toggle && nav) {
      toggle.addEventListener('click', () => {
        const open = nav.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', String(open));
      });
    }
    document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      // a click is an explicit choice, so it is the only thing worth storing
      btn.addEventListener('click', () => {
        state.linkLang = true;
        applyLang(btn.dataset.langBtn, true);
        syncUrlLang();
      });
    });
  }

  async function boot() {
    initChrome();
    // the markup copy (and the tab title) first, before the manifest is awaited:
    // a visitor whose browser says English must never see a frame of Russian
    applyLang(urlLang || storedLang(), false);
    try {
      state.manifest = await loadManifest();
      state.cases = state.manifest.cases || [];
    } catch (err) {
      console.warn('manifest unavailable:', err.message);
      const note = document.querySelectorAll('[data-manifest-note]');
      note.forEach((el) => { el.hidden = false; });
    }
    applyLang(state.lang, false);
    observeReveals();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
