/* CounterTrack — keeps a copy of the app on the device so it opens quickly and without internet.
   Pages and code: newest from the internet, the saved copy if that is slow or missing (so updates still arrive at once).
   Icons, libraries and fonts: saved copy first. Data (Supabase, Google) is never touched. */
const CACHE = 'ct-v2';
const APP = ['./', 'index.html', 'config.js', 'platform.js', 'manifest.webmanifest', 'icons/icon-192.png?v=2', 'icons/icon-512.png?v=2', 'icons/logo.png', 'lib/pdf.min.mjs', 'lib/pdf.worker.min.mjs'];
const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
const STATIC = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(APP.concat(SDK).map(u => c.add(new Request(u, { cache: 'reload', mode: 'cors' })).catch(() => { })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ct-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const save = (req, res) => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => { }); } return res; };

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const own = url.origin === location.origin;
  if (!own && !STATIC.includes(url.hostname)) return;
  const fixed = !own || /\/(icons|lib)\//.test(url.pathname);
  const key = own && req.mode === 'navigate' ? 'index.html' : req;
  const net = () => fetch(own ? new Request(req.url, { cache: 'no-cache' }) : new Request(req.url, { mode: 'cors', credentials: 'omit' })).then(r => save(key, r));
  if (fixed) {
    // The sign-in library gets updates, so it is refreshed in the background for next time.
    e.respondWith(caches.match(key).then(hit => {
      if (hit && req.url === SDK) e.waitUntil(net().catch(() => { }));
      return hit || net();
    }));
    return;
  }
  const fresh = net();
  e.waitUntil(fresh.catch(() => { }));
  e.respondWith(caches.match(key, { ignoreSearch: true }).then(hit => {
    if (!hit) return fresh;
    return Promise.race([fresh.then(r => r.ok ? r : hit), new Promise(done => setTimeout(() => done(hit), 2500))]).catch(() => hit);
  }));
});
