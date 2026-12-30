/* Fog Vision experiment /test1: keeps the ToonAI picture true to the camera, and finds the painted lines on the road.
   (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. Plain functions on pixel arrays, so they can be tested outside the browser. */
const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- small image tools (one number per pixel) ----------
export function luma(d) { const L = new Float32Array(d.length >> 2); for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = 0.3 * d[j] + 0.59 * d[j + 1] + 0.11 * d[j + 2]; return L; }
export function blur(a, w, h, r) {   // running box average, both ways
  const t = new Float32Array(a.length), o = new Float32Array(a.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const q = y * w; let s = 0; for (let x = -r; x <= r; x++) s += a[q + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) { t[q + x] = s / n; s += a[q + Math.min(w - 1, x + r + 1)] - a[q + Math.max(0, x - r)]; }
  }
  const s = new Float32Array(w);
  for (let y = -r; y <= r; y++) { const q = Math.min(h - 1, Math.max(0, y)) * w; for (let x = 0; x < w; x++) s[x] += t[q + x]; }
  for (let y = 0; y < h; y++) {
    const q = y * w, add = Math.min(h - 1, y + r + 1) * w, sub = Math.max(0, y - r) * w;
    for (let x = 0; x < w; x++) { o[q + x] = s[x] / n; s[x] += t[add + x] - t[sub + x]; }
  }
  return o;
}
function half(a, w, h) {
  const W = w >> 1, H = h >> 1, o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = 2 * y * w + 2 * x; o[y * W + x] = (a[p] + a[p + 1] + a[p + w] + a[p + w + 1]) / 4; }
  return { a: o, w: W, h: H };
}

/* Where is there real detail in the camera picture? 0 = only grain or plain fog, 1 = a real edge.
   A real edge points the same way over a small area; grain points everywhere. Looked at in three sizes, because a faint far car is only
   visible as a larger, soft shape. */
export function detail(L, w, h) {
  const E = new Float32Array(w * h); let lv = { a: L, w, h };
  for (let s = 0; s < 3; s++) {
    if (s) lv = half(lv.a, lv.w, lv.h);
    const W = lv.w, H = lv.h, m = blur(lv.a, W, H, 4), xx = new Float32Array(W * H), yy = new Float32Array(W * H), xy = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const p = y * W + x, gx = (lv.a[p + 1] - m[p + 1] - lv.a[p - 1] + m[p - 1]) / 2, gy = (lv.a[p + W] - m[p + W] - lv.a[p - W] + m[p - W]) / 2;
      xx[p] = gx * gx; yy[p] = gy * gy; xy[p] = gx * gy;
    }
    const A = blur(xx, W, H, 2), B = blur(yy, W, H, 2), C = blur(xy, W, H, 2), e = new Float32Array(W * H), some = [];
    for (let p = 0; p < e.length; p++) {
      const d = Math.hypot(A[p] - B[p], 2 * C[p]), t = A[p] + B[p];
      e[p] = Math.sqrt(t / 2 + d / 2) * Math.sqrt(d / (t + 1e-3)); if (p % 7 === 0) some.push(e[p]);
    }
    some.sort((a, b) => a - b);
    const floor = Math.min(1.6, Math.max([0.55, 0.42, 0.36][s], 1.6 * some[Math.floor(some.length * 0.25)])), k = 1 << s;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = Math.min(W - 1.001, Math.max(0, (x + 0.5) / k - 0.5)), fy = Math.min(H - 1.001, Math.max(0, (y + 0.5) / k - 0.5)), x0 = fx | 0, y0 = fy | 0, u = fx - x0, v = fy - y0, p = y0 * W + x0;
      const q = (e[p] * (1 - u) + e[p + 1] * u) * (1 - v) + (e[p + W] * (1 - u) + e[p + W + 1] * u) * v, g = q / floor, i = y * w + x;
      if (g > E[i]) E[i] = g;
    }
  }
  return E;
}
/* 0 = plain or grain, 1 = a real edge. On the road close by, fog hides little and the rough tar would be drawn as cracks, so there an edge
   must be stronger. Far away, where things are faint, nothing is held back. */
export function trust(E, w, h, found) {
  const S = new Float32Array(w * h), f = found && found.far, long = f ? found.lines.filter((l) => l.len > 0.2 * h) : [];
  let a = 0, b = 0; if (long.length) { const t = long.map((l) => l.m); a = Math.min(...t, -1.2) - 0.4; b = Math.max(...t, 1.2) + 0.4; }
  for (let y = 0; y < h; y++) {
    const d = f ? y - f.y : 0, near = a < b && d > 0 ? step(0.08, 0.5, d / h) : 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x; let k = 1;
      if (near) { const t = (x - f.x) / d; k += 4 * near * step(a - 0.5, a, t) * (1 - step(b, b + 0.5, t)); }
      S[i] = step(k, 2.4 * k, E[i]);
    }
  }
  return S;
}

