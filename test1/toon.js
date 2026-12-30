/* Fog Vision experiment /test1: buttons, status line and drawing for ToonAI, road lines and red lights. The work is done in worker.js and road.js. (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. */
(function () {
'use strict';
const $ = (id) => document.getElementById(id), KEY = 'fogvision.lab1.toon.v3', cfg = { on: false, eye: true };      // ToonAI is a 10 MB download, so it starts off
try { const c = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const k in cfg) if (typeof c[k] === 'boolean') cfg[k] = c[k]; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

// ---------- page elements ----------
const style = document.createElement('style');
style.textContent = `#hy{position:fixed;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;display:none}
#bar{gap:10px;justify-content:center}#bar button{min-height:42px;font-size:14px;padding:0 13px}#bar .sep{width:2px;height:30px;background:#fff6;border-radius:1px}
#modes{display:flex;flex:none;background:#000a;border:1px solid #fff4;border-radius:12px;overflow:hidden}#modes button{border:0;border-radius:0;background:none}#modes button+button{border-left:1px solid #fff3}#modes button.on{background:var(--amber)}
#extras{display:flex;flex:none;gap:7px}#extras button{border-radius:21px;background:#000a;border:1.5px dashed #fff8}#extras button.on{background:#0c7a43;border:1.5px solid #35d07f;color:#fff}#extras i{display:inline-block;width:1.05em;font-style:normal;font-weight:700;text-align:left}
#tools{position:fixed;right:calc(env(safe-area-inset-right) + 10px);top:calc(env(safe-area-inset-top) + 66px);display:flex;flex-direction:column;gap:9px;transition:opacity .25s}
#tools button{width:42px;height:42px;padding:0;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#000a;border:1px solid #fff5;color:#fff}#tools button.on{background:var(--amber);color:#000}
@media (max-width:430px){#bar{gap:6px;padding-left:6px;padding-right:6px}#bar button{font-size:12.5px;padding:0 7px}#extras{gap:5px}#extras button{padding:0 8px}}
@media (max-width:375px){#bar{gap:4px;padding-left:4px;padding-right:4px}#bar button{font-size:11.5px;padding:0 5px}#extras{gap:4px}#extras button{padding:0 6px}}
@media (max-width:335px){#bar{flex-wrap:wrap}#bar .sep{display:none}#tools{top:calc(env(safe-area-inset-top) + 112px)}}
#hymsg{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top) + 66px);width:max-content;max-width:calc(100% - 128px);display:none;font-size:13px;line-height:1.35;text-align:center;color:#fff;background:#000b;border-radius:9px;padding:6px 11px;pointer-events:none;font-variant-numeric:tabular-nums}
#hymsg.late{background:#ffb300;color:#000;font-weight:600}#hymsg.bad{background:#b3231b}`;
document.head.appendChild(style);
const hy = $('hy'), hg = hy.getContext('2d');
const msg = document.createElement('div'); msg.id = 'hymsg'; msg.setAttribute('role', 'status'); $('bar').after(msg);
const mk = (id, name, title) => { const b = document.createElement('button'); b.id = id; b.title = title; b.append(document.createElement('i'), name); $('extras').append(b); return b; };
const BUTTONS = { on: mk('bToon', 'ToonAI', 'Redraws the picture with clean lines'), eye: mk('bEye', 'RoadEye', 'Marks road lines, and red lights at night') };
if (!document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen) $('bFull').style.display = 'none';    // iPhones have no full screen for pages

// ---------- worker ----------
const STEPS = [256, 320, 384, 448, 512];
let worker = null, asked = false, ready = '', busy = false, failed = '', id = 0, sentAt = 0, last = 0, times = [], late = 0, step = 2, tooFast = 0, top = STEPS.length - 1, triedCpu = false, servers = null;
let toon = null, road = null, red = [], nLines = 0, full = { width: 0, height: 0 }, from = null, state = null, stillKey = '', drawnSplit = -1, size = 0;
const any = () => cfg.on || cfg.eye;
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
  if (d.ready) { ready = d.ready; servers = d.from; stillKey = ''; status(); return; }
  if (d.error) {
    if (d.id !== undefined) busy = false;
    if (d.ai && !triedCpu) { ready = ''; triedCpu = true; worker.postMessage({ open: 'wasm' }); status(); return; }   // the graphics chip refused: use the processor
    failed = 'The experiment stopped: ' + d.error; clear(); status(); return;
  }
  busy = false;
  if (d.id !== id) { stillKey = ''; return; }               // the source changed meanwhile
  const now = performance.now(); late = now - sentAt; times.push(now); while (times.length > 6) times.shift(); last = now;
  toon = d.toon && cfg.on ? put(toon, d.toon) : null; road = d.road && cfg.eye ? put(road, d.road) : null; nLines = road ? d.lines : 0; red = cfg.eye && d.red || []; size = d.size;
  compose(); status();
  if (toon && !still()) tune(d.ms);
}
function put(c, img) { c = c || document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0); return c; }
// Automatic detail: smaller on slow phones, larger on fast ones. The first pictures at each size are slower, so they are not judged.
let judged = 0;
function tune(ms) {
  if (judged++ < 2) return;
  if (ms > 380 && step > 0) { step--; top = step; judged = 0; }
  else if (ms > 900 && ready === 'webgpu' && !triedCpu) { triedCpu = true; ready = ''; judged = 0; times = []; worker.postMessage({ open: 'wasm' }); status(); }
  else if (ms < 150 && step < top) { if (++tooFast > 5) { step++; tooFast = 0; judged = 0; } } else tooFast = 0;
}
const still = () => from && from.tagName !== 'VIDEO';
function clear() { hy.style.display = 'none'; toon = road = null; red = []; nLines = 0; }

