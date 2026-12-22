/* GraceGuide Play — play/sw.js (scope /play/, also covers /play/classic/).
   The game's own files: network first, the saved copy when offline.
   The 3D engine (three.js from jsDelivr, a fixed version): saved once and reused, so it costs data only the first time.
   Live data (Firebase) and GraceGuide's own pages are never handled here. */
const CACHE = 'ggplay-v2.0.0';
const ENGINE = 'ggplay-engine-three-0.170.0';
const NETWORK_WAIT_MS = 4000;

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/play/', '/play/index.html', '/play/css/play.css', '/play/js/app.js']).catch(() => {}))); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => (k.startsWith('ggplay-') || k.startsWith('graceguide-play-shell-')) && k !== CACHE && k !== ENGINE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function networkFirst(req, key) {
  const net = fetch(req, { cache: 'no-cache' }).then(r => { if (r && r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(key, c)); } return r; });
  const slow = new Promise(r => setTimeout(r, NETWORK_WAIT_MS, null));
  return Promise.race([net.catch(() => null), slow]).then(r => r || caches.match(key, { ignoreSearch: true }).then(c => c || net));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/three@0.170.0/')) {
    e.respondWith(caches.open(ENGINE).then(c => c.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }))));
    return;
  }
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/play/')) return;
  if (req.mode === 'navigate') {
    const page = url.pathname.startsWith('/play/classic/') ? '/play/classic/index.html' : '/play/index.html';
    e.respondWith(networkFirst(page, page));
    return;
  }
  e.respondWith(networkFirst(req, req));
});
