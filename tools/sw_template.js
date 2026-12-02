// 离线缓存（由 tools/make_sw.py 生成，不要手改 sw.js）
// 第一次联网打开时把所有文件存到平板上；之后没网也能用。有网时会在后台拿新版本，下次打开生效。
const VERSION = '__VERSION__';
const CACHE = 'piano-' + VERSION;
const FILES = __FILES__;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('piano-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (new URL(req.url).pathname.includes('/rec/')) {    // 录音下载：从 rec-store 里拿
    e.respondWith(caches.open('rec-store').then(c => c.match(req.url)).then(r => r || new Response('录音已经不在了，请重新录', { status: 404 })));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || new Response('离线且没有缓存', { status: 503 });
  }));
});
