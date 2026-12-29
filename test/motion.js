/* Fog Vision experiments: RedMode motion engine. (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE.
 *
 * Finds things that move on their own while the camera itself may be moving.
 *   1. normalise local contrast, so faint fog detail counts as much as strong detail
 *   2. track corner points from an earlier frame to this one (pyramidal Lucas-Kanade, checked backwards)
 *   3. explain as much motion as possible by our own movement: small camera rotation, plus points
 *      streaming away from one spot (the focus of expansion, FOE) as we drive forward
 *   4. what does not fit is a candidate; group candidates, and show a group only if it persists
 *   5. camera (nearly) still: also difference the aligned frames, which catches blurry lights
 * Runs in a Web Worker, or in Node for tests. No dependencies.
 */
(function (root) {
'use strict';

function Engine(opt) {
  this.o = Object.assign({ sens: 0.5, baseline: 0.13 }, opt || {});
  this.hist = []; this.tracks = []; this.nextId = 1; this.W = 0; this.H = 0; this.last = null;
}

// ---- image helpers ------------------------------------------------------------------------------
function boxBlur(src, w, h, r) {            // clamped box mean, separable running sums
  const t = new Float32Array(w * h), d = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w; let s = src[o] * (r + 1); for (let i = 1; i <= r; i++) s += src[o + Math.min(i, w - 1)];
    for (let x = 0; x < w; x++) { t[o + x] = s / n; s += src[o + Math.min(x + r + 1, w - 1)] - src[o + Math.max(x - r, 0)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = t[x] * (r + 1); for (let i = 1; i <= r; i++) s += t[Math.min(i, h - 1) * w + x];
    for (let y = 0; y < h; y++) { d[y * w + x] = s / n; s += t[Math.min(y + r + 1, h - 1) * w + x] - t[Math.max(y - r, 0) * w + x]; }
  }
  return d;
}
function smooth(src, w, h) {                // 1-2-1 in both directions
  const t = new Float32Array(w * h), d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, o = y * w; x < w; x++) t[o + x] = (src[o + Math.max(x - 1, 0)] + 2 * src[o + x] + src[o + Math.min(x + 1, w - 1)]) / 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = (t[Math.max(y - 1, 0) * w + x] + 2 * t[y * w + x] + t[Math.min(y + 1, h - 1) * w + x]) / 4;
  return d;
}
function grain(g, w, h) {                    // sensor noise estimate (std) from the quietest detail
  const H = new Uint32Array(512); let n = 0;
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = y * w + x; // mask that ignores edges and gradients (Immerkaer 1996); its response to unit noise is 6
    const v = Math.abs(g[i - w - 1] + g[i - w + 1] + g[i + w - 1] + g[i + w + 1] - 2 * (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) + 4 * g[i]);
    H[Math.min(511, v)]++; n++;
  }
  let c = 0, k = 0; while (k < 511 && c + H[k] < n / 2) c += H[k++];
  return (k + (n / 2 - c) / Math.max(1, H[k])) / (0.6745 * 6);
}
function normalise(g, w, h) {
  const floor = 2 + 2.2 * grain(g, w, h);
  const rr = Math.round(w / 27);               // (I - local mean) / (local deviation + floor), clamped
  const a = smooth(g, w, h), m = boxBlur(a, w, h, rr), q = new Float32Array(w * h);
  for (let i = 0; i < q.length; i++) q[i] = Math.abs(a[i] - m[i]);
  const s = boxBlur(q, w, h, rr);
  for (let i = 0; i < q.length; i++) { const v = (a[i] - m[i]) / (s[i] + floor); q[i] = 20 * (v > 4 ? 4 : v < -4 ? -4 : v); }
  return q;
}
function half(src, w, h) {
  const W = w >> 1, H = h >> 1, d = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = 2 * y * w + 2 * x; d[y * W + x] = (src[o] + src[o + 1] + src[o + w] + src[o + w + 1]) / 4; }
  return { d, w: W, h: H };
}
function pyramid(n, w, h) {
  const p = [{ d: n, w, h }];
  for (let l = 1; l < 4; l++) { const q = p[l - 1]; p.push(half(smooth(q.d, q.w, q.h), q.w, q.h)); }
  return p;
}
function corners(img, w, h) {               // strongest corner in each cell
  const C = Math.max(9, Math.round(w / 38)), out = [], gx = new Float32Array(w * h), gy = new Float32Array(w * h), xy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, a = (img[i + 1] - img[i - 1]) / 2, b = (img[i + w] - img[i - w]) / 2;
    gx[i] = a * a; gy[i] = b * b; xy[i] = a * b;
  }
  const A = boxBlur(gx, w, h, 2), B = boxBlur(gy, w, h, 2), X = boxBlur(xy, w, h, 2);
  for (let cy = 6; cy + C <= h - 6; cy += C) for (let cx = 6; cx + C <= w - 6; cx += C) {
    let best = 0, bi = -1;
    for (let y = cy; y < cy + C; y++) for (let x = cx; x < cx + C; x++) {
      const i = y * w + x, d = A[i] - B[i], e = (A[i] + B[i] - Math.sqrt(d * d + 4 * X[i] * X[i])) / 2;
      if (e > best) { best = e; bi = i; }
    }
    if (best > 7) out.push([bi % w, (bi / w) | 0, best]);
  }
  return out;
}

