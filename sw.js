importScripts('version.js');
const V = 'fl69-v' + VERSION;
const FILES = ['./', 'index.html', 'version.js', 'config.js', 'app.js', 'swal.js', 'manifest.json', 'thai400.woff2', 'thai600.woff2', 'latin400.woff2', 'latin600.woff2', 'icon-192.png', 'icon-512.png'];
// cache: 'reload' บังคับดึงจากเซิร์ฟเวอร์ ไม่ใช้ของเก่าที่เบราว์เซอร์จำไว้
self.addEventListener('install', e => e.waitUntil(caches.open(V)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('fl69-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const cached = () => caches.open(V).then(c => c.match(e.request, { ignoreSearch: true }));
  if (url.pathname.endsWith('/config.js')) e.respondWith(fetch(e.request, { cache: 'no-store' }).then(r => r.ok ? r : cached()).catch(cached));
  else e.respondWith(cached().then(r => r || fetch(e.request)));
});
