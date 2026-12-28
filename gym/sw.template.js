const V = 'tal-gym-__V__', FILES = __FILES__
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('tal-gym-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return // נתונים ותמונות פרטיות לא עוברים כאן
  if (e.request.mode === 'navigate') return e.respondWith(fetch(e.request).catch(() => caches.match('./', { ignoreVary: true })))
  e.respondWith(caches.match(e.request, { ignoreVary: true }).then(r => r || fetch(e.request)))
})