/* Splits the picture into a soft base and fine detail without bright rims around dark things (guided filter, He et al.). */
function base(L, w, h, r, e) {
  const m = blur(L, w, h, r), q = new Float32Array(L.length), a = new Float32Array(L.length), b = new Float32Array(L.length);
  for (let i = 0; i < q.length; i++) q[i] = L[i] * L[i];
  const v = blur(q, w, h, r); for (let i = 0; i < q.length; i++) { const z = Math.max(0, v[i] - m[i] * m[i]); a[i] = z / (z + e * e); b[i] = m[i] * (1 - a[i]); }
  const A = blur(a, w, h, r), B = blur(b, w, h, r); for (let i = 0; i < q.length; i++) q[i] = A[i] * L[i] + B[i];
  return q;
}
/* What the AI gets to see: the fog thinned and the contrast raised, but only where the camera shows real detail. power: 0 none, 1 light fog, 2 dense fog; lift: extra light for the night. */
export function prepare(raw, S, w, h, power = 1, lift = 0) {
  const L = luma(raw), N = w * h, o = new Uint8ClampedArray(N * 4), b1 = base(L, w, h, Math.max(3, Math.round(w / 64)), 7), b2 = base(b1, w, h, Math.round(w / 14), 26);
  const some = []; for (let i = 0; i < N; i += 13) some.push(b2[i]); some.sort((a, b) => a - b);
  const lo = some[Math.floor(some.length * 0.02)], hi = Math.max(lo + 40, some[Math.floor(some.length * 0.98)]), mid = some[some.length >> 1];
  const z = Math.min(1, 0.45 * power), g1 = 1 + 1.3 * power, g2 = 1 + 1.1 * power, T = 62, gam = Math.max(0.5, Math.min(1.25, (mid < 70 ? 1 - 0.18 * power : 1 + 0.1 * power) - 0.25 * lift));
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    let y = b2[i]; y += (12 + (y - lo) / (hi - lo) * 208 - y) * z; y = 255 * Math.pow(Math.min(1, Math.max(0, y / 255)), gam);
    const m = b1[i] - b2[i], f = (L[i] - b1[i]) * S[i]; y += T * Math.tanh((g2 * m + g1 * f) / T);
    const c = y / (L[i] + 8) * 0.7; o[j] = y + (raw[j] - L[i]) * c; o[j + 1] = y + (raw[j + 1] - L[i]) * c; o[j + 2] = y + (raw[j + 2] - L[i]) * c; o[j + 3] = 255;
  }
  return o;
}

/* Puts the AI's drawing right again: no lines where the camera has none, no shapes the camera does not show, and the camera's own colours. */
export function correct(ai, seen, raw, S, w, h) {
  const N = w * h, A = luma(ai), I = luma(seen), R = luma(raw), r = Math.max(2, Math.round(w / 150));
  const As = blur(blur(A, w, h, r), w, h, r), Is = blur(I, w, h, r), Am = blur(A, w, h, r);
  let sx = 0, sy = 0, xx = 0, xy = 0; for (let i = 0; i < N; i += 3) { sx += I[i]; sy += A[i]; xx += I[i] * I[i]; xy += I[i] * A[i]; }
  const n = Math.ceil(N / 3), a = Math.min(1.5, Math.max(0.5, (n * xy - sx * sy) / Math.max(1, n * xx - sx * sx))), b = (sy - a * sx) / n;     // the AI's overall change of brightness is fine
  const cr = new Float32Array(N), cb = new Float32Array(N), mr = [], mb = [];
  for (let i = 0, j = 0; i < N; i++, j += 4) { const q = R[i] + 12; cr[i] = (raw[j] - R[i]) / q; cb[i] = (raw[j + 2] - R[i]) / q; if (i % 11 === 0) { mr.push(cr[i]); mb.push(cb[i]); } }
  mr.sort((p, q) => p - q); mb.sort((p, q) => p - q); const tr = 0.6 * mr[mr.length >> 1], tb = 0.6 * mb[mb.length >> 1];                        // most of the lamp colour that fog spreads over everything
  const Cr = blur(cr, w, h, 1), Cb = blur(cb, w, h, 1), o = new Uint8ClampedArray(N * 4);
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    let y = As[i] + (A[i] - As[i]) * S[i];
    const off = step(16, 38, Math.abs(Am[i] - (a * Is[i] + b))); y += (a * I[i] + b - y) * off;
    const q = Math.max(0, y) + 6, R1 = (Cr[i] - tr) * 1.15, B1 = (Cb[i] - tb) * 1.15, r1 = y + R1 * q, b1 = y + B1 * q;
    o[j] = r1; o[j + 2] = b1; o[j + 1] = (y - 0.3 * r1 - 0.11 * b1) / 0.59; o[j + 3] = 255;
  }
  return o;
}