// ---- pyramidal Lucas-Kanade for one point -------------------------------------------------------
const R = 5, N = 2 * R + 1, T = new Float32Array(N * N), GX = new Float32Array(N * N), GY = new Float32Array(N * N);
function samp(d, w, x, y) {
  const x0 = x | 0, y0 = y | 0, a = x - x0, b = y - y0, o = y0 * w + x0;
  return (1 - b) * ((1 - a) * d[o] + a * d[o + 1]) + b * ((1 - a) * d[o + w] + a * d[o + w + 1]);
}
function lk(P, Q, x, y, gu, gv) {
  let u = gu / (1 << (P.length - 1)), v = gv / (1 << (P.length - 1));
  for (let l = P.length - 1; l >= 0; l--) {
    const p = P[l], q = Q[l], s = 1 << l, w = p.w, h = p.h, px = (x + 0.5) / s - 0.5, py = (y + 0.5) / s - 0.5, m = R + 2;
    if (px < m || py < m || px > w - m - 1 || py > h - m - 1) { if (l === 0) return null; u *= 2; v *= 2; continue; }
    let a = 0, b = 0, c = 0;
    for (let j = -R, k = 0; j <= R; j++) for (let i = -R; i <= R; i++, k++) {
      T[k] = samp(p.d, w, px + i, py + j);
      const ix = GX[k] = (samp(p.d, w, px + i + 1, py + j) - samp(p.d, w, px + i - 1, py + j)) / 2;
      const iy = GY[k] = (samp(p.d, w, px + i, py + j + 1) - samp(p.d, w, px + i, py + j - 1)) / 2;
      a += ix * ix; b += ix * iy; c += iy * iy;
    }
    const D = a * c - b * b;
    if (D > 1e-3 * (a + c) * (a + c) + 1e-3) {
      for (let it = 0; it < 8; it++) {
        const qx = px + u, qy = py + v;
        if (qx < m || qy < m || qx > w - m - 1 || qy > h - m - 1) return null;
        let e = 0, f = 0;
        for (let j = -R, k = 0; j <= R; j++) for (let i = -R; i <= R; i++, k++) {
          const t = T[k] - samp(q.d, w, qx + i, qy + j); e += t * GX[k]; f += t * GY[k];
        }
        const du = (c * e - b * f) / D, dv = (a * f - b * e) / D; u += du; v += dv;
        if (du * du + dv * dv < 4e-4) break;
      }
    } else if (l === 0) return null;
    if (l) { u *= 2; v *= 2; }
  }
  // normalised correlation of the matched patches: real detail repeats, camera grain does not
  const q = Q[0], qx = x + u, qy = y + v; let a = 0, b = 0, c = 0, d = 0, e = 0;
  for (let j = -R, k = 0; j <= R; j++) for (let i = -R; i <= R; i++, k++) { const g = samp(q.d, q.w, qx + i, qy + j); a += T[k]; b += g; c += T[k] * T[k]; d += g * g; e += T[k] * g; }
  const n = N * N; return [u, v, (e - a * b / n) / Math.sqrt(Math.max((c - a * a / n) * (d - b * b / n), 1e-9))];
}

