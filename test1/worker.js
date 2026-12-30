/* Fog Vision experiment /test1: runs the Hayao model away from the page, so that the camera stays smooth.
   (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. The model and the runtime have their own licences. */
let ort, session, model, ep, cv, g;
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
async function download() {
  const r = await fetch('./vendor/hayao_36.onnx'); if (!r.ok) throw new Error('download failed (' + r.status + ')');
  model = new Uint8Array(await r.arrayBuffer());
}
// Picture in, picture out: RGB from -1 to 1, both sides a multiple of 8 (as in the author's own script).
async function draw(bmp, size) {
  const k = size / Math.max(bmp.width, bmp.height), to8 = (v) => Math.max(64, Math.round(v * k / 8) * 8), w = to8(bmp.width), h = to8(bmp.height);
  if (!cv) { cv = new OffscreenCanvas(w, h); g = cv.getContext('2d', { willReadFrequently: true }); }
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h), d = px.data, x = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < x.length; i += 3, j += 4) { x[i] = d[j] / 127.5 - 1; x[i + 1] = d[j + 1] / 127.5 - 1; x[i + 2] = d[j + 2] / 127.5 - 1; }
  const input = new ort.Tensor('float32', x, [1, h, w, 3]), res = await session.run({ [session.inputNames[0]]: input });
  const out = res[session.outputNames[0]], y = await out.getData();
  for (let i = 0, j = 0; i < y.length; i += 3, j += 4) { d[j] = (y[i] + 1) * 127.5; d[j + 1] = (y[i + 1] + 1) * 127.5; d[j + 2] = (y[i + 2] + 1) * 127.5; }
  out.dispose(); input.dispose();
  return px;
}
self.onmessage = async (m) => {
  const q = m.data;
  try {
    if (q.open) {
      if (!model) await download();
      let kind = q.open;
      if (kind === 'webgpu') { let a = null; try { a = navigator.gpu && await navigator.gpu.requestAdapter(); } catch (e) {} if (!a) kind = 'wasm'; }
      try { await open(kind); } catch (e) { if (kind === 'wasm') throw e; await open('wasm'); }
      say({ ready: ep });
      return;
    }
    const t = performance.now();
    const px = await draw(q.bmp, q.size); q.bmp.close();
    say({ px, ms: performance.now() - t, size: q.size, id: q.id, ep }, [px.data.buffer]);
  } catch (e) {
    if (q.bmp) q.bmp.close();
    say({ error: String(e && e.message || e).slice(0, 160), id: q.id, ep });
  }
};
