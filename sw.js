const V = 'fl69-v2', FILES = ['./', 'index.html', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('fl69-') && n !== V).map(n => caches.delete(n))))));
self.addEventListener('fetch', e => e.request.method === 'GET' && e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))));