// ---- our own motion -----------------------------------------------------------------------------
// Image coordinates are centred and divided by the width. Camera rotation (r0 yaw, r1 pitch, r2 roll)
// moves every point in a way that does not depend on distance; driving forward moves static points
// straight away from the FOE e. So after removing rotation, the part of a static point's motion that
// is perpendicular to (point - e) should be zero.
const F = 0.85;                              // assumed focal length / image width (about 61 degrees wide)
function rot(r, x, y) { return [r[0] * (1 + x * x / (F * F)) + r[1] * x * y / (F * F) - r[2] * y, r[0] * x * y / (F * F) + r[1] * (1 + y * y / (F * F)) + r[2] * x]; }
function solve3(M, b) {
  const A = [[...M[0], b[0]], [...M[1], b[1]], [...M[2], b[2]]];
  for (let i = 0; i < 3; i++) {
    let p = i; for (let j = i + 1; j < 3; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
    if (Math.abs(A[p][i]) < 1e-12) return null; [A[i], A[p]] = [A[p], A[i]];
    for (let j = 0; j < 3; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k < 4; k++) A[j][k] -= f * A[i][k]; }
  }
  return [A[0][3] / A[0][0], A[1][3] / A[1][1], A[2][3] / A[2][2]];
}
function median(a) { if (!a.length) return 0; const b = Float64Array.from(a).sort(); return b[b.length >> 1]; }
function fitRot(P, ex, ey, r0, s) {          // robust linear least squares for rotation with the FOE fixed
  let r = r0;
  for (let it = 0; it < 5; it++) {
    const M = [[1e-6, 0, 0], [0, 1e-6, 0], [0, 0, 1e-3]], b = [0, 0, 0];   // a little damping, more on roll
    for (const p of P) {
      let dx = p.x - ex, dy = p.y - ey; const n = Math.hypot(dx, dy) + 0.03; dx /= n; dy /= n;
      const x = p.x, y = p.y, k = 1 / (F * F);
      const c = [-(dy * (1 + x * x * k) - dx * x * y * k), -(dy * x * y * k - dx * (1 + y * y * k)), dy * y + dx * x].map((v) => -v);
      // residual = cross(d - rot, dir) = (u dy - v dx) - c . r
      const t = p.u * dy - p.v * dx, e = t - (c[0] * r[0] + c[1] * r[1] + c[2] * r[2]), q = e / (3 * s);
      if (it && Math.abs(q) > 1) continue;
      const w = it ? (1 - q * q) * (1 - q * q) : 1 / (1 + Math.abs(q));
      for (let i = 0; i < 3; i++) { b[i] += w * c[i] * t; for (let j = 0; j < 3; j++) M[i][j] += w * c[i] * c[j]; }
    }
    const z = solve3(M, b); if (!z) break; r = z;
  }
  let cost = 0;
  for (const p of P) {
    const m = rot(r, p.x, p.y), a = p.u - m[0], b = p.v - m[1], dx = p.x - ex, dy = p.y - ey, n = Math.hypot(dx, dy) + 0.03;
    const e = (a * dy - b * dx) / n / (3 * s), back = Math.max(0, -(a * dx + b * dy) / n) / (3 * s);   // static points never move inwards
    cost += Math.min(1, e * e) + 0.5 * Math.min(1, back * back);
  }
  return { ex, ey, r, cost: cost / P.length };
}
function fitEgo(P, prev, s) {
  const start = prev || { ex: 0, ey: -0.02 }, mid = [median(P.map((p) => p.u)), median(P.map((p) => p.v)), 0];
  const S = P.length > 220 ? P.filter((_, i) => i % Math.ceil(P.length / 220) === 0) : P;
  let best = null;
  const tryAt = (ex, ey) => {
    if (Math.abs(ex) > 0.45 || Math.abs(ey) > 0.25) return;
    const m = fitRot(S, ex, ey, mid, s), dx = ex - start.ex, dy = ey - start.ey;
    m.cost += (prev ? 0.6 : 0.15) * (dx * dx + dy * dy);         // the FOE changes slowly
    if (!best || m.cost < best.cost) best = m;
  };
  for (const dy of [-0.08, 0, 0.08]) for (const dx of [-0.24, -0.12, 0, 0.12, 0.24]) tryAt(start.ex + dx, start.ey + dy);
  for (const st of [0.05, 0.02, 0.008]) { const c = best; for (const a of [-st, 0, st]) for (const b of [-st, 0, st]) if (a || b) tryAt(c.ex + a, c.ey + b); }
  return fitRot(P, best.ex, best.ey, best.r, s);
}

