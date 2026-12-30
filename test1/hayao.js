/* Fog Vision experiment /test1: camera -> fog filter -> Hayao drawing AI (AnimeGANv3). (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. */
(function () {
'use strict';
const $ = (id) => document.getElementById(id), KEY = 'fogvision.lab1.hayao.v1', cfg = { on: true, mix: 1, size: 0 };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

// ---------- page elements ----------
const style = document.createElement('style');
style.textContent = `#hy{position:fixed;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;display:none}
#hymsg{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top) + 58px);width:max-content;max-width:calc(100% - 20px);display:none;font-size:13px;line-height:1.35;text-align:center;color:#fff;background:#000b;border-radius:9px;padding:6px 11px;pointer-events:none;font-variant-numeric:tabular-nums}
#hymsg.late{background:#ffb300;color:#000;font-weight:600}#hymsg.bad{background:#b3231b}#tune select{background:#222;color:#eee;border:1px solid #444;border-radius:6px;padding:5px}`;
document.head.appendChild(style);
const hy = $('hy'), hg = hy.getContext('2d');
const msg = document.createElement('div'); msg.id = 'hymsg'; msg.setAttribute('role', 'status'); $('bar').after(msg);
const btn = document.createElement('button'); btn.id = 'bHayao'; btn.textContent = 'Hayao AI'; btn.title = 'Redraw the filtered picture with the Hayao AI'; $('bar').prepend(btn);
const extra = document.createElement('div');
extra.innerHTML = '<label><span>Hayao strength</span><span class="v" id="mixV"></span><input type="range" id="mix" min="0.1" max="1" step="0.05"></label>' +
  '<label><span>Hayao detail</span><select id="hsize"><option value="0">Automatic</option><option value="256">256 (fast)</option><option value="384">384</option><option value="512">512</option><option value="640">640 (slow)</option></select></label>';
$('tune').prepend(extra);
$('mix').value = cfg.mix; $('hsize').value = cfg.size; $('mixV').textContent = (+cfg.mix).toFixed(2);
$('mix').oninput = () => { cfg.mix = +$('mix').value; $('mixV').textContent = cfg.mix.toFixed(2); compose(); save(); };
$('hsize').onchange = () => { cfg.size = +$('hsize').value; stillKey = ''; save(); };

// ---------- worker ----------
const STEPS = [256, 320, 384, 448, 512];
let worker = null, ready = '', busy = false, failed = '', id = 0, sentAt = 0, last = 0, times = [], late = 0, step = 2, tooFast = 0, top = STEPS.length - 1, triedCpu = false;
let out = null, base = document.createElement('canvas'), shown = document.createElement('canvas'), from = null, state = null, stillKey = '', drawnSplit = -1;
const used = { size: 0 };
function start() {
  if (worker || failed) return;
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') { failed = 'This browser is too old for the drawing AI. Please update it.'; status(); return; }
  worker = new Worker('worker.js', { type: 'module' });
  worker.onmessage = (m) => got(m.data);
  worker.onerror = (e) => { failed = 'The drawing AI could not start. ' + (e.message || ''); busy = false; clear(); status(); };
  worker.postMessage({ open: 'webgpu' }); status();
}
function got(d) {
  if (d.ready) { ready = d.ready; busy = false; status(); return; }
  if (d.error) {
    busy = false;
    if (ready === 'webgpu' || (!ready && !triedCpu)) { ready = ''; triedCpu = true; worker.postMessage({ open: 'wasm' }); status(); return; }   // graphics chip refused: use the processor
    failed = 'The drawing AI stopped: ' + d.error; clear(); status(); return;
  }
  busy = false;
  if (d.id !== id) { stillKey = ''; return; }               // the source changed meanwhile
  if (!cfg.on) return;
  const now = performance.now(); late = now - sentAt; times.push(now); while (times.length > 6) times.shift(); last = now;
  if (!out) out = document.createElement('canvas');
  out.width = d.px.width; out.height = d.px.height; out.getContext('2d').putImageData(d.px, 0, 0); used.size = d.size;
  shown.width = base.width; shown.height = base.height; shown.getContext('2d').drawImage(base, 0, 0);
  compose(); status();
  if (!still()) tune(d.ms);
}
// Automatic detail: smaller on slow phones, larger on fast ones. The first picture at each size is slower, so it is not judged.
let judged = 0;
function tune(ms) {
  if (cfg.size) return;
  if (judged++ < 2) return;
  if (ms > 330 && step > 0) { step--; top = step; judged = 0; }
  else if (ms > 900 && ready === 'webgpu' && !triedCpu) { triedCpu = true; ready = ''; judged = 0; times = []; worker.postMessage({ open: 'wasm' }); status(); }
  else if (ms < 120 && step < top) { if (++tooFast > 5) { step++; tooFast = 0; judged = 0; } } else tooFast = 0;
}
const still = () => from && from.tagName !== 'VIDEO';
function clear() { hy.style.display = 'none'; out = null; }

// ---------- drawing ----------
// The AI picture is shown together with the camera picture it was made from, never on top of a newer one.
function compose() {
  if (!out || !cfg.on || !state) return;
  if (hy.width !== shown.width || hy.height !== shown.height) { hy.width = shown.width; hy.height = shown.height; }
  const w = hy.width, h = hy.height; hg.clearRect(0, 0, w, h); hg.save();
  if (state.compare) { const x = state.split * w + Math.max(2, w / 400); hg.beginPath(); hg.rect(x, 0, w - x, h); hg.clip(); }   // left of the line: the camera as it is
  hg.globalAlpha = 1; hg.drawImage(shown, 0, 0); hg.globalAlpha = cfg.mix; hg.imageSmoothingQuality = 'high'; hg.drawImage(out, 0, 0, w, h);
  hg.restore(); hy.style.display = 'block'; drawnSplit = state.compare ? state.split : -1;
}
function status() {
  const live = $('start').style.display === 'none'; let t = '', c = '';
  if (live && failed) { t = failed; c = 'bad'; }
  else if (live && cfg.on) {
    if (!ready) t = triedCpu ? 'Starting the drawing AI again…' : 'Loading the drawing AI (first time: about 10 MB)…';
    else if (!out) t = 'Drawing the first picture…';
    else if (still()) t = 'Hayao · ' + used.size + ' px';
    else {
      const n = times.length, fps = n > 1 ? (n - 1) * 1000 / (times[n - 1] - times[0]) : 0;
      t = 'Hayao · ' + (fps ? fps.toFixed(fps < 10 ? 1 : 0) + ' pictures/s · ' : '') + (late / 1000).toFixed(1) + ' s late · ' + used.size + ' px · ' + (ready === 'webgpu' ? 'graphics chip' : 'processor');
      if (late > 500) { c = 'late'; t = 'Slow on this phone. ' + t; }
    }
  }
  msg.textContent = t; msg.className = c; msg.style.display = t ? 'block' : 'none';
}
setInterval(() => {   // a stuck AI must not leave an old picture on the screen
  if (out && cfg.on && !still() && performance.now() - last > 3000) { clear(); times = []; }
  status();
}, 1000);

// Called by the page right after it draws a frame, while the picture can still be read.
window.__after = (cv, source, st) => {
  state = st;
  if (source !== from || (source.src && source.src !== from.__src)) { from = source; from.__src = source.src; id++; stillKey = ''; times = []; clear(); }
  if (!cfg.on || failed) return;
  if (!worker) { start(); return; }
  if (out && (st.compare ? st.split : -1) !== drawnSplit) compose();
  if (!ready || busy) return;
  const photo = still(), size = cfg.size || (photo ? 640 : STEPS[step]);
  if (photo) { const k = JSON.stringify([st.p, st.preset, st.compare, st.split, size, cv.width, cv.height]); if (k === stillKey) return; if (settle(k)) return; stillKey = k; }
  busy = true; sentAt = performance.now();
  if (base.width !== cv.width || base.height !== cv.height) { base.width = cv.width; base.height = cv.height; }
  base.getContext('2d').drawImage(cv, 0, 0);
  const mine = id, w = worker;
  createImageBitmap(base).then((bmp) => w.postMessage({ bmp, size, id: mine }, [bmp])).catch((e) => got({ error: e.message, id: mine }));
};
// A photo is drawn once, after the fog filter has settled and the visitor has stopped moving a slider.
let waitKey = '', waitN = 0;
function settle(k) { if (k !== waitKey) { waitKey = k; waitN = 0; } return ++waitN < 15; }

function setOn(on) { cfg.on = on; btn.classList.toggle('on', on); if (!on) { clear(); times = []; } stillKey = ''; save(); status(); }
btn.onclick = () => setOn(!cfg.on);
setOn(cfg.on);
window.__hayao = { get info() { return { ready, busy, failed, late, step: STEPS[step], size: used.size, shown: hy.style.display === 'block', text: msg.textContent, isolated: self.crossOriginIsolated }; } };
})();
