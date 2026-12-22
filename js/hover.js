/* card hover light: one delegated pointer listener tracks the cursor inside any
   .card and writes --mx / --my (percent) on it, so the blue pool painted into the
   card face in css/main.css follows the hand. --spot is driven by :hover in CSS.
   Delegated on purpose: the card grids are rendered by js/site.js after load.
   rAF-throttled; touch input is ignored. */
(() => {
  let el = null, raf = 0, lx = 0, ly = 0;
  const clamp = (n) => (n < 0 ? 0 : n > 100 ? 100 : n);
  function apply() {
    raf = 0;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    el.style.setProperty('--mx', clamp(((lx - r.left) / r.width) * 100).toFixed(1) + '%');
    el.style.setProperty('--my', clamp(((ly - r.top) / r.height) * 100).toFixed(1) + '%');
  }
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const t = e.target && e.target.closest ? e.target.closest('.card') : null;
    if (t !== el) {
      if (el) { el.style.removeProperty('--mx'); el.style.removeProperty('--my'); }
      el = t;
    }
    if (!el) return;
    lx = e.clientX; ly = e.clientY;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
})();
