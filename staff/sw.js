// רשת קודם, מטמון כגיבוי – כך עדכונים מגיעים מיד, והאפליקציה נפתחת גם בלי קליטה
const CACHE = 'feedback-v3';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase תמיד מהרשת
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

// התראות פוש (תזכורות משמרת)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'פידבק', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'פידבק', {
    body: d.body || '', tag: d.tag, icon: 'icon-192.png', badge: 'icon-192.png', dir: 'rtl', lang: 'he',
    data: { url: new URL(d.url || './', self.registration.scope).href },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(w => w.url.startsWith(self.registration.scope));
    if (c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