/* Painted lines on the road, from the camera picture itself.
   1. In each row, look for a light strip with a darker, similar road on both sides.
   2. All lines painted along the road run to one far point, and get narrower towards it in step. Find that point.
   3. Keep only strips that fit. Nothing is drawn where the camera shows no paint. */
const WID = [2, 3, 4, 6, 8, 11, 15, 20, 27];
export function lines(raw, w, h) {
  const L = luma(raw); for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] += 0.8 * Math.max(0, Math.min(raw[j], raw[j + 1]) - raw[j + 2]);   // yellow paint is hardly brighter than the road, but it is yellow
  const y0 = Math.round(0.3 * h), all = [], P = new Float64Array(w + 1);
  let live = [], grain = 0, n = 0; for (let y = y0; y < h; y += 3) for (let x = 2; x < w - 2; x += 3) { const p = y * w + x; grain += Math.min(6, Math.abs(L[p] - (L[p - 1] + L[p + 1]) / 2)); n++; }
  grain = Math.max(0.7, grain / n);
  const best = new Float32Array(w), bw = new Uint8Array(w);
  for (let y = y0; y < h; y++) {
    best.fill(0); const q = y * w;
    for (let x = 0; x < w; x++) P[x + 1] = P[x] + L[q + x];
    for (const W of WID) {
      if (W > w / 14) break;
      const g = Math.max(1, W >> 2), s = Math.max(3, W), need = Math.max(1.2, 2.2 * grain / Math.sqrt(W)), z = Math.min(3, s);
      for (let x = g + s; x + W + g + s <= w; x++) {
        const m = (P[x + W] - P[x]) / W, l = (P[x - g] - P[x - g - s]) / s, r = (P[x + W + g + s] - P[x + W + g]) / s, hi = Math.max(l, r), v = m - hi;
        if (v < need || v < 0.012 * hi || hi - Math.min(l, r) > 1.1 * v + 3) continue;
        // paint ends sharply; the glow around a lamp fades slowly
        if (W > 5 && m - Math.max((P[x - g] - P[x - g - z]) / z, (P[x + W + g + z] - P[x + W + g]) / z) < 0.62 * v) continue;
        const e = v * Math.min(1, Math.sqrt(W) / 3 + 0.2) / (1 + 0.012 * hi), c = x + (W >> 1); if (e > best[c]) { best[c] = e; bw[c] = W; }
      }
    }
    const row = [];
    for (let x = 1; x < w - 1; x++) if (best[x] > 0) { let top = true; const R = Math.max(2, bw[x]); for (let k = Math.max(0, x - R); k <= Math.min(w - 1, x + R); k++) if (best[k] > best[x] || (best[k] === best[x] && k < x)) { top = false; break; } if (top) row.push({ x, y, W: bw[x], s: best[x] }); }
    row.sort((a, b) => b.s - a.s); row.length = Math.min(row.length, 14);
    // join each strip to the track it continues
    const free = new Set(row), near = [];
    for (const t of live) for (const p of row) { const g = y - t.y, e = Math.abs(p.x - t.x - t.v * g), lim = t.n < 4 ? 7 : 2 + 0.25 * Math.abs(t.v) + 0.2 * p.W; if (e <= lim && p.W < 2.2 * t.W + 1 && t.W < 2.2 * p.W + 1) near.push([e + (t.n < 4 ? 2 : 0) - 0.05 * t.n, t, p]); }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, t, p] of near) if (free.has(p) && t.y < y) { const g = y - t.y, v = (p.x - t.x) / g; t.v = t.n < 2 ? v : t.v + (v - t.v) * 0.25; t.W += (p.W - t.W) * 0.2; t.x = p.x; t.y = y; t.n++; t.hits.push(p); free.delete(p); }
    for (const p of free) { const t = { x: p.x, y, v: 0, W: p.W, n: 1, hits: [p] }; live.push(t); all.push(t); }
    live = live.filter((t) => y - t.y < (t.n > 12 ? 4 : 2));
  }
  // keep tracks that are long, straight and evenly wide
  const good = [];
  for (const t of all) {
    if (t.n < 7) continue; const a = t.hits;
    let sy = 0, sx = 0, yy = 0, xy = 0; for (const p of a) { sy += p.y; sx += p.x; yy += p.y * p.y; xy += p.x * p.y; }
    const n = a.length, D = n * yy - sy * sy; if (D < 1) continue; const m = (n * xy - sx * sy) / D, c = (sx - m * sy) / n;
    let e = 0; for (const p of a) e += (p.x - m * p.y - c) ** 2; e = Math.sqrt(e / n) / Math.hypot(1, m);
    const len = Math.hypot(1, m) * (a[n - 1].y - a[0].y), W = a.map((p) => p.W).sort((p, q) => p - q)[n >> 1];
    if (len < 0.055 * w || e > 0.9 + 0.012 * len + 0.12 * W / Math.hypot(1, m) || n < 0.6 * (a[n - 1].y - a[0].y) || Math.abs(m) > 9) continue;
    if (Math.abs(m) < 0.2 && Math.abs((a[0].x + a[n - 1].x) / 2 - w / 2) > 0.2 * w) continue;                               // a pole or a tree: a line far to the side must lean
    const lit = a.map((p) => L[p.y * w + p.x]); if (Math.max(...lit) > 240 && Math.min(...lit) < 110) continue;          // glare, not paint
    good.push({ m, c, len, W, hits: a, y: (a[0].y + a[n - 1].y) / 2, s: a.reduce((q, p) => q + Math.min(8, p.s), 0) / n });
  }
  // the far point: where most of those lines meet, each as wide as its distance from that point asks for
  const fits = (t, vx, vy) => {
    const d = t.y - vy; if (t.hits[0].y < vy - 2 || d < 0.03 * h) return 0;
    const k = t.W / d; if (k < 0.012 || k > 0.16) return 0;
    const off = Math.abs(Math.atan(t.m) - Math.atan((t.m * t.y + t.c - vx) / d)); return off > 0.09 ? 0 : (1 - off / 0.09) * t.len * (0.4 + Math.min(1, t.s / 5));
  };
  let bs = 0, vx = 0, vy = 0; const score = (x, y) => { let s = 0; for (const t of good) s += Math.sqrt(fits(t, x, y)); return s * (1 - 0.5 * Math.abs(x / w - 0.5)) * (1 - 1.2 * Math.abs(y / h - 0.47)); };
  for (let y = 0.22; y <= 0.72; y += 0.02) for (let x = 0; x <= 1.001; x += 0.025) { const s = score(x * w, y * h); if (s > bs) { bs = s; vx = x * w; vy = y * h; } }
  for (let f = 0.01; f > 0.002; f /= 2) { const cx = vx, cy = vy; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const s = score(cx + i * f * w, cy + j * f * h); if (s > bs) { bs = s; vx = cx + i * f * w; vy = cy + j * f * h; } } }
  let out = good.filter((t) => fits(t, vx, vy) > 0);
  const long = out.filter((t) => t.len > 0.28 * h);              // short streaks beside the road are grass, not paint
  if (long.length > 1) { const a = long.map((t) => Math.atan(t.m)), lo = Math.min(...a) - 0.05, hi = Math.max(...a) + 0.05; out = out.filter((t) => { const q = Math.atan(t.m); return q > lo && q < hi; }); }
  const sum = out.reduce((q, t) => q + t.len, 0), dirs = out.map((t) => Math.atan(t.m)), wide = dirs.length ? Math.max(...dirs) - Math.min(...dirs) : 0;
  // one short line proves nothing: ask for one long line, or for two that meet
  if (!out.length || !(out.some((t) => t.len > 0.28 * h && t.hits[t.hits.length - 1].y > 0.62 * h) || (sum > 0.3 * h && wide > 0.12))) return { lines: [], far: null };
  for (const t of out) {
    // yellow or white? Compare with the road right beside it, because lamps and fog tint everything
    const tone = (x, y) => { const z = (y * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4, r = raw[z], g = raw[z + 1], b = raw[z + 2]; return (0.5 * (r + g) - b) / (r + g + b + 20); };
    let q = 0; for (const p of t.hits) q += tone(p.x, p.y) - (tone(p.x - 1.5 * p.W - 2, p.y) + tone(p.x + 1.5 * p.W + 2, p.y)) / 2; t.warm = q / t.hits.length; t.k = t.W / (t.y - vy);
  }
  return { lines: out, far: { x: vx, y: vy } };
}

