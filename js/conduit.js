/* energy conduit: a rounded elbow pipe derived from the live layout, drawn in
   the side gutters behind the page content and carrying two comets (blue, red)
   from the hero down into the contact section. The rail is pre-rendered once
   into an offscreen canvas; each frame only composites it plus the comets.

   LAYER CONTRACT (the rules live in css/main.css, not here):
     main { position: relative; z-index: 0 }
     main > :not(.conduits) { position: relative; z-index: 1 }
     .conduits { position: absolute; left: 0; right: 0; top: 0; bottom: -96px;
                 z-index: 0; overflow: hidden; pointer-events: none }
     .conduits canvas { width: 100%; height: 100%; display: block }
     @media (max-width: 767px) { .conduits { display: none } }
   The host box is therefore <main> plus 96px of overlap into the footer, and
   every coordinate below is relative to that box. If the .conduits rule is
   missing (host still in flow) the conduit stays idle rather than letting a
   canvas resize feed back into the host's own height.

   OCCLUSION: the hero sits above this layer (z-index 1) and its plate is opaque
   down to hero.bottom - 200px, fading out over its last 200px. The pipe must
   START above the hero bottom, hidden under the plate and emerging through the
   fade, so startY = hero.bottom - 260 (never lower) — 60px of the start is
   fully covered, then it fades in.

   SEAMS: the pipe switches sides in the empty strip between two adjacent
   sections. The crossings are taken from the LIVE layout: the boundaries of
   consecutive non-hero `main > section` siblings — sections[1]|sections[2]
   (services | how-i-work) as yA and sections[3]|sections[4] (person | contact)
   as yB — so a crossing never touches text. Sections carry padding-block and
   no vertical margins, so the seam is the shared edge (midpoint of the gap).
   leftX / rightX are the centres of the side gutters around `main .wrap`.

   REBUILDS: the route is recomputed on a debounced resize (200ms), on a
   ResizeObserver of the host, <main> and the first section, on window `load`
   and on document.fonts.ready (lazy card thumbnails change <main>'s height and
   move the seams). A rebuild cancels the pending frame, pre-renders the new
   rail offscreen and repaints the visible canvas synchronously, so the old rail
   never flashes empty. Identical geometry is a no-op.

   STATIC MODES: `?static` in the query string OR prefers-reduced-motion: reduce
   draws the rail, the terminal ring and two still beads once per layout, with
   no rAF loop and no comet motion; a layout change re-draws the static frame.
   This mirrors js/ambient.js, which is disabled the same way. Plain ES2017,
   no imports, no globals. */
