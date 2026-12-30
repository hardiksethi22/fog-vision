/* Fog Vision experiment /test1: the slow work, away from the page, so that the camera stays smooth.
   Camera picture -> find road lines and red lights -> fog filter made for the AI -> Hayao model -> put right against the camera.
   (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. The model and the runtime have their own licences. */
import * as Road from './road.js';
import '../test/see.js';      // red-light finder, shared with /test
let ort, session, model, ep, before = null, seen = [];
const say = (m, t) => self.postMessage(m, t || []);

async function open(kind) {
  if (session) { try { await session.release(); } catch (e) {} session = null; }
  ort = await import(kind === 'webgpu' ? './vendor/ort.webgpu.bundle.min.mjs' : './vendor/ort.wasm.bundle.min.mjs');
  ort.env.wasm.wasmPaths = new URL('./vendor/', self.location.href).href;
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  session = await ort.InferenceSession.create(model.slice(0), { executionProviders: [kind] });
  ep = kind;
}
async function start(kind) {
  if (!model) {
    const r = await fetch('./vendor/hayao_36.onnx'); if (!r.ok) throw new Error('download failed (' + r.status + ')');
    model = new Uint8Array(await r.arrayBuffer());
  }
  if (kind === 'webgpu') { let a = null; try { a = navigator.gpu && await navigator.gpu.requestAdapter(); } catch (e) {} if (!a) kind = 'wasm'; }
  try { await open(kind); } catch (e) { if (kind === 'wasm') throw e; await open('wasm'); }
}

const cans = {};
function pixels(bmp, size, to, name) {
  const k = size / Math.max(bmp.width, bmp.height), fit = (v) => Math.max(64, Math.round(v * k / to) * to), w = fit(bmp.width), h = fit(bmp.height);
  const c = cans[name] || (cans[name] = new OffscreenCanvas(w, h)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}
// A video line must be there in two pictures in a row; a photo has only one.
function steady(f, w, h, still) {
  const now = f.lines.map((l) => ({ m: l.m, x: (l.m * l.y + l.c) / w, y: l.y / h })), old = before; before = now;
  if (still) return f;
  if (!old) return { lines: [], far: f.far };
  const same = (a, b) => Math.abs(Math.atan(a.m) - Math.atan(b.m)) < 0.12 && Math.abs(a.x - (b.x + b.m * (a.y - b.y) * h / w)) < 0.05;
  return { lines: f.lines.filter((l, i) => old.some((o) => same(now[i], o))), far: f.far };
}
const scaled = (f, k) => ({ far: f.far && { x: f.far.x * k, y: f.far.y * k }, lines: f.lines.map((l) => ({ m: l.m, len: l.len * k })) });

// Pictures go in and out as numbers from -1 to 1, as in the author's own script.
async function toon(d, w, h) {
  const x = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < x.length; i += 3, j += 4) { x[i] = d[j] / 127.5 - 1; x[i + 1] = d[j + 1] / 127.5 - 1; x[i + 2] = d[j + 2] / 127.5 - 1; }
  const input = new ort.Tensor('float32', x, [1, h, w, 3]), res = await session.run({ [session.inputNames[0]]: input }), out = res[session.outputNames[0]], y = await out.getData();
  const o = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, j = 0; i < y.length; i += 3, j += 4) { o[j] = (y[i] + 1) * 127.5; o[j + 1] = (y[i + 1] + 1) * 127.5; o[j + 2] = (y[i + 2] + 1) * 127.5; o[j + 3] = 255; }
  out.dispose(); input.dispose();
  return o;
}
async function work(q) {
  const a = { id: q.id, ep, size: q.size }, big = pixels(q.bmp, 512, 1, 'road'), W = big.width, H = big.height, t0 = performance.now();
  let f = { lines: [], far: null };
  if (q.road || q.toon) f = steady(Road.lines(big.data, W, H), W, H, q.still); else before = null;
  if (q.road && f.lines.length) { a.road = new ImageData(Road.layer(f, Road.paint(f, W, H), W, H), W, H); a.lines = f.lines.length; }
  if (q.red) {
    const l = self.See.lamps(big.data, W, H); seen.push(l); if (seen.length > 3) seen.shift();
    const near = (p, r) => Math.hypot(p.x - r.x, p.y - r.y) < 0.04;
    a.red = q.still ? l : l.filter((p) => seen.filter((s) => s.some((r) => near(p, r))).length >= 2);
  } else seen = [];
  a.findMs = performance.now() - t0;
  if (q.toon && session) {
    const m = pixels(q.bmp, q.size, 8, 'toon'), w = m.width, h = m.height, raw = m.data;
    const S = Road.trust(Road.detail(Road.luma(raw), w, h), w, h, scaled(f, w / W)), input = Road.prepare(raw, S, w, h, q.power, q.lift);
    a.toon = new ImageData(Road.correct(await toon(input, w, h), input, raw, S, w, h), w, h);
  }
  return a;
}
self.onmessage = async (m) => {
  const q = m.data;
  try {
    if (q.reset) { before = null; seen = []; return; }
    if (q.open) { await start(q.open); say({ ready: ep }); return; }
    const t = performance.now(), a = await work(q); q.bmp.close(); a.ms = performance.now() - t;
    say(a, [a.toon, a.road].filter(Boolean).map((i) => i.data.buffer));
  } catch (e) {
    if (q.bmp) q.bmp.close();
    say({ error: String(e && e.message || e).slice(0, 160), id: q.id, ai: !!(q.open || q.toon) });
  }
};
