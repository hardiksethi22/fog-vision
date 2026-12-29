/* Fog Vision experiments (hidden test page): RedMode, AI boxes, fog meter and red-light finder. (c) 2026 Narendra Sisodiya, all rights reserved. See LICENSE. */
(function () {
'use strict';
const $ = (id) => document.getElementById(id), KEY = 'fogvision.lab.v1', cfg = { red: true, ai: false, fog: true, lamp: true, debug: false, sens: 0.5 };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

// ---------- page elements ----------
const style = document.createElement('style');
style.textContent = `#ov{position:fixed;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}
#labmsg{position:fixed;left:calc(env(safe-area-inset-left) + 10px);bottom:calc(env(safe-area-inset-bottom) + 8px);font-size:12px;color:#ddd;background:#000a;border-radius:8px;padding:5px 9px;pointer-events:none;max-width:calc(100% - 20px);display:none}
#start{justify-content:safe center;overflow-y:auto;touch-action:pan-y}#start *{flex:none}#labmsg b{color:#ff4b4b}#labmsg i{color:#ffa21a;font-style:normal}#labmsg u{color:#46d5ff;text-decoration:none}
#bRed.on{background:#e01919;border-color:#e01919;color:#fff}#bAI.on{background:#0e9ec9;border-color:#0e9ec9;color:#fff}
#fogm{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top) + 58px);display:none;padding:9px 16px;border-radius:12px;text-align:center;font-size:19px;font-weight:700;line-height:1.3;pointer-events:none;width:max-content;max-width:calc(100% - 24px)}#fogm small{display:block;font-size:14px;font-weight:600}
#fogm.l2,#fogm.l5{background:#ffb300;color:#000}#fogm.l3,#fogm.l4{background:#d31414;color:#fff}`;
document.head.appendChild(style);
const ov = document.createElement('canvas'); ov.id = 'ov'; $('cv').after(ov); const g = ov.getContext('2d');
const msg = document.createElement('div'); msg.id = 'labmsg'; $('bar').after(msg);
const mk = (id, text, title) => { const b = document.createElement('button'); b.id = id; b.textContent = text; b.title = title; return b; };
const bRed = mk('bRed', 'RedMode', 'Mark things that move on their own'), bAI = mk('bAI', 'AI boxes', 'Mark people, animals and vehicles');
const bFog = mk('bFog', 'Fog meter', 'Warn when the view is too poor'), bLamp = mk('bLamp', 'Red lights', 'Circle red lights in fog');
$('bar').prepend(bFog, bLamp, bRed, bAI);
const badge = document.createElement('div'); badge.id = 'fogm'; badge.setAttribute('role', 'status'); $('bar').after(badge);
const extra = document.createElement('div');
extra.innerHTML = '<label><span>RedMode sensitivity</span><span class="v" id="sensV"></span><input type="range" id="sens" min="0" max="1" step="0.05"></label><label style="grid-template-columns:auto 1fr"><input type="checkbox" id="dbg" style="width:auto"><span>Show tracked points (debug)</span></label>';
$('tune').prepend(extra);
$('sens').value = cfg.sens; $('sensV').textContent = (+cfg.sens).toFixed(2); $('dbg').checked = cfg.debug;
$('sens').oninput = () => { cfg.sens = +$('sens').value; $('sensV').textContent = cfg.sens.toFixed(2); motion.postMessage({ opt: { sens: cfg.sens } }); save(); };
$('dbg').onchange = () => { cfg.debug = $('dbg').checked; motion.postMessage({ opt: { debug: cfg.debug } }); save(); };

// ---------- RedMode worker ----------
const motion = new Worker('motion.js'); motion.postMessage({ opt: { sens: cfg.sens, debug: cfg.debug } });
let mBusy = false, mRes = null, mAt = 0, mLast = 0, mErr = '', src = null, gen = 0, size = 480;
motion.onmessage = (m) => {
  mBusy = false; if (m.data.gen !== gen) return; mRes = m.data; mAt = performance.now();
  if (mRes.ms > 85 && size > 320) { size = 320; }                  // slower phone: analyse a smaller picture
  draw();
};
motion.onerror = (e) => { mErr = e.message; draw(); };
const small = document.createElement('canvas'), sg = small.getContext('2d', { willReadFrequently: true });
function sendMotion(s, now) {
  const w0 = s.videoWidth || s.naturalWidth || s.width, h0 = s.videoHeight || s.naturalHeight || s.height; if (!w0) return;
  const k = size / Math.max(w0, h0), w = Math.round(w0 * k), h = Math.round(h0 * k);
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; sg.imageSmoothingQuality = 'medium'; }
  sg.drawImage(s, 0, 0, w, h);
  const d = sg.getImageData(0, 0, w, h).data, y = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < y.length; i++, j += 4) y[i] = (77 * d[j] + 150 * d[j + 1] + 29 * d[j + 2]) >> 8;
  mBusy = true; motion.postMessage({ gray: y.buffer, w, h, t: s.src && s.duration && isFinite(s.duration) ? s.currentTime : now / 1000, gen }, [y.buffer]);
}

