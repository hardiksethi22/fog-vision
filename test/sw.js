/* Offline support for the /test page only (its scope is /test/, so it can never affect the main site).
 * APP and AI are content fingerprints written by `node test/stamp.mjs`. Run it after changing any file listed below.
 *   app files: saved together on install, so versions never mix; a new version waits until it is accepted
 *   AI files:  saved when first used, and kept across app updates until the AI itself changes */
const APP = '5be5616664ad', AI = '8c151c577cd2';
const APP_FILES = ['./', 'see.js', 'lab.js', 'motion.js', 'ai.js', 'app.webmanifest', 'icon-192.png', 'icon-512.png'];
const AI_FILES = ['vendor/vision_bundle.mjs', 'vendor/vision_wasm_module_internal.js', 'vendor/vision_wasm_module_internal.wasm', 'vendor/efficientdet_lite0.tflite'];
const PREFIX = 'fogvision-lab-', APP_CACHE = PREFIX + 'app-' + APP, AI_CACHE = PREFIX + 'ai-' + AI;
const full = (f) => new URL(f, self.registration.scope).href;

async function download(cache, file) {
  const r = await fetch(full(file), { cache: 'no-cache' });          // ask the server, so a stale copy is never saved
  if (!r.ok || r.redirected) throw new Error(file + ' ' + r.status);
  await cache.put(full(file), r);
}
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(APP_CACHE); await Promise.all(APP_FILES.map((f) => download(c, f)));   // all or nothing
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== APP_CACHE && k !== AI_CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), scope = self.registration.scope;
  if (e.request.method !== 'GET' || !u.href.startsWith(scope)) return;
  const file = u.origin + u.pathname;
  if (e.request.mode === 'navigate') {
    if (file !== scope && file !== scope + 'index.html') return;
    e.respondWith(caches.open(APP_CACHE).then((c) => c.match(scope)).then((r) => r || fetch(e.request)));
  } else if (AI_FILES.some((f) => full(f) === file)) {
    e.respondWith((async () => {
      const c = await caches.open(AI_CACHE), hit = await c.match(file); if (hit) return hit;
      const r = await fetch(file, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(c.put(file, r.clone()).catch(() => {}));  // storage full: still works online
      return r;
    })());
  } else if (APP_FILES.some((f) => full(f) === file)) {
    e.respondWith(caches.open(APP_CACHE).then((c) => c.match(file)).then((r) => r || fetch(e.request)));
  }
});
self.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.update) self.skipWaiting();
  // the page asks whether the AI is saved; with save:true, fetch whatever is missing
  if (m.ai) e.waitUntil((async () => {
    let ok = true; const c = await caches.open(AI_CACHE);
    for (const f of AI_FILES) if (!await c.match(full(f))) { if (!m.save) { ok = false; break; } try { await download(c, f); } catch (x) { ok = false; } }
    e.source.postMessage({ aiSaved: ok });
  })());
});
