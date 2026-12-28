// Network first, so updates show up right away; the cache is only for offline opening.
const CACHE = 'daily-v28';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'calendar.js', 'contacts.js', 'siri.js', 'kids.js', 'weather.js', 'features.js', 'bills.js', 'meals.js', 'prices.js', 'home.js', 'bank.js', 'extras.js', 'offline.js', 'vendor/supabase.js', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const cached = () => caches.match(e.request, { ignoreSearch: true });
  const fresh = fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  });
  // On a weak signal, open the saved copy after 3 seconds instead of waiting.
  const slow = new Promise((resolve) => setTimeout(resolve, 3000)).then(cached).then((hit) => hit || fresh);
  e.respondWith(Promise.race([fresh, slow]).catch(cached));
});

self.addEventListener('push', (e) => {
  const m = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(m.title || 'Daily', { body: m.body || '', icon: 'icons/icon-192.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => (all[0] ? all[0].focus() : self.clients.openWindow('./'))));
});