// ---- main step ----------------------------------------------------------------------------------
// gray: Uint8 luminance w*h, t: seconds. Returns { state, boxes, points, ... } in 0..1 image coordinates.
Engine.prototype.step = function (gray, w, h, t) {
  if (w !== this.W || h !== this.H || (this.last !== null && (t < this.last || t - this.last > 1))) { this.hist = []; this.tracks = []; this.W = w; this.H = h; this.ego = null; this.noise = null; }
  this.last = t;
  const n = normalise(gray, w, h), cur = { t, n, P: pyramid(n, w, h), c: null };
  let ref = null;                                              // the newest frame at least `baseline` old
  for (const f of this.hist) if (t - f.t >= this.o.baseline - 0.004) ref = f;
  this.hist.push(cur); while (this.hist.length > 2 && t - this.hist[1].t > this.o.baseline + 0.1) this.hist.shift();
  const res = { state: 'warming up', boxes: [], points: [], n: 0 };
  if (!ref) return res;
  const dt = t - ref.t;
  if (!ref.c) ref.c = corners(ref.n, w, h);

  // 2. track, forward then backward
  const P = [];
  for (const c of ref.c) {
    const x = c[0], y = c[1], pr = this.ego && this.ego.k ? predict(this.ego, x, y, w, h, dt) : [0, 0];
    const f = lk(ref.P, cur.P, x, y, pr[0], pr[1]); if (!f || f[2] < 0.85 || Math.hypot(f[0], f[1]) > w * 0.2) continue;
    const b = lk(cur.P, ref.P, x + f[0], y + f[1], -f[0], -f[1]); if (!b || Math.hypot(f[0] + b[0], f[1] + b[1]) > 0.5) continue;
    P.push({ x: (x - w / 2) / w, y: (y - h / 2) / w, u: f[0] / w, v: f[1] / w });
  }
  res.n = P.length;
  if (P.length < 14) { res.state = 'too little detail'; this.update([], t); res.boxes = this.visible(t); return res; }

  // 3. own motion
  const s0 = 0.35 / w, ego = fitEgo(P, this.ego, s0), px = [];
  for (const p of P) {
    const m = rot(ego.r, p.x, p.y), a = p.u - m[0], b = p.v - m[1], dx = p.x - ego.ex, dy = p.y - ego.ey, d = Math.hypot(dx, dy) + 1e-4;
    p.a = a; p.b = b; p.d = d; p.side = (a * dy - b * dx) / d; p.out = (a * dx + b * dy) / d; p.k = p.out / d;
  }
  const noise = Math.max(0.12 / w, 1.48 * median(P.map((p) => Math.abs(p.side))));
  this.noise = this.noise ? 0.7 * this.noise + 0.3 * noise : noise;
  const kAll = median(P.filter((p) => p.d > 0.08).map((p) => p.k)), outMed = median(P.map((p) => p.out)) * w;
  const drift = median(P.map((p) => Math.hypot(p.a, p.b))) * w;                     // px left after removing rotation
  this.drive = this.drive === undefined ? drift : 0.8 * this.drive + 0.2 * drift;
  const moving = this.drive > 0.35;
  // road plane: a static point on the road at height y below the horizon grows at rate k = g * (y - ey)
  const road = P.filter((p) => p.y - ego.ey > 0.05 && Math.abs(p.x - ego.ex) < 0.12 + 1.2 * (p.y - ego.ey) && p.k > 0).map((p) => p.k / (p.y - ego.ey));
  if (moving && road.length >= 6) { const g = median(road) / dt; this.ground = this.ground ? 0.85 * this.ground + 0.15 * g : g; } else if (!moving) this.ground = null;
  this.ego = { ex: this.ego ? 0.7 * this.ego.ex + 0.3 * ego.ex : ego.ex, ey: this.ego ? 0.7 * this.ego.ey + 0.3 * ego.ey : ego.ey, r: ego.r.map((v) => v / dt), k: kAll / dt };
  res.state = moving ? 'driving' : 'camera still'; res.foe = [ego.ex + 0.5, ego.ey * w / h + 0.5]; res.drift = drift; res.fit = ego.cost;
  if (ego.cost > 0.55) { res.state = 'motion too complex'; this.update([], t); res.boxes = this.visible(t); return res; }

  // 4. what does not fit. Each point gives weak evidence; a group of neighbours must agree.
  const z = 1 - this.o.sens, nz = this.noise, S = Math.max((0.45 + 0.7 * z) / w, (2.4 + 2.4 * z) * nz), cand = [], G = moving && this.ground ? this.ground * dt : 0;
  for (const p of P) {
    p.kind = 0; p.want = 0;
    if (!moving) { if (Math.hypot(p.a, p.b) > S) p.kind = 1; }
    else {
      const below = p.y - ego.ey, tol = S + 0.08 * Math.abs(p.out);        // 8%: lens and focal-length error at large motion
      if (Math.abs(p.side) > tol || p.out < -tol) p.kind = 1;              // sideways, or shrinking: nothing static does that
      else if (G && below > 0.025 && below < 0.32) {
        p.want = G * below * p.d;                                          // least outward motion of anything static at this height
        if (p.want > 2.5 * nz && p.out < 0.4 * p.want) p.kind = 2;         // keeps pace with us: a vehicle ahead
      }
    }
    if (p.kind) cand.push(p);
  }
  const found = [];
  for (const g of cluster(cand, 0.045)) {
    if (g.length < 3) continue;
    const kind = g[0].kind; let agree = g;
    if (kind === 1) {
      const mu = median(g.map((p) => p.a)), mv = median(g.map((p) => p.b));
      agree = g.filter((p) => Math.hypot(p.a - mu, p.b - mv) < S + 0.5 * Math.hypot(mu, mv));
      const mean = Math.hypot(agree.reduce((q, p) => q + p.a, 0), agree.reduce((q, p) => q + p.b, 0)) / agree.length;
      if (mean * Math.sqrt(agree.length) < (6 + 5 * z) * nz) continue;
    } else {
      let c = 0, e = 0; for (const p of g) { c += (p.want - p.out) * p.want; e += p.want * p.want; }
      if (g.length < 4 || c / Math.sqrt(e) < (10 + 8 * z) * nz) continue;
    }
    if (agree.length < 3 || agree.length < 0.6 * g.length) continue;
    let X0 = 9, X1 = -9, Y0 = 9, Y1 = -9; for (const p of agree) { X0 = Math.min(X0, p.x + p.u); X1 = Math.max(X1, p.x + p.u); Y0 = Math.min(Y0, p.y + p.v); Y1 = Math.max(Y1, p.y + p.v); }
    // mostly static surroundings inside the box mean it is not one solid object
    const inside = P.filter((p) => p.x + p.u >= X0 && p.x + p.u <= X1 && p.y + p.v >= Y0 && p.y + p.v <= Y1);
    if (agree.length < 0.5 * inside.length || X1 - X0 > 0.6) continue;
    if (kind === 2) Y0 = Math.min(Y0, Y1 - 0.75 * (X1 - X0));    // only the part below the horizon can be tested; show the whole vehicle
    const pad = 5 / w; found.push(box(X0 - pad, Y0 - pad, X1 + pad, Y1 + pad, kind, agree.length, w, h));
  }
  // 5. still camera: aligned frame difference
  if (!moving) for (const b of this.diff(ref, cur, ego.r, w, h)) if (!found.some((f) => overlap(f, b) > 0.2)) found.push(b);
  if (found.length > (moving ? 12 : 24)) { res.state = 'motion too complex'; found.length = 0; }
  this.update(found, t);
  res.boxes = this.visible(t);
  if (this.o.debug) res.points = P.map((p) => [p.x + 0.5, p.y * w / h + 0.5, p.u, p.v * w / h, p.kind]);
  return res;
};
function predict(e, x, y, w, h, dt) {
  const X = (x - w / 2) / w, Y = (y - h / 2) / w, m = rot(e.r, X, Y); return [m[0] * dt * w, m[1] * dt * w];
}
function box(x0, y0, x1, y1, kind, n, w, h) { return { x: x0 + 0.5, y: y0 * w / h + 0.5, w: x1 - x0, h: (y1 - y0) * w / h, kind, n }; }
function overlap(a, b) {
  const iw = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), ih = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return iw > 0 && ih > 0 ? iw * ih / Math.min(a.w * a.h, b.w * b.h) : 0;
}
function cluster(pts, r) {
  const seen = new Set(), out = [];
  for (let i = 0; i < pts.length; i++) {
    if (seen.has(i)) continue; seen.add(i); const q = [i], g = [];
    while (q.length) {
      const a = pts[q.pop()]; g.push(a);
      for (let j = 0; j < pts.length; j++) if (!seen.has(j)) {
        const b = pts[j]; if (b.kind !== a.kind || Math.hypot(a.x - b.x, a.y - b.y) > r) continue;
        if (a.kind === 1 && Math.hypot(a.a - b.a, a.b - b.b) > 0.003 + 0.5 * Math.hypot(a.a, a.b)) continue;
        seen.add(j); q.push(j);
      }
    }
    out.push(g);
  }
  return out;
}
Engine.prototype.diff = function (ref, cur, r, w, h) {
  const d = new Float32Array(w * h), out = [];
  for (let y = 8; y < h - 8; y++) for (let x = 8; x < w - 8; x++) {
    const m = rot(r, (x - w / 2) / w, (y - h / 2) / w), X = x - m[0] * w, Y = y - m[1] * w;
    if (X < 2 || Y < 2 || X > w - 3 || Y > h - 3) continue;
    d[y * w + x] = Math.abs(cur.n[y * w + x] - samp(ref.n, w, X, Y));
  }
  const b = boxBlur(d, w, h, 3), T0 = 11 + 12 * (1 - this.o.sens), lab = new Uint8Array(w * h);
  let total = 0; for (let i = 0; i < b.length; i++) if (b[i] > T0) total++;
  if (total > 0.25 * w * h) return out;                         // whole picture changed: exposure or light flicker
  for (let i = 0; i < b.length; i++) if (b[i] > T0 && !lab[i]) {
    const q = [i]; lab[i] = 1; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (q.length) {
      const j = q.pop(), x = j % w, y = (j / w) | 0; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < b.length && !lab[k] && b[k] > T0) { lab[k] = 1; q.push(k); }
    }
    if (n >= 45) out.push({ x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h, kind: 1, n });
  }
  return out.sort((a, c) => c.n - a.n).slice(0, 8);
};

