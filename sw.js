const V = 'fl69-v10', FILES = ['./', 'index.html', 'config.js', 'app.js', 'manifest.json', 'swal.js', 'thai400.woff2', 'thai600.woff2', 'latin400.woff2', 'latin600.woff2', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('fl69-') && n !== V).map(n => caches.delete(n))))));
// ใช้ของใหม่ก่อน ถ้าช้าเกิน 3 วินาทีหรือไม่มีเน็ต ใช้ของที่เก็บไว้
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const net = fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(V).then(c => c.put(e.request, copy)); } return r; });
  const old = () => caches.match(e.request, { ignoreSearch: true });
  e.respondWith(Promise.race([net, new Promise((_, no) => setTimeout(no, 3000))]).catch(() => old().then(r => r || net)));
});
