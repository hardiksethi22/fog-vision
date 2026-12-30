/* Fog Vision experiment /test1: the slow work, away from the page, so that the camera stays smooth.
   Camera picture -> find road lines and red lights -> fog filter made for the AI -> Hayao model -> put right against the camera.
   (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. The model and the runtime have their own licences. */
import * as Road from './road.js';
let ort, session, model, ep, before = null, seen = [];
const say = (m, t) => self.postMessage(m, t || []);

// The two big files come from the free jsDelivr service to save our own bandwidth; our own copy is the backup.
// Each file has a fixed fingerprint (SHA-256): a changed or damaged file is never used.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const FILES = {
  webgpu: { cdn: ORT + 'ort-wasm-simd-threaded.asyncify.wasm', own: './vendor/ort-wasm-simd-threaded.asyncify.wasm', sha: 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec' },
  wasm: { cdn: ORT + 'ort-wasm-simd-threaded.wasm', own: './vendor/ort-wasm-simd-threaded.wasm', sha: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d' },
  model: { cdn: 'https://cdn.jsdelivr.net/gh/nsisodiya/fog-vision@d7f7b290e00f8e4445c85670e368c4906ccaa3d2/test1/model/AnimeGANv3_Hayao_36.onnx', own: './model/AnimeGANv3_Hayao_36.onnx', sha: '95ba7b219073fd5b12f569bc38056ffd3019cf4caf15b1feb9f73d1286c9f69d' },
};
const STALL = 10000, from = {}; let hung = false;      // give up on jsDelivr when nothing arrives for this long; a slow download that moves is left alone
async function bytes(url, sha, stall) {
  const stop = new AbortController(); let timer; const wait = () => { clearTimeout(timer); if (stall) timer = setTimeout(() => stop.abort(), stall); };
  try {
    wait();
    const r = await fetch(url, { signal: stop.signal, credentials: 'same-origin', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('download failed (' + r.status + ')');
    const parts = [], rd = r.body.getReader(); let n = 0;
    for (;;) { wait(); const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; }
    const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (h !== sha) throw new Error('downloaded file is damaged');
    return all;
  } finally { clearTimeout(timer); }
}
async function get(name) {
  const f = FILES[name];
  if (!hung) try { const b = await bytes(f.cdn, f.sha, STALL); from[name] = 'jsdelivr'; return b; } catch (e) { hung = e.name === 'AbortError'; }
  const b = await bytes(f.own, f.sha, 0); from[name] = 'own'; return b;
}

async function open(kind) {
  if (session) { try { await session.release(); } catch (e) {} session = null; }
  ort = await import(kind === 'webgpu' ? './vendor/ort.webgpu.bundle.min.mjs' : './vendor/ort.wasm.bundle.min.mjs');
  ort.env.wasm.wasmPaths = new URL('./vendor/', self.location.href).href;
  ort.env.wasm.wasmBinary = await get(kind);
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  session = await ort.InferenceSession.create(model.slice(0), { executionProviders: [kind] });
  ep = kind;
}
async function start(kind) {
  if (!model) model = await get('model');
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
  if (q.eye || q.toon) f = steady(Road.lines(big.data, W, H), W, H, q.still); else before = null;
  if (q.eye && f.lines.length) { a.road = new ImageData(Road.layer(f, Road.paint(f, W, H), W, H), W, H); a.lines = f.lines.length; }
  if (q.eye) {
    const l = Road.reds(big.data, W, H); seen.push(l); if (seen.length > 3) seen.shift();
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
    if (q.open) { await start(q.open); say({ ready: ep, from }); return; }
    const t = performance.now(), a = await work(q); q.bmp.close(); a.ms = performance.now() - t;
    say(a, [a.toon, a.road].filter(Boolean).map((i) => i.data.buffer));
  } catch (e) {
    if (q.bmp) q.bmp.close();
    say({ error: String(e && e.message || e).slice(0, 160), id: q.id, ai: !!(q.open || q.toon) });
  }
};