/* How much paint each pixel shows: 0 to 1. Gaps of a few rows are closed; a dashed line stays dashed. */
export function paint(found, w, h) {
  const M = new Float32Array(w * h);
  for (const l of found.lines) { const X = l.hits.map((p, i, a) => { let q = 0, n = 0; for (let k = Math.max(0, i - 4); k <= Math.min(a.length - 1, i + 4); k++) { q += a[k].x - l.m * (a[k].y - p.y); n++; } return q / n + 0.5; });   // smooth, but free to bend
   for (let i = 0; i < l.hits.length; i++) {
    const p = l.hits[i], q = l.hits[Math.min(l.hits.length - 1, i + 1)], gap = q.y - p.y, end = gap <= 4 ? Math.max(1, gap) : 1;
    for (let k = 0; k < end; k++) {
      const u = k / Math.max(1, gap), c = X[i] + (X[Math.min(X.length - 1, i + 1)] - X[i]) * (gap <= 4 ? u : 0), half = Math.max(0.9, 0.5 * l.k * (p.y + k - found.far.y)), y = p.y + k;
      for (let x = Math.max(0, Math.floor(c - half - 1)); x <= Math.min(w - 1, Math.ceil(c + half + 1)); x++) M[y * w + x] = Math.max(M[y * w + x], Math.min(1, Math.max(0, half + 1 - Math.abs(x + 0.5 - c))));
    }
  } }
  return M;
}