// ---------- AI worker (loaded only when switched on) ----------
let zoom = null, full = [], near = [], fullT = 0, nearT = 0, ai = null, aBusy = false, aReady = false, aErr = '', aMs = 0, tracks = [], tid = 1;
function startAI() {
  if (ai) return;
  try {
    ai = new Worker('ai.js', { type: 'module' });
    ai.onmessage = (m) => {
      const d = m.data; aBusy = false;
      if (d.error) { aErr = d.error; draw(); return; }
      if (d.ready) { aReady = true; draw(); offline.saveAI(); return; }
      aMs = d.ms; follow(merge(d.boxes, d.t), d.t); draw();
    };
    ai.onerror = (e) => { aErr = e.message || 'could not load'; aBusy = false; draw(); };
    ai.postMessage({});
  } catch (e) { aErr = e.message; }
}
function merge(boxes, t) {
  if (zoom) {
    // a box cut by the edge of the close-up is better seen in the whole picture
    near = boxes.filter((b) => b.x > 0.02 && b.y > 0.02 && b.x + b.w < 0.98 && b.y + b.h < 0.98).map((b) => ({ ...b, x: zoom.x + b.x * zoom.w, y: zoom.y + b.y * zoom.h, w: b.w * zoom.w, h: b.h * zoom.h })); nearT = t;
  } else { full = boxes; fullT = t; }
  return [...(t - fullT < 0.8 ? full : []), ...(t - nearT < 0.8 ? near : [])].map((b) => ({ ...b }));
}
const iou = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / (a.w * a.h + b.w * b.h - w * h) : 0; };
function slope(H, f) { const n = H.length; let t = 0, y = 0, a = 0, b = 0; for (const h of H) { t += h.t; y += f(h); } t /= n; y /= n; for (const h of H) { a += (h.t - t) * (f(h) - y); b += (h.t - t) * (h.t - t); } return b ? a / b : 0; }
function follow(boxes, now) {
  const used = new Set();
  // the detector can report one object twice under two names (car + truck): keep the stronger
  boxes = boxes.sort((a, b) => b.score - a.score).filter((b, i, A) => !A.slice(0, i).some((c) => iou(b, c) > 0.6));
  for (const k of tracks) {
    let best = null, s = 0.2; for (const b of boxes) if (!used.has(b)) { const v = iou(k, b); if (v > s) { s = v; best = b; } }
    if (best) { used.add(best); Object.assign(k, best); k.seen = now; k.hits++; k.H.push({ t: now, x: best.x, r: best.x + best.w, h: best.h }); k.H = k.H.filter((h) => now - h.t < 1.2); }
  }
  for (const b of boxes) if (!used.has(b) && b.score > 0.3) tracks.push({ ...b, id: tid++, seen: now, hits: 1, H: [{ t: now, x: b.x, r: b.x + b.w, h: b.h }] });
  tracks = tracks.filter((k) => now - k.seen < 0.7);
  for (const k of tracks) {
    // on a collision course an object grows while staying at the same bearing: both sides spread outwards
    k.close = 0; const T = k.H.length ? now - k.H[0].t : 0;
    if (k.H.length >= 4 && T > 0.5) { const v = slope(k.H, (h) => h.h) / k.h, l = slope(k.H, (h) => h.x), r = slope(k.H, (h) => h.r); if (v > 0.25 && l < 0 && r > 0) k.close = 1 / v; }
  }
}