(() => {
  'use strict';
  const host = document.querySelector('.conduits');
  const cv = host ? (host.querySelector('canvas') || document.getElementById('conduit-canvas')) : null;
  const ctx = cv ? cv.getContext('2d', { alpha: true }) : null;
  if (!host || !cv || !ctx) return;

  const P = { blue: { speed: 240, tail: 260, col: [47, 155, 255], delay: 0.0 },
              red:  { speed: 170, tail: 200, col: [255, 61, 94],  delay: -0.40 } };
  const STEP = 4;
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STATIC_PARAM = new URLSearchParams(window.location.search).has('static');

  // zero-sized measuring SVG, appended to <body>; never takes layout space
  const meas = document.createElementNS(NS, 'svg');
  meas.setAttribute('width', 0); meas.setAttribute('height', 0);
  meas.setAttribute('aria-hidden', 'true');
  meas.style.position = 'absolute'; meas.style.left = '-9999px';
  (document.body || document.documentElement).appendChild(meas);
  const mpath = document.createElementNS(NS, 'path');
  meas.appendChild(mpath);

  let rail = null, samples = [], L = 0, W = 0, H = 0, dpr = 1, raf = 0, last = 0, sig = '';

  function isStatic() { return STATIC_PARAM || reduced.matches; }

  function rel(el, box) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top - box.top, bottom: r.bottom - box.top, left: r.left - box.left, right: r.right - box.left, w: r.width, h: r.height };
  }
  function roundedPath(pts, R) {
    let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], a = pts[i - 1], b = pts[i + 1];
      const va = [a[0] - p[0], a[1] - p[1]], vb = [b[0] - p[0], b[1] - p[1]];
      const la = Math.hypot(va[0], va[1]) || 1, lb = Math.hypot(vb[0], vb[1]) || 1;
      const r = Math.min(R, la / 2, lb / 2);
      const pa = [p[0] + va[0] / la * r, p[1] + va[1] / la * r];
      const pb = [p[0] + vb[0] / lb * r, p[1] + vb[1] / lb * r];
      d += ' L' + pa[0].toFixed(1) + ' ' + pa[1].toFixed(1) +
           ' Q' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ' ' + pb[0].toFixed(1) + ' ' + pb[1].toFixed(1);
    }
    const e = pts[pts.length - 1];
    return d + ' L' + e[0].toFixed(1) + ' ' + e[1].toFixed(1);
  }
  function waypoints() {
    const box = host.getBoundingClientRect();
    W = host.clientWidth || 1280; H = host.clientHeight || 1800;
    const mainEl = document.querySelector('main');
    const hero = rel(document.querySelector('.hero'), box);
    const wrap = rel(document.querySelector('main .wrap'), box);
    const heroB = hero ? hero.bottom : 640;
    const mainB = mainEl ? rel(mainEl, box).bottom : H - 96;   // the layer runs 96px past <main>
    const leftX = wrap ? Math.max(18, wrap.left / 2) : 25;     // centre of the side gutters
    const rightX = wrap ? Math.min(W - 18, W - (W - wrap.right) / 2) : W - 25;
    const startY = Math.max(0, heroB - 260);                   // 260px above the hero bottom: under the plate
    // seams from the live layout: boundaries of consecutive non-hero sections
    const secs = Array.prototype.slice.call(document.querySelectorAll('main > section'))
      .filter((s) => !s.classList.contains('hero'))
      .map((s) => rel(s, box));
    function seam(i) {                                         // midpoint of the gap between secs[i] and secs[i+1]
      if (i < 0 || i + 1 >= secs.length) return null;
      return (secs[i].bottom + secs[i + 1].top) / 2;
    }
    const yEnd = Math.max(startY + 240, mainB - 30);           // terminal bead in the contact bottom padding
    let yA = seam(1);                                          // services | how-i-work
    let yB = seam(3);                                          // person | contact
    if (yA == null) yA = heroB + (mainB - heroB) * 0.40;       // defensive fallback: spread between hero and main bottom
    if (yB == null) yB = heroB + (mainB - heroB) * 0.72;
    // keep the pipe monotonic with room for the 46px elbows
    yA = Math.min(Math.max(yA, startY + 80), yEnd - 120);
    yB = Math.min(Math.max(yB, yA + 120), yEnd - 60);
    return [
      [rightX, startY],   // emerges from under the hero fade
      [rightX, yA],       // corner: down -> left
      [leftX, yA],        // corner: left -> down
      [leftX, yB],        // corner: down -> right
      [rightX, yB],       // corner: right -> down
      [rightX, yEnd]      // terminal node in the right gutter
    ];
  }
  function usable() {
    if (!host.isConnected || !cv.isConnected) return false;
    if (host.clientWidth < 100 || host.clientHeight < 100) return false;   // hidden (mobile) or not laid out
    // The layer contract makes .conduits position:absolute. Without that rule the
    // host sits in flow and resizing the canvas would resize the host itself
    // (ResizeObserver feedback), so stay idle until the stylesheet applies.
    const pos = getComputedStyle(host).position;
    return pos === 'absolute' || pos === 'fixed';
  }
  function build() {
    cancelAnimationFrame(raf); raf = 0;
    if (!usable()) {
      sig = ''; rail = null; samples = []; L = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      return;
    }
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const pts = waypoints();
    const d = roundedPath(pts, 46);
    const pw = Math.max(1, Math.round(W * dpr)), ph = Math.max(1, Math.round(H * dpr));
    const nextSig = pw + 'x' + ph + '@' + dpr + (isStatic() ? 's' : 'a') + '|' + d;
    if (nextSig === sig && rail) {                // same layout: keep the current rail and frame
      if (!isStatic() && !raf) { last = 0; raf = requestAnimationFrame(loop); }
      return;
    }
    mpath.setAttribute('d', d);
    L = mpath.getTotalLength();
    samples = new Array(Math.floor(L / STEP) + 1);
    for (let i = 0; i < samples.length; i++) {
      const p = mpath.getPointAtLength(Math.min(L, i * STEP));
      samples[i] = [p.x, p.y];
    }
    // rail pre-render into an OFFSCREEN canvas first, so the visible canvas is
    // never empty: it is resized and repainted synchronously right after
    const next = document.createElement('canvas');
    next.width = pw; next.height = ph;
    const rc = next.getContext('2d');
    rc.setTransform(dpr, 0, 0, dpr, 0, 0);
    rc.lineJoin = 'round'; rc.lineCap = 'round';
    rc.beginPath();
    rc.moveTo(samples[0][0], samples[0][1]);
    for (let i = 1; i < samples.length; i++) rc.lineTo(samples[i][0], samples[i][1]);
    rc.strokeStyle = 'rgba(47, 155, 255, 0.05)'; rc.lineWidth = 9; rc.stroke();
    rc.strokeStyle = 'rgba(128, 158, 200, 0.20)'; rc.lineWidth = 1.1; rc.stroke();
    rc.strokeStyle = 'rgba(200, 224, 255, 0.10)'; rc.lineWidth = 0.5; rc.stroke();
    // terminal node
    const e = samples[samples.length - 1];
    rc.beginPath(); rc.arc(e[0], e[1], 4.2, 0, 7);
    rc.strokeStyle = 'rgba(143, 208, 255, 0.55)'; rc.lineWidth = 1; rc.stroke();
    rc.beginPath(); rc.arc(e[0], e[1], 1.6, 0, 7);
    rc.fillStyle = 'rgba(190, 226, 255, 0.75)'; rc.fill();

    rail = next;
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    sig = nextSig;
    draw(performance.now());
    if (!isStatic()) raf = requestAnimationFrame(loop);
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function comet(spec, s) {
    if (s < -spec.tail || s > L + 8) return;
    const nTail = Math.floor(spec.tail / STEP);
    const hi = Math.floor(s / STEP);
    const white = [226, 240, 255];
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let k = 0; k < nTail; k++) {
      const i0 = hi - k, i1 = i0 - 1;
      if (i1 < 0 || i0 >= samples.length) continue;
      const t = k / nTail;
      const a = Math.pow(1 - t, 2.3);
      const c = mix(mix(spec.col, white, Math.pow(1 - t, 7) * 0.75), spec.col, 0);
      ctx.beginPath();
      ctx.moveTo(samples[i0][0], samples[i0][1]);
      ctx.lineTo(samples[i1][0], samples[i1][1]);
      ctx.lineWidth = 0.45 + 1.8 * Math.pow(1 - t, 1.5);
      ctx.strokeStyle = `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${(0.85 * a).toFixed(3)})`;
      ctx.stroke();
    }
    if (hi >= 0 && hi < samples.length && s >= 0) {
      const h = samples[hi];
      const g = ctx.createRadialGradient(h[0], h[1], 0, h[0], h[1], 13);
      g.addColorStop(0, `rgba(${spec.col[0]}, ${spec.col[1]}, ${spec.col[2]}, 0.40)`);
      g.addColorStop(0.35, `rgba(${spec.col[0]}, ${spec.col[1]}, ${spec.col[2]}, 0.18)`);
      g.addColorStop(1, `rgba(${spec.col[0]}, ${spec.col[1]}, ${spec.col[2]}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(h[0], h[1], 13, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(240, 248, 255, 0.85)';
      ctx.beginPath(); ctx.arc(h[0], h[1], 1.7, 0, 7); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const state = { start: 0 };
  function draw(now) {
    if (!rail || !samples.length) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(rail, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (isStatic()) {
      // static: leave two quiet beads sitting on the rail (terminal ring is in the rail)
      for (const [f, col] of [[0.34, [47, 155, 255]], [0.68, [255, 61, 94]]]) {
        const h = samples[Math.floor(samples.length * f)];
        ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, 0.8)`;
        ctx.beginPath(); ctx.arc(h[0], h[1], 2.2, 0, 7); ctx.fill();
      }
      return;
    }
    if (!state.start) state.start = now;
    const el = (now - state.start) / 1000;
    for (const key in P) {
      const spec = P[key];
      const cyc = (L + spec.tail * 2) / spec.speed;
      const ph = (el / cyc + (spec.delay + 1)) % 1;
      const s = ph * (L + spec.tail * 2) - spec.tail;
      comet(spec, s);
    }
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 24) return;             // ~40 fps
    last = now;
    draw(now);
  }
  // coerced rebuilds: one per frame at most, so ResizeObserver never loops
  let roFrame = 0;
  function schedule() {
    if (roFrame) return;
    roFrame = requestAnimationFrame(() => { roFrame = 0; build(); });
  }
  let rz = 0;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(schedule, 200); }, { passive: true });
  window.addEventListener('load', schedule);
  window.addEventListener('orientationchange', schedule);
  if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
    document.fonts.ready.then(schedule, () => {});
  }
  if (reduced.addEventListener) reduced.addEventListener('change', schedule);
  else if (reduced.addListener) reduced.addListener(schedule);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    const mainEl = document.querySelector('main');
    if (mainEl) ro.observe(mainEl);
    const firstSec = document.querySelector('main > section:not(.hero)');
    if (firstSec) ro.observe(firstSec);
  }
  build();
})();
