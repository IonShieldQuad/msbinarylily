/* infall brand mark — two-arm spiralling painter for canvas.brand-mark[data-mark].
   Drawing code ported verbatim from shots/theme-lab-a8.html (picked params, logo-pick-2026-12-21).
   Page contract: backing store = width/height attributes x devicePixelRatio; animation
   runs only for data-anim marks and only when prefers-reduced-motion does not ask for
   reduce; otherwise exactly one baked (finished) frame is painted.
   One IIFE, no globals. */
(function () {
  'use strict';

  var BLUE = '#2f9bff', RED = '#ff3d5e', BLUE_HI = '#8fd0ff', RED_HI = '#ff9ab0';
  var TAU = Math.PI * 2;
  /* Lily's picked values (logo-pick-2026-12-21) */
  var P = { speed: 0.15, turns: 1.50, k: 2.00, start: -2.16, trail: 1.05, width: 0.025, taper: 0.950, fade: 0.350, gain: 0.950, glow: 0.120, bead: 0.060, core: 0.000, coreA: 0.950, bakeAt: 1.00, additive: true };

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  // the trail is ONE filled ribbon: a tapered polygon whose alpha comes from a radial
  // gradient (radius is monotonic along the fall), so there are no per-segment caps
  // stacking up and no seams at high fall rates or long trails.
  function armRibbon(g, S, o, col, hi, off, pHead, light) {
    const c = S / 2, maxR = S * 0.44, N = 160;
    const uMax = Math.min(1, pHead / o.trail);
    if (uMax <= 0.002) return;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const u = uMax * i / N;
      const p = Math.max(0, pHead - u * o.trail);
      const th = off + p * TAU * o.turns;
      const r = maxR * Math.exp(-o.k * p);
      pts.push({ x: c + Math.cos(th) * r, y: c + Math.sin(th) * r, u });
    }
    const L = [], R = [];
    for (let i = 0; i <= N; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N, i + 1)];
      let dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const nx = -dy, ny = dx;
      const half = Math.max(0.25, S * o.width * (1 - pts[i].u * o.taper)) / 2;
      L.push([pts[i].x + nx * half, pts[i].y + ny * half]);
      R.push([pts[i].x - nx * half, pts[i].y - ny * half]);
    }
    const path = new Path2D();
    path.moveTo(L[0][0], L[0][1]);
    for (let i = 1; i <= N; i++) path.lineTo(L[i][0], L[i][1]);
    for (let i = N; i >= 0; i--) path.lineTo(R[i][0], R[i][1]);
    path.closePath();
    const grad = g.createRadialGradient(c, c, 0, c, c, maxR);
    const SAMP = 30;
    for (let s = 0; s <= SAMP; s++) {
      const u = uMax * s / SAMP;
      const p2 = Math.max(0, pHead - u * o.trail);
      const pos = Math.max(0, Math.min(0.995, Math.exp(-o.k * p2)));
      const al = Math.min(1, Math.pow(1 - u, o.fade) * o.gain);
      grad.addColorStop(pos, hexA(col, al));
    }
    g.fillStyle = grad;
    if (o.glow > 0 && !light) { g.shadowColor = col; g.shadowBlur = S * o.glow; }
    g.fill(path);
    g.shadowBlur = 0;

    // bead at the head
    const h = pts[0], br = S * o.bead;
    if (br > 0.4) {
      const hg = g.createRadialGradient(h.x, h.y, 0, h.x, h.y, br);
      hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.35, hi); hg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = hg; g.beginPath(); g.arc(h.x, h.y, br, 0, TAU); g.fill();
    }
  }

  function drawInfall(g, S, o, pHead, light) {
    const c = S / 2;
    const add = o.additive && !light;
    g.globalCompositeOperation = add ? 'lighter' : 'source-over';
    g.globalAlpha = 1; g.shadowBlur = 0;
    const pal = light
      ? { arms: [{ col: '#0b5cc0', hi: '#2f8ae6' }, { col: '#b01033', hi: '#e0566f' }], white: 'rgba(20,44,84,' }
      : { arms: [{ col: BLUE, hi: BLUE_HI }, { col: RED, hi: RED_HI }], white: 'rgba(235,244,255,' };
    if (o.core > 0) {
      const cg = g.createRadialGradient(c, c, 0, c, c, S * o.core);
      cg.addColorStop(0, pal.white + o.coreA + ')');
      cg.addColorStop(0.35, pal.white + (o.coreA * 0.37) + ')');
      cg.addColorStop(1, pal.white + '0)');
      g.fillStyle = cg; g.beginPath(); g.arc(c, c, S * o.core, 0, TAU); g.fill();
    }
    for (let ai = 0; ai < 2; ai++) armRibbon(g, S, o, pal.arms[ai].col, pal.arms[ai].hi, o.start + ai * Math.PI, pHead, light);
    g.globalAlpha = 1; g.shadowBlur = 0; g.globalCompositeOperation = 'source-over';
  }

  /* ---- page wiring ------------------------------------------------------ */

  var SELECTOR = 'canvas.brand-mark[data-mark]';
  var BOUND = '__brandMarkBound';   /* per-canvas marker: survives a second <script> copy */
  var GUARD = '__brandMarkInit';    /* per-document marker against double initialisation */

  var marks = [];        /* { cv, w, h, anim } — w/h taken from the canvas attributes */
  var rafId = 0, t0 = 0, running = false;
  var mq = null;

  function readSize(cv) {
    var w = parseFloat(cv.getAttribute('width'));
    var h = parseFloat(cv.getAttribute('height'));
    if (!(w > 0)) w = 30;
    if (!(h > 0)) h = 30;
    return { w: w, h: h };
  }

  /* backing store = attribute size x dpr; the 2d context is then scaled so every
     coordinate in the painter stays in attribute units and the mark stays crisp. */
  function paint(m, pHead) {
    var cv = m.cv;
    var dpr = window.devicePixelRatio || 1;
    var bw = Math.max(1, Math.round(m.w * dpr));
    var bh = Math.max(1, Math.round(m.h * dpr));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    var g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(bw / m.w, 0, 0, bh / m.h, 0, 0);
    g.clearRect(0, 0, m.w, m.h);
    drawInfall(g, Math.min(m.w, m.h), P, pHead, false);
  }

  function paintStatic() {
    for (var i = 0; i < marks.length; i++) paint(marks[i], P.bakeAt);
  }

  function paintAnimated(pHead) {
    for (var i = 0; i < marks.length; i++) if (marks[i].anim) paint(marks[i], pHead);
  }

  function reduced() { return !!(mq && mq.matches); }

  function tick(now) {
    if (!running) return;
    if (!t0) t0 = now;
    paintAnimated(((now - t0) / 1000 * P.speed) % 1);
    rafId = requestAnimationFrame(tick);
  }

  function start() {
    if (running) return;
    var any = false;
    for (var i = 0; i < marks.length; i++) if (marks[i].anim) any = true;
    if (!any || reduced()) return;
    running = true;
    t0 = 0;
    rafId = requestAnimationFrame(tick);
  }

  function stop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  /* ?static freezes every animated layer on the page (ambient canvas, conduit)
     so screenshots and the harness get deterministic frames; the mark follows. */
  var STATIC = false;
  try {
    STATIC = new URLSearchParams(window.location.search).has('static');
  } catch (e) {
    STATIC = /(^|[?&])static(=|&|$)/.test(String(window.location.search).replace(/^\?/, ''));
  }
  function frozen() { return STATIC || reduced(); }

  function onMotionChange() {
    if (frozen()) {
      stop();
      paintStatic();          /* back to the finished mark, one baked frame */
    } else {
      start();
    }
  }

  function init() {
    if (document[GUARD]) return;
    document[GUARD] = true;

    var nodes = document.querySelectorAll(SELECTOR);
    for (var i = 0; i < nodes.length; i++) {
      var cv = nodes[i];
      if (cv[BOUND]) continue;
      var size = readSize(cv);
      /* display size stays the attribute size; only the backing store grows with dpr */
      cv.style.width = size.w + 'px';
      cv.style.height = size.h + 'px';
      cv[BOUND] = true;
      marks.push({ cv: cv, w: size.w, h: size.h, anim: cv.hasAttribute('data-anim') });
    }
    if (!marks.length) return;

    mq = (typeof window.matchMedia === 'function')
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

    paintStatic();
    if (!frozen()) start();

    if (mq) {
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMotionChange);
      else if (typeof mq.addListener === 'function') mq.addListener(onMotionChange);
    }
  }

  /* defer-loaded or end-of-body script: the DOM is already parsed when we run;
     if the document is still loading, wait for DOMContentLoaded. */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