// ---------- fog meter and red lights (see.js), on the camera's own picture ----------
const FOGTEXT = ['little or no fog', 'light haze', 'Foggy. Slow down.<small>\u0915\u094b\u0939\u0930\u093e \u0939\u0948\u0964 \u0927\u0940\u0930\u0947 \u091a\u0932\u0947\u0902\u0964</small>',
  'View too poor. Slow down.<small>\u0918\u0928\u093e \u0915\u094b\u0939\u0930\u093e\u0964 \u092c\u0939\u0941\u0924 \u0927\u0940\u0930\u0947 \u091a\u0932\u0947\u0902\u0964</small>',
  'Camera cannot see the road.<small>Wipe the glass and the lens</small>', 'Too dark for the camera to judge'];
const look = document.createElement('canvas'), lg = look.getContext('2d', { willReadFrequently: true });
let sLast = 0, fLast = 0, view = null, shown = -1, next = -1, nextAt = 0, red = [], seen = [], sMs = 0;
function pixels(s, w) {
  const w0 = s.videoWidth || s.naturalWidth || s.width, h0 = s.videoHeight || s.naturalHeight || s.height, h = Math.round(h0 * w / w0);
  if (look.width !== w || look.height !== h) { look.width = w; look.height = h; }
  lg.imageSmoothingQuality = 'high'; lg.drawImage(s, 0, 0, w, h); return [lg.getImageData(0, 0, w, h).data, w, h];
}
function see(s, now) {
  const t = performance.now();
  if ((cfg.fog || cfg.lamp) && now - fLast > 400) {
    const m = See.fog(...pixels(s, 320)), k = view ? 1 - Math.exp(-(now - fLast) / 1500) : 1; fLast = now;
    view = { light: view ? view.light + k * (m.light - view.light) : m.light, contrast: view ? view.contrast + k * (m.contrast - view.contrast) : m.contrast, blocked: m.blocked };
    const l = See.level(view); if (l !== next) { next = l; nextAt = now; }
    if (shown < 0 || (l !== shown && now - nextAt > 1200)) shown = l;                       // no flicker between two levels
  } else if (cfg.lamp && shown > 0 && shown < 4) {
    const found = See.lamps(...pixels(s, 480)); seen.push(found); if (seen.length > 3) seen.shift();
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.04;                          // a video light must show up in 2 of the last 3 looks
    red = s instanceof HTMLImageElement ? found : found.filter((a) => seen.filter((f) => f.some((b) => near(a, b))).length >= 2);
  } else { red = []; seen = []; }
  sMs = performance.now() - t; draw();
}

