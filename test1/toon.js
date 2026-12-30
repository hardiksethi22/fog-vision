/* Fog Vision experiment /test1: buttons, status line and drawing for ToonAI, road lines and red lights. The work is done in worker.js and road.js. (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. */
(function () {
'use strict';
const $ = (id) => document.getElementById(id), KEY = 'fogvision.lab1.toon.v2', cfg = { on: true, road: true, red: true, mix: 1, size: 0 };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

// ---------- page elements ----------
const style = document.createElement('style');
style.textContent = `#hy{position:fixed;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;display:none}
#hymsg{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top) + 58px);width:max-content;max-width:calc(100% - 20px);display:none;font-size:13px;line-height:1.35;text-align:center;color:#fff;background:#000b;border-radius:9px;padding:6px 11px;pointer-events:none;font-variant-numeric:tabular-nums}
#hymsg.late{background:#ffb300;color:#000;font-weight:600}#bRed.on{background:#e01919;border-color:#e01919;color:#fff}#hymsg.bad{background:#b3231b}#tune select{background:#222;color:#eee;border:1px solid #444;border-radius:6px;padding:5px}`;
document.head.appendChild(style);
const hy = $('hy'), hg = hy.getContext('2d');
const msg = document.createElement('div'); msg.id = 'hymsg'; msg.setAttribute('role', 'status'); $('bar').after(msg);
const mk = (id, text, title) => { const b = document.createElement('button'); b.id = id; b.textContent = text; b.title = title; return b; };
const bToon = mk('bToon', 'ToonAI', 'Redraw the picture with clean lines'), bRoad = mk('bRoad', 'Road lines', 'Highlight painted lines and kerbs'), bRed = mk('bRed', 'Red lights', 'Circle red lights');
$('bar').prepend(bToon, bRoad, bRed);
const extra = document.createElement('div');
extra.innerHTML = '<label><span>ToonAI strength</span><span class="v" id="mixV"></span><input type="range" id="mix" min="0.1" max="1" step="0.05"></label>' +
  '<label><span>ToonAI detail</span><select id="hsize"><option value="0">Automatic</option><option value="256">256 (fast)</option><option value="384">384</option><option value="512">512</option><option value="640">640 (slow)</option></select></label>';
$('tune').prepend(extra);
$('mix').value = cfg.mix; $('hsize').value = cfg.size; $('mixV').textContent = (+cfg.mix).toFixed(2);
$('mix').oninput = () => { cfg.mix = +$('mix').value; $('mixV').textContent = cfg.mix.toFixed(2); compose(); save(); };
$('hsize').onchange = () => { cfg.size = +$('hsize').value; stillKey = ''; save(); };

// ---------- worker ----------
const STEPS = [256, 320, 384, 448, 512];
let worker = null, asked = false, ready = '', busy = false, failed = '', id = 0, sentAt = 0, last = 0, times = [], late = 0, step = 2, tooFast = 0, top = STEPS.length - 1, triedCpu = false;
let toon = null, road = null, red = [], nLines = 0, base = document.createElement('canvas'), shown = document.createElement('canvas'), from = null, state = null, stillKey = '', drawnSplit = -1, size = 0;
const any = () => cfg.on || cfg.road || cfg.red;
function start() {
  if (failed) return;
  if (!worker) {
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') { failed = 'This browser is too old for the experiment. Please update it.'; status(); return; }
    worker = new Worker('worker.js', { type: 'module' });
    worker.onmessage = (m) => got(m.data);
    worker.onerror = (e) => { failed = 'The experiment could not start. ' + (e.message || ''); busy = false; clear(); status(); };
  }
  if (cfg.on && !asked) { asked = true; worker.postMessage({ open: 'webgpu' }); status(); }     // the AI is downloaded only when it is wanted
}
function got(d) {
  if (d.ready) { ready = d.ready; stillKey = ''; status(); return; }
  if (d.error) {
    if (d.id !== undefined) busy = false;
    if (d.ai && !triedCpu) { ready = ''; triedCpu = true; worker.postMessage({ open: 'wasm' }); status(); return; }   // the graphics chip refused: use the processor
    failed = 'The experiment stopped: ' + d.error; clear(); status(); return;
  }
  busy = false;
  if (d.id !== id) { stillKey = ''; return; }               // the source changed meanwhile
  const now = performance.now(); late = now - sentAt; times.push(now); while (times.length > 6) times.shift(); last = now;
  toon = d.toon && cfg.on ? put(toon, d.toon) : null; road = d.road && cfg.road ? put(road, d.road) : null; nLines = road ? d.lines : 0; red = cfg.red && d.red || []; size = d.size;
  if (toon) { shown.width = base.width; shown.height = base.height; shown.getContext('2d').drawImage(base, 0, 0); }
  compose(); status();
  if (toon && !still()) tune(d.ms);
}
function put(c, img) { c = c || document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0); return c; }
// Automatic detail: smaller on slow phones, larger on fast ones. The first pictures at each size are slower, so they are not judged.
let judged = 0;
function tune(ms) {
  if (cfg.size || judged++ < 2) return;
  if (ms > 380 && step > 0) { step--; top = step; judged = 0; }
  else if (ms > 900 && ready === 'webgpu' && !triedCpu) { triedCpu = true; ready = ''; judged = 0; times = []; worker.postMessage({ open: 'wasm' }); status(); }
  else if (ms < 150 && step < top) { if (++tooFast > 5) { step++; tooFast = 0; judged = 0; } } else tooFast = 0;
}
const still = () => from && from.tagName !== 'VIDEO';
function clear() { hy.style.display = 'none'; toon = road = null; red = []; nLines = 0; }

// ---------- drawing ----------
// The AI picture is shown together with the camera picture it was made from, never on top of a newer one.
function compose() {
  if (!state || !(toon || road || red.length)) { hy.style.display = 'none'; return; }
  if (hy.width !== base.width || hy.height !== base.height) { hy.width = base.width; hy.height = base.height; }
  const w = hy.width, h = hy.height; hg.clearRect(0, 0, w, h); hg.save(); hg.imageSmoothingQuality = 'high';
  if (state.compare) { const x = state.split * w + Math.max(2, w / 400); hg.beginPath(); hg.rect(x, 0, w - x, h); hg.clip(); }   // left of the line: the camera as it is
  if (toon) { hg.globalAlpha = 1; hg.drawImage(shown, 0, 0, w, h); hg.globalAlpha = cfg.mix; hg.drawImage(toon, 0, 0, w, h); hg.globalAlpha = 1; }
  if (road) hg.drawImage(road, 0, 0, w, h);
  for (const p of red) {
    const r = Math.max(p.r * w * 1.7, w / 38); hg.beginPath(); hg.arc(p.x * w, p.y * h, r, 0, 7);
    hg.lineWidth = w / 130; hg.strokeStyle = '#000a'; hg.stroke(); hg.lineWidth = w / 210; hg.strokeStyle = '#ff2020'; hg.stroke();
  }
  hg.restore(); hy.style.display = 'block'; drawnSplit = state.compare ? state.split : -1;
}
function status() {
  const live = $('start').style.display === 'none'; let t = '', c = '';
  if (live && failed) { t = failed; c = 'bad'; }
  else if (live && any()) {
    const n = times.length, fps = n > 1 ? (n - 1) * 1000 / (times[n - 1] - times[0]) : 0, found = [cfg.road && nLines ? nLines + (nLines > 1 ? ' road lines' : ' road line') : '', red.length ? red.length + (red.length > 1 ? ' red lights' : ' red light') : ''].filter(Boolean).join(' · ');
    if (cfg.on && !ready) t = triedCpu ? 'Starting ToonAI again…' : 'Loading ToonAI (first time: about 10 MB)…';
    else if (cfg.on && !toon) t = 'ToonAI: drawing the first picture…';
    else if (cfg.on) {
      t = 'ToonAI' + (still() ? '' : (fps ? ' · ' + fps.toFixed(fps < 10 ? 1 : 0) + ' pictures/s' : '') + ' · ' + (late / 1000).toFixed(1) + ' s late') + ' · ' + size + ' px' + (still() ? '' : ' · ' + (ready === 'webgpu' ? 'graphics chip' : 'processor'));
      if (late > 500 && !still()) { c = 'late'; t = 'Slow on this phone. ' + t; }
    }
    if (found) t += (t ? ' · ' : '') + found;
  }
  msg.textContent = t; msg.className = c; msg.style.display = t ? 'block' : 'none';
}
setInterval(() => {   // if the worker gets stuck, an old picture must not stay on the screen
  if ((toon || road || red.length) && !still() && performance.now() - last > 3000) { clear(); times = []; }
  status();
}, 1000);

// How strongly the fog filter in front of the AI works: follows the chosen mode.
const POWER = { light: [1, 0], dense: [1.7, 0], night: [1.2, 1], off: [0, 0] };
// Called by the page right after it draws a frame, while the picture can still be read.
window.__after = (cv, source, st) => {
  state = st;
  if (source !== from || (source.src && source.src !== from.__src)) { from = source; from.__src = source.src; id++; stillKey = ''; times = []; clear(); if (worker) worker.postMessage({ reset: 1 }); }
  if (!any() || failed) return;
  start(); if (!worker) return;
  if ((toon || road || red.length) && (st.compare ? st.split : -1) !== drawnSplit) compose();
  const now = performance.now(), photo = still(), withToon = cfg.on && !!ready;
  if (busy || (!photo && now - sentAt < 80)) return;
  const px = cfg.size || (photo ? 640 : STEPS[step]);
  if (photo) { const k = JSON.stringify([st.p, st.preset, st.compare, st.split, px, cv.width, cv.height, withToon, cfg.road, cfg.red]); if (k === stillKey) return; if (settle(k)) return; stillKey = k; }
  busy = true; sentAt = now;
  if (base.width !== cv.width || base.height !== cv.height) { base.width = cv.width; base.height = cv.height; }
  if (withToon) base.getContext('2d').drawImage(cv, 0, 0);
  const mine = id, w = worker, p = POWER[st.preset] || [Math.min(2, st.p.cgain / 3), st.p.expo > 1.5 ? 1 : 0];
  createImageBitmap(source).then((bmp) => w.postMessage({ bmp, size: px, id: mine, still: photo, toon: withToon, road: cfg.road, red: cfg.red, power: p[0], lift: p[1] }, [bmp])).catch((e) => got({ error: e.message, id: mine }));
};
// A photo is worked on once, after the visitor has stopped moving a slider.
let waitKey = '', waitN = 0;
function settle(k) { if (k !== waitKey) { waitKey = k; waitN = 0; } return ++waitN < 15; }

const BUTTONS = { on: bToon, road: bRoad, red: bRed };
function set(k, v) {
  cfg[k] = v; BUTTONS[k].classList.toggle('on', v); if (!v) { if (k === 'on') toon = null; if (k === 'road') { road = null; nLines = 0; } if (k === 'red') red = []; compose(); }
  times = []; stillKey = ''; save(); status();
}
for (const k in BUTTONS) { BUTTONS[k].onclick = () => set(k, !cfg[k]); set(k, cfg[k]); }
window.__toon = { get info() { return { ready, busy, failed, late: Math.round(late), step: STEPS[step], size, toon: !!toon, lines: nLines, red: red.length, shown: hy.style.display === 'block', text: msg.textContent, isolated: self.crossOriginIsolated }; } };
})();