// ---------- drawing ----------
function compose() {
  if (!state || !(toon || road || red.length)) { hy.style.display = 'none'; return; }
  if (hy.width !== full.width || hy.height !== full.height) { hy.width = full.width; hy.height = full.height; }
  const w = hy.width, h = hy.height; hg.clearRect(0, 0, w, h); hg.save(); hg.imageSmoothingQuality = 'high';
  if (state.compare) { const x = state.split * w + Math.max(2, w / 400); hg.beginPath(); hg.rect(x, 0, w - x, h); hg.clip(); }   // left of the line: the camera as it is
  if (toon) hg.drawImage(toon, 0, 0, w, h);
  if (road) hg.drawImage(road, 0, 0, w, h);
  for (const p of red) {
    const r = Math.max(p.r * w * 1.7, w / 38); hg.beginPath(); hg.arc(p.x * w, p.y * h, r, 0, 7);
    hg.lineWidth = w / 130; hg.strokeStyle = '#000a'; hg.stroke(); hg.lineWidth = w / 210; hg.strokeStyle = '#ff2020'; hg.stroke();
  }
  hg.restore(); hy.style.display = 'block'; drawnSplit = state.compare ? state.split : -1;
}
// Details show only together with the buttons; a warning always shows.
function status() {
  const live = $('start').style.display === 'none', menu = !$('bar').classList.contains('hidden'); let t = '', c = '';
  if (live && failed) { t = failed; c = 'bad'; }
  else if (live && cfg.on && !ready) t = triedCpu ? 'Starting ToonAI again…' : 'Loading ToonAI (first time: about 10 MB)…';
  else if (live && cfg.on && !toon) t = 'ToonAI: drawing the first picture…';
  else if (live && cfg.on && !still() && late > 500) { t = 'ToonAI is slow on this phone: the picture is ' + (late / 1000).toFixed(1) + ' s late'; c = 'late'; }
  else if (live && cfg.on && !still() && menu) {
    const n = times.length, fps = n > 1 ? (n - 1) * 1000 / (times[n - 1] - times[0]) : 0;
    t = 'ToonAI: ' + (fps ? fps.toFixed(fps < 10 ? 1 : 0) + ' pictures/s, ' : '') + (late / 1000).toFixed(1) + ' s late';
  }
  msg.textContent = t; msg.className = c; msg.style.display = t ? 'block' : 'none';
}
new MutationObserver(status).observe($('bar'), { attributes: true, attributeFilter: ['class'] });
setInterval(() => {   // if the worker gets stuck, an old picture must not stay on the screen
  if ((toon || road || red.length) && !still() && performance.now() - last > 3000) { clear(); times = []; }
  status();
}, 1000);

// How strongly the fog filter in front of the AI works: follows the chosen mode.
const POWER = { light: [1, 0], dense: [1.7, 0], night: [1.2, 1] };
// Called by the page right after it draws a frame, with the canvas, the camera or photo, and the chosen mode.
window.__after = (cv, source, st) => {
  state = st;
  if (source !== from || (source.src && source.src !== from.__src)) { from = source; from.__src = source.src; id++; stillKey = ''; times = []; clear(); if (worker) worker.postMessage({ reset: 1 }); }
  if (!any() || failed) return;
  start(); if (!worker) return;
  if ((toon || road || red.length) && (st.compare ? st.split : -1) !== drawnSplit) compose();
  const now = performance.now(), photo = still(), withToon = cfg.on && !!ready;
  if (busy || (!photo && now - sentAt < 80)) return;
  const px = photo ? 640 : STEPS[step];
  if (photo) { const k = JSON.stringify([st.preset, px, cv.width, cv.height, withToon, cfg.eye]); if (k === stillKey) return; if (settle(k)) return; stillKey = k; }
  busy = true; sentAt = now;
  full.width = cv.width; full.height = cv.height;
  const mine = id, w = worker, p = POWER[st.preset] || POWER.light;
  createImageBitmap(source).then((bmp) => w.postMessage({ bmp, size: px, id: mine, still: photo, toon: withToon, eye: cfg.eye, power: p[0], lift: p[1] }, [bmp])).catch((e) => got({ error: e.message, id: mine }));
};
// A photo is worked on once, after the picture has settled.
let waitKey = '', waitN = 0;
function settle(k) { if (k !== waitKey) { waitKey = k; waitN = 0; } return ++waitN < 15; }

function set(k, v) {
  const b = BUTTONS[k]; cfg[k] = v; b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); b.firstChild.textContent = v ? '✓' : '+';
  if (!v) { if (k === 'on') toon = null; else { road = null; nLines = 0; red = []; } compose(); }
  times = []; stillKey = ''; save(); status();
}
for (const k in BUTTONS) { BUTTONS[k].onclick = () => set(k, !cfg[k]); set(k, cfg[k]); }
window.__toon = { get info() { return { from: servers, ready, busy, failed, late: Math.round(late), step: STEPS[step], size, toon: !!toon, lines: nLines, red: red.length, shown: hy.style.display === 'block', text: msg.textContent, isolated: self.crossOriginIsolated }; } };
})();
