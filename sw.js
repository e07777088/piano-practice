// 离线缓存（由 tools/make_sw.py 生成，不要手改 sw.js）
// 第一次联网打开时把所有文件存到平板上；之后没网也能用。有网时会在后台拿新版本，下次打开生效。
const VERSION = '9aa03fe82c';
const CACHE = 'piano-' + VERSION;
const FILES = [
 "./",
 "index.html",
 "manifest.webmanifest",
 "css/style.css",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "js/main.js",
 "js/modules/audio.js",
 "js/modules/clock.js",
 "js/modules/fx.js",
 "js/modules/input.js",
 "js/modules/metronome.js",
 "js/modules/mic.js",
 "js/modules/rainbow.js",
 "js/modules/recorder.js",
 "js/modules/render.js",
 "js/modules/report.js",
 "js/modules/score.js",
 "js/modules/settings.js",
 "js/modules/song.js",
 "js/modules/ui.js",
 "js/modules/wait.js",
 "songs/huazhiwu.json",
 "songs/huazhiwu.svg",
 "songs/index.json",
 "songs/kanong.json",
 "songs/kanong.svg",
 "songs/niaozhishi.json",
 "songs/niaozhishi.svg",
 "songs/staygold.json",
 "songs/staygold.svg",
 "songs/tiankong.json",
 "songs/tiankong.svg",
 "songs/yuandai.json",
 "songs/yuandai.svg",
 "sounds/33.mp3",
 "sounds/36.mp3",
 "sounds/39.mp3",
 "sounds/42.mp3",
 "sounds/45.mp3",
 "sounds/48.mp3",
 "sounds/51.mp3",
 "sounds/54.mp3",
 "sounds/57.mp3",
 "sounds/60.mp3",
 "sounds/63.mp3",
 "sounds/66.mp3",
 "sounds/69.mp3",
 "sounds/72.mp3",
 "sounds/75.mp3",
 "sounds/78.mp3",
 "sounds/81.mp3",
 "sounds/84.mp3",
 "sounds/87.mp3",
 "sounds/90.mp3",
 "sounds/93.mp3",
 "sounds/96.mp3",
 "sounds/99.mp3"
];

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
