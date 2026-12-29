/* Fog Vision experiments: fog meter and red-light finder. (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE.
   Plain functions on RGBA pixels, so they can be tested outside the browser. */
(function (root) {
'use strict';

/* Fog washes out contrast. Typical contrast (brightest minus darkest, over the average) of small tiles in the middle band,
   where the road ahead is. Limits were set on about 90 real photos; they are levels, not metres: one camera cannot measure distance. */
const CELL = 16, CLEAR = 0.6, FOG = 0.35, THICK = 0.2;
function band(Y, w, y0, y1) {
  const out = [], v = new Float32Array(CELL * CELL);
  for (let y = y0; y + CELL <= y1; y += CELL) for (let x = 0; x + CELL <= w; x += CELL) {
    let n = 0, sum = 0;
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) { const p = Y[(y + j) * w + x + i]; v[n++] = p; sum += p; }
    v.sort(); out.push((v[Math.round(0.95 * (n - 1))] - v[Math.round(0.05 * (n - 1))]) / Math.max(sum / n, 0.05));
  }
  return out.sort((a, b) => a - b);
}
const median = (a) => a.length ? a[a.length >> 1] : 0, flat = (a) => a.filter((c) => c < 0.1).length / Math.max(1, a.length);
function fog(d, w, h) {
  const Y = new Float32Array(w * h); let sum = 0;
  for (let i = 0, j = 0; i < Y.length; i++, j += 4) sum += Y[i] = (0.3 * d[j] + 0.59 * d[j + 1] + 0.11 * d[j + 2]) / 255;
  const mid = band(Y, w, Math.round(0.3 * h), Math.round(0.7 * h)), low = band(Y, w, Math.round(0.72 * h), h);
  return { light: sum / Y.length, contrast: median(mid), blocked: flat(mid) > 0.8 && flat(low) > 0.8 };
}
// level: 0 clear, 1 haze, 2 fog, 3 thick fog, 4 nothing visible (glass or lens), 5 too dark to tell
const level = (m) => m.light < 0.04 ? 5 : m.blocked ? 4 : m.contrast < THICK ? 3 : m.contrast < FOG ? 2 : m.contrast < CLEAR ? 1 : 0;

/* Red lights: small spots that are redder than what is around them, and brighter than it. */
function lamps(d, w, h) {
  const N = w * h, e = new Float32Array(N), S = new Float64Array((w + 1) * (h + 1)), SY = new Float64Array((w + 1) * (h + 1)), Y = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2], m = Math.max(g, b);
    Y[i] = Math.max(r, m); e[i] = r > 80 && g < 0.62 * r && g - b < 0.3 * (r - b) ? r - m : 0;      // red, not orange
  }
  for (let y = 0; y < h; y++) { let a = 0, c = 0; for (let x = 0; x < w; x++) { a += e[y * w + x]; c += Y[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + a; SY[(y + 1) * (w + 1) + x + 1] = SY[y * (w + 1) + x + 1] + c; } }
  const box = (T, x0, y0, x1, y1) => { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1); return (T[y1 * (w + 1) + x1] - T[y0 * (w + 1) + x1] - T[y1 * (w + 1) + x0] + T[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)); };
  const R = Math.max(6, Math.round(w / 32)), on = new Uint8Array(N), out = [], stack = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (e[i] > 40 && e[i] - box(S, x - R, y - R, x + R + 1, y + R + 1) > 32) on[i] = 1; }
  for (let i = 0; i < N; i++) if (on[i]) {
    let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, peak = 0, bright = 0; stack.push(i); on[i] = 0;
    while (stack.length) {
      const k = stack.pop(), x = k % w, y = (k / w) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); peak = Math.max(peak, e[k]); bright = Math.max(bright, Y[k]);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Z = y + b, q = Z * w + X; if (X >= 0 && Z >= 0 && X < w && Z < h && on[q]) { on[q] = 0; stack.push(q); } }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw > w / 12 || bh > w / 12 || bw > 5 * bh || bh > 4 * bw) continue;
    if (bright < 1.5 * box(SY, x0 - R, y0 - R, x1 + R + 1, y1 + R + 1)) continue;                       // a lamp shines, a red coat does not
    out.push({ x: (x0 + bw / 2) / w, y: (y0 + bh / 2) / h, r: Math.max(bw, bh) / 2 / w, s: peak });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, 8);
}
root.See = { fog, level, lamps };
})(typeof self !== 'undefined' ? self : globalThis);