// ---------- called by the page after every rendered frame ----------
window.__lab = { cfg, get motion() { return mRes; }, get tracks() { return tracks; }, get fog() { return { ...view, level: shown, ms: sMs }; }, get red() { return red; }, get aiState() { return { aReady, aErr, aMs }; }, frame(s, cv) {
  const now = performance.now();
  if (s !== src) { src = s; gen++; mRes = null; tracks = full = near = []; mBusy = false; view = null; shown = next = -1; red = []; seen = []; fLast = 0; motion.postMessage({ reset: 1 }); }
  if ((cfg.fog || cfg.lamp) && now - sLast > 150) { sLast = now; see(s, now); }
  if (cfg.red && !mBusy && now - mLast > 60 && !(s instanceof HTMLImageElement) && !(s.paused)) { mLast = now; try { sendMotion(s, now); } catch (e) { mErr = e.message; } }
  if (cfg.ai && ai && aReady && !aBusy && !aErr) {
    aBusy = true; const t = now / 1000, W = cv.width, H = cv.height;
    // take turns: the whole picture, then a 2x closer look at the middle, where distant vehicles are
    zoom = zoom ? null : { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    (zoom ? createImageBitmap(cv, zoom.x * W, zoom.y * H, zoom.w * W, zoom.h * H) : createImageBitmap(cv)).then((image) => ai.postMessage({ image, t }, [image])).catch((e) => { aBusy = false; aErr = e.message; });
  }
  if (ov.width !== cv.width || ov.height !== cv.height) { ov.width = cv.width; ov.height = cv.height; draw(); }
} };

function frameBox(b, colour, lw, text, blink) {
  const W = ov.width, H = ov.height, x = b.x * W, y = b.y * H, w = b.w * W, h = b.h * H;
  g.lineWidth = lw + 2; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeRect(x, y, w, h);
  g.lineWidth = lw; g.strokeStyle = colour; g.strokeRect(x, y, w, h);
  if (text) { const f = Math.max(13, W / 60); g.font = `700 ${f}px system-ui,sans-serif`; const tw = g.measureText(text).width + 8, ty = y > f + 6 ? y - f - 6 : y + h; g.fillStyle = colour; g.fillRect(x - lw / 2, ty, tw, f + 6); g.fillStyle = blink ? '#fff' : '#000'; g.fillText(text, x + 4 - lw / 2, ty + f); }
}
const hit = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / Math.min(a.w * a.h, b.w * b.h) : 0; };
function draw() {
  const W = ov.width, H = ov.height, lw = Math.max(3, W / 280); g.clearRect(0, 0, W, H);
  const M = cfg.red && mRes && performance.now() - mAt < 700 ? mRes : null, used = new Set();
  if (M && cfg.debug) for (const p of M.points) { g.strokeStyle = ['#19d06b', '#ff2a2a', '#ffa21a'][p[4]]; g.lineWidth = 2; g.beginPath(); g.moveTo(p[0] * W, p[1] * H); g.lineTo((p[0] + p[2]) * W, (p[1] + p[3]) * H); g.stroke(); }
  if (cfg.ai) for (const k of tracks) {
    if (k.hits < 2 && k.score < 0.5) continue;
    let moving = false; if (M) for (const b of M.boxes) if (b.kind === 1 && hit(b, k) > 0.5 && b.w * b.h < 2.5 * k.w * k.h) { moving = true; used.add(b); } else if (b.kind === 2 && hit(b, k) > 0.5) used.add(b);
    const c = k.close && k.close < 4;
    frameBox(k, moving || c ? '#ff2a2a' : '#46d5ff', c ? lw * 1.8 : lw, c ? k.name + ' getting closer' : k.name, moving || c);
  }
  if (M) for (const b of M.boxes) if (!used.has(b)) frameBox(b, b.kind === 2 ? '#ffa21a' : '#ff2a2a', b.kind === 2 ? lw * 0.8 : lw, '');
  if (cfg.lamp) for (const k of red) {
    const R = Math.max(W / 45, k.r * W * 2); g.lineWidth = lw + 2; g.strokeStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(k.x * W, k.y * H, R, 0, 7); g.stroke();
    g.lineWidth = lw; g.strokeStyle = '#ff5ad1'; g.beginPath(); g.arc(k.x * W, k.y * H, R, 0, 7); g.stroke();
  }
  const warn = cfg.fog && src && shown > 1; badge.style.display = warn ? 'block' : 'none';
  if (warn && badge.dataset.l !== String(shown)) { badge.dataset.l = shown; badge.className = 'l' + shown; badge.innerHTML = FOGTEXT[shown]; }
  if (!warn) badge.dataset.l = '';
  const t = [];
  if (cfg.fog && shown >= 0 && shown < 2) t.push('Fog meter: ' + FOGTEXT[shown]);
  if (cfg.lamp && red.length) t.push('<s style="color:#ff5ad1;text-decoration:none">&#9675;</s> red light');
  if (cfg.red) t.push(mErr ? 'RedMode error: ' + mErr : src instanceof HTMLImageElement ? 'RedMode needs video, not a photo' : M ? `<b>&#9632;</b> moving <i>&#9632;</i> ahead, same direction &middot; ${M.state}${cfg.debug ? ` &middot; ${M.n} points &middot; ${M.ms.toFixed(0)} ms` : ''}` : 'RedMode starting');
  if (cfg.ai) t.push(aErr ? 'AI error: ' + aErr.replace(/</g, '&lt;') : aReady ? `<u>&#9632;</u> AI${cfg.debug ? ` ${aMs.toFixed(0)} ms` : ''}` : 'AI loading (about 8 MB, first time only)');
  msg.innerHTML = t.join(' &nbsp; '); msg.style.display = t.length && src ? 'block' : 'none';
}
function refresh() { bRed.classList.toggle('on', cfg.red); bAI.classList.toggle('on', cfg.ai); bFog.classList.toggle('on', cfg.fog); bLamp.classList.toggle('on', cfg.lamp); if (cfg.ai) startAI(); draw(); }
bRed.onclick = () => { cfg.red = !cfg.red; if (cfg.red) { gen++; motion.postMessage({ reset: 1 }); mBusy = false; } save(); refresh(); };
bAI.onclick = () => { cfg.ai = !cfg.ai; aErr = ''; save(); refresh(); };