// ---- persistence: a box appears after repeated evidence and lingers briefly ----------------------
Engine.prototype.update = function (found, t) {
  const used = new Set();
  for (const k of this.tracks) {
    let best = -1, bs = 0;
    found.forEach((f, i) => {
      if (used.has(i)) return; const px = k.x + k.vx * (t - k.t), py = k.y + k.vy * (t - k.t);
      const near = 1 - Math.hypot(px + k.w / 2 - f.x - f.w / 2, py + k.h / 2 - f.y - f.h / 2) / (0.05 + 0.6 * Math.max(k.w, f.w, k.h, f.h)), s = Math.max(near, 0) + overlap({ x: px, y: py, w: k.w, h: k.h }, f);
      if (s > bs) { bs = s; best = i; }
    });
    if (best >= 0 && bs > 0.25) {
      const f = found[best], dt = Math.max(t - k.t, 0.02), a = 0.5; used.add(best);
      const nx = k.x + a * (f.x - k.x), ny = k.y + a * (f.y - k.y); k.vx = 0.7 * k.vx + 0.3 * (nx - k.x) / dt; k.vy = 0.7 * k.vy + 0.3 * (ny - k.y) / dt;
      k.x = nx; k.y = ny; k.w += a * (f.w - k.w); k.h += a * (f.h - k.h); k.t = t; k.score = Math.min(k.score + 1, 8); k.kind = f.kind;
    } else k.score -= 0.5;
  }
  found.forEach((f, i) => { if (!used.has(i)) this.tracks.push({ id: this.nextId++, x: f.x, y: f.y, w: f.w, h: f.h, vx: 0, vy: 0, kind: f.kind, t, born: t, score: 1 }); });
  const need = this.need(); for (const k of this.tracks) if (k.score >= need) k.on = true;
  this.tracks = this.tracks.filter((k) => k.score > 0 && t - k.t < 0.6);
};
Engine.prototype.need = function () { return 3 + Math.round(2 * (1 - this.o.sens)); };
Engine.prototype.visible = function () { return this.tracks.filter((k) => k.on).map((k) => ({ id: k.id, x: k.x, y: k.y, w: k.w, h: k.h, kind: k.kind, age: k.score })); };

const api = { Engine };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
  let e = new Engine();
  root.onmessage = (m) => {
    const d = m.data;
    if (d.opt) { Object.assign(e.o, d.opt); return; }
    if (d.reset) { e = new Engine(e.o); return; }
    const t0 = performance.now(), r = e.step(new Uint8Array(d.gray), d.w, d.h, d.t);
    r.ms = performance.now() - t0; r.gen = d.gen; r.t = d.t; root.postMessage(r);
  };
} else root.FogMotion = api;
})(typeof self !== 'undefined' ? self : this);
