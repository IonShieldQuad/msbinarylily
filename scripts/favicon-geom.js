/* favicon-geom.js — the infall mark geometry as SVG, shared by the generator and the lab.
   Works in node (require) and in a browser page (window.FaviconGeom). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FaviconGeom = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const BASE = { turns: 1.50, k: 2.00, start: -2.16, trail: 1.05, width: 0.025, taper: 0.950,
                 fade: 0.350, gain: 0.950, glow: 0.120, bead: 0.060, core: 0.000, coreA: 0.950,
                 bakeAt: 1.00, additive: true, smax: 0.995 };
  const BLUE = '#2f9bff', RED = '#ff3d5e', BLUE_HI = '#8fd0ff', RED_HI = '#ff9ab0';
  const TAU = Math.PI * 2;

  function svg(over, opts) {
    opts = opts || {};
    const P = Object.assign({}, BASE, over || {});
    const S = opts.size || 96, c = S / 2, maxR = S * 0.44;
    const pHead = P.bakeAt, uMax = Math.min(1, pHead / P.trail);
    const f = (v) => (Math.round(v * 1000) / 1000).toString();

    function arm(off, col, id) {
      const N = 120, pts = [];
      for (let i = 0; i <= N; i++) {
        const u = uMax * i / N;
        const p = Math.max(0, pHead - u * P.trail);
        const th = off + p * TAU * P.turns;
        const r = maxR * Math.exp(-P.k * p);
        pts.push({ x: c + Math.cos(th) * r, y: c + Math.sin(th) * r, u });
      }
      const L = [], R = [];
      for (let i = 0; i <= N; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N, i + 1)];
        let dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
        const nx = -dy, ny = dx;
        const half = Math.max(0.25, S * P.width * (1 - pts[i].u * P.taper)) / 2;
        L.push([pts[i].x + nx * half, pts[i].y + ny * half]);
        R.push([pts[i].x - nx * half, pts[i].y - ny * half]);
      }
      let d = `M${f(L[0][0])} ${f(L[0][1])}`;
      for (let i = 1; i <= N; i++) d += `L${f(L[i][0])} ${f(L[i][1])}`;
      for (let i = N; i >= 0; i--) d += `L${f(R[i][0])} ${f(R[i][1])}`;
      d += 'Z';

      const SAMP = 24, stops = [];
      for (let s = 0; s <= SAMP; s++) {
        const u = uMax * s / SAMP;
        const p2 = Math.max(0, pHead - u * P.trail);
        const pos = Math.max(0, Math.min(P.smax, Math.exp(-P.k * p2)));
        const al = Math.min(1, Math.pow(1 - u, P.fade) * P.gain);
        stops.push(`<stop offset="${f(pos)}" stop-color="${col}" stop-opacity="${f(al)}"/>`);
      }
      return {
        grad: `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${c}" cy="${c}" r="${f(maxR)}">${stops.join('')}</radialGradient>`,
        path: `<path d="${d}" fill="url(#${id})"/>`,
        head: pts[0],
      };
    }

    const A = [arm(P.start, BLUE, 'fb'), arm(P.start + Math.PI, RED, 'fr')];
    const br = S * P.bead;
    const blur = (S * P.glow) / 2;
    let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">`;
    out += `<defs>${A[0].grad}${A[1].grad}`;
    if (br > 0.4) {
      out += `<radialGradient id="hb" gradientUnits="userSpaceOnUse" cx="${f(A[0].head.x)}" cy="${f(A[0].head.y)}" r="${f(br)}"><stop offset="0" stop-color="#ffffff"/><stop offset="0.35" stop-color="${BLUE_HI}"/><stop offset="1" stop-color="#000000" stop-opacity="0"/></radialGradient>`;
      out += `<radialGradient id="hr" gradientUnits="userSpaceOnUse" cx="${f(A[1].head.x)}" cy="${f(A[1].head.y)}" r="${f(br)}"><stop offset="0" stop-color="#ffffff"/><stop offset="0.35" stop-color="${RED_HI}"/><stop offset="1" stop-color="#000000" stop-opacity="0"/></radialGradient>`;
    }
    if (P.glow > 0) out += `<filter id="gl" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${f(blur)}"/></filter>`;
    if (P.core > 0) {
      out += `<radialGradient id="hc" gradientUnits="userSpaceOnUse" cx="${c}" cy="${c}" r="${f(S * P.core)}"><stop offset="0" stop-color="#ebf4ff" stop-opacity="${f(P.coreA)}"/><stop offset="0.35" stop-color="#ebf4ff" stop-opacity="${f(P.coreA * 0.37)}"/><stop offset="1" stop-color="#ebf4ff" stop-opacity="0"/></radialGradient>`;
    }
    out += `</defs>`;
    if (P.core > 0) out += `<circle cx="${c}" cy="${c}" r="${f(S * P.core)}" fill="url(#hc)"/>`;
    const blend = P.additive ? ' style="mix-blend-mode:screen"' : '';
    out += `<g${blend}>`;
    if (P.glow > 0) out += `<g filter="url(#gl)" opacity="0.85">${A[0].path}${A[1].path}</g>`;
    out += `${A[0].path}${A[1].path}</g>`;
    if (br > 0.4) {
      out += `<circle cx="${f(A[0].head.x)}" cy="${f(A[0].head.y)}" r="${f(br)}" fill="url(#hb)"/>`;
      out += `<circle cx="${f(A[1].head.x)}" cy="${f(A[1].head.y)}" r="${f(br)}" fill="url(#hr)"/>`;
    }
    out += `</svg>`;
    return out;
  }

  /* The small-size level of the mark: same two-arm infall geometry, drawn as solid
     non-additive ribbons with no glow and no core — the only variant that reads as a
     two-colour pinwheel at 16 px on both dark and light tab bars (lab: shots/favicon-small-lab.html). */
  const SMALL = { turns: 1.00, k: 1.40, trail: 0.85, width: 0.13, taper: 0.55, fade: 0,
                  gain: 1, glow: 0, bead: 0.09, core: 0, additive: false };

  return { svg, BASE, SMALL, BLUE, RED, BLUE_HI, RED_HI };
});