bFog.onclick = () => { cfg.fog = !cfg.fog; save(); refresh(); };
bLamp.onclick = () => { cfg.lamp = !cfg.lamp; red = []; save(); refresh(); };

// ---------- test with a recorded video ----------
const vf = document.createElement('input'); vf.type = 'file'; vf.accept = 'video/*'; vf.hidden = true; vf.id = 'vfile'; document.body.appendChild(vf);
const bVid = mk('bVid', 'Video', 'Test with a recorded video'); $('bPhoto').after(bVid);
for (const b of [bVid, $('bVideo')]) b.onclick = () => { vf.value = ''; vf.click(); };
vf.onchange = () => {
  const f = vf.files && vf.files[0]; if (!f) return;
  const v = document.createElement('video'); v.muted = v.loop = v.playsInline = true; v.src = URL.createObjectURL(f);
  v.onloadeddata = () => { v.onloadeddata = null; window.__fog.setSource(v); };
  v.onerror = () => { $('err').textContent = 'Could not play that video.'; };
  v.play().catch(() => {});
};

// ---------- offline use ----------
const offline = { saved: false, ai: false, saveAI() { ask(true); } };
window.__lab.offline = offline;
const note = document.createElement('small'); note.id = 'offmsg'; $('start').appendChild(note);
const bUp = mk('bUp', 'Update ready: tap to refresh', 'Load the new version'); bUp.style.cssText = 'background:#ffb300;color:#000;font-weight:700;display:none'; $('start').prepend(bUp);   // start screen only: never over the road
const bIns = mk('bIns', 'Install as an app', 'Add to the home screen'); bIns.className = 'link'; bIns.style.display = 'none'; $('bVideo').after(bIns);
const say = () => { note.textContent = !offline.saved ? '' : offline.ai ? 'Saved on this phone. The app and AI boxes work without internet.' : 'Saved on this phone. The app works without internet. Turn on AI boxes once to save the AI too (about 8 MB).'; };
function ask(save) { const w = navigator.serviceWorker && navigator.serviceWorker.controller; if (w) w.postMessage({ ai: 1, save }); }
let prompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; bIns.style.display = ''; });
addEventListener('appinstalled', () => { bIns.style.display = 'none'; });
bIns.onclick = () => { if (prompt) { prompt.prompt(); prompt = null; bIns.style.display = 'none'; } };
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker; let wanted = false;
  sw.addEventListener('message', (e) => { if ('aiSaved' in e.data) { offline.ai = e.data.aiSaved; say(); if (offline.ai && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } });
  // reload only when the user asked for the update, never in the middle of a drive
  sw.addEventListener('controllerchange', () => { if (wanted) location.reload(); else ask(aReady); });
  sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const offer = () => { if (reg.waiting && sw.controller) { bUp.style.display = ''; bUp.onclick = () => { wanted = true; reg.waiting.postMessage({ update: 1 }); }; } };
    offer();
    reg.addEventListener('updatefound', () => { const n = reg.installing; n.addEventListener('statechange', () => { if (n.state === 'installed') offer(); }); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    return sw.ready;
  }).then(() => { offline.saved = true; say(); ask(false); }).catch(() => {});
}
refresh();
})();