/* The found lines as a see-through layer: white stays white, yellow becomes clear yellow, and the road beside them gets a little darker. */
export function layer(found, M, w, h) {
  const o = new Uint8ClampedArray(w * h * 4), ring = blur(M, w, h, Math.max(2, Math.round(w / 170))), warm = new Uint8Array(w * h);
  for (const l of found.lines) if (l.warm > 0.02) for (const p of l.hits) for (let y = p.y; y < Math.min(h, p.y + 4); y++) { const e = Math.max(2, l.k * (p.y - found.far.y)); for (let x = Math.max(0, Math.floor(p.x - e - 2)); x <= Math.min(w - 1, p.x + e + 2); x++) warm[y * w + x] = 1; }
  for (let i = 0, j = 0; i < M.length; i++, j += 4) {
    const m = 0.92 * M[i], k = 0.45 * Math.min(1, 2.2 * ring[i]) * (1 - M[i]), a = m + k; if (a <= 0) continue;
    const c = warm[i] ? [255, 205, 40] : [255, 255, 255]; o[j] = c[0] * m / a; o[j + 1] = c[1] * m / a; o[j + 2] = c[2] * m / a; o[j + 3] = 255 * a;
  }
  return o;
}

/* Red lights at night: a strong lamp is burnt out to nearly white in the middle, with a red ring of glow on all sides. Red paint, leaves
   and signs do not look like that. By day the two cannot be told apart, so nothing is marked. */
export function reds(raw, w, h) {
  const L = luma(raw), v = blur(L, w, h, 1), s = Math.max(2, Math.round(w / 128)), out = [], keep = []; let all = 0;
  for (let i = 0; i < L.length; i += 7) all += L[i]; if (all / L.length * 7 > 100) return [];
  const DIR = [...Array(16)].map((_, q) => [Math.cos(q * Math.PI / 8), Math.sin(q * Math.PI / 8)]);
  for (let y = s; y < h - s; y++) for (let x = s; x < w - s; x++) {
    const i = y * w + x, c = v[i]; if (c < 75) continue;
    let top = true, hot = 0; for (let b = -s; b <= s && top; b++) for (let a = -s; a <= s; a++) { const q = i + b * w + a; if (v[q] > c || (v[q] === c && q < i)) { top = false; break; } }
    if (!top) continue;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) hot = Math.max(hot, raw[(i + b * w + a) * 4]); if (hot < 215) continue;
    let n = 0, red = 0, sum = 0, ex = 0;                                       // walk around the spot at two distances
    for (const d of [1.7 * s, 2.6 * s]) for (const [cx, cy] of DIR) {
      const X = Math.round(x + d * cx), Y = Math.round(y + d * cy); if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const j = (Y * w + X) * 4, r = raw[j], g = raw[j + 1], b = raw[j + 2], m = Math.max(g, b); n++; sum += v[Y * w + X];
      if (r > 60 && r > 1.4 * m && r - m > 28 && g - b < 0.16 * r) { red++; ex += r - m; }
    }
    if (red < 0.6 * n || c < 1.45 * sum / n) continue;
    out.push({ x: (x + 0.5) / w, y: (y + 0.5) / h, r: s / w, s: ex / n + c });
  }
  out.sort((a, b) => b.s - a.s);
  for (const p of out) if (keep.length < 8 && !keep.some((q) => Math.hypot(p.x - q.x, (p.y - q.y) * h / w) < 0.03)) keep.push(p);
  return keep;
}
