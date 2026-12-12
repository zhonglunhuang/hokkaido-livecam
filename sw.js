/* 北海道雪球追景 service worker
   - app shell 預先快取（改版時改 VERSION，舊快取會在啟用時清掉）
   - data/cameras.json、spots.json：stale-while-revalidate；背景拿到內容不同的新資料時通知頁面（頁面只提示，不自動重載）
   - data/health.json：網路優先，3 秒逾時或離線才用快取（每日檢查結果第一次開啟就生效）
   - 地圖圖磚：只快取使用者實際看過的，有上限，不預抓
   - YouTube、攝影機圖片、縮圖：完全不經手，一律走網路 */
const VERSION = 'v1.0.4';
const SHELL = 'hk-shell-' + VERSION;
const DATA = 'hk-data-' + VERSION;
const TILES = 'hk-tiles-1';            // 圖磚快取跨版本沿用
const TILE_HOST = 'cyberjapandata.gsi.go.jp';
const TILE_MAX = 200, TILE_TTL = 7 * 864e5;

// 少了就不能運作的檔案：任何一個抓不到，安裝就失敗（下次再試）
const CORE = [
  './', 'index.html', 'tokens.css', 'styles.css', 'app.js', 'manifest.webmanifest',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/markercluster/leaflet.markercluster.js', 'vendor/markercluster/MarkerCluster.css'
];
// 少了也能運作的檔案：抓不到就略過
const OPTIONAL = [
  'img/paper-light.png', 'img/paper-dark.png', 'img/paper-light-1x.png', 'img/paper-dark-1x.png', 'img/paper-light-3x.png', 'img/paper-dark-3x.png',
  'icons/favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
  'data/cameras.json', 'data/spots.json', 'data/health.json'
].concat(['city', 'park', 'canal', 'night', 'lake', 'onsen', 'ski', 'ropeway', 'zoo', 'ice', 'snowfield'].map(s => 'img/scene-' + s + '.svg'));
const FONT = 'fonts/iansui-subset.woff2';

const fresh = url => new Request(url, { cache: 'reload' });   // 繞過 HTTP 快取，確保拿到新版

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(CORE.map(fresh));
    const data = await caches.open(DATA);
    const saveData = !!(self.navigator.connection && self.navigator.connection.saveData);
    const optional = saveData ? OPTIONAL : OPTIONAL.concat(FONT);   // 省流量時不預抓字型
    await Promise.all(optional.map(async url => {
      try {
        const res = await fetch(fresh(url));
        if (res.ok) await (url.startsWith('data/') ? data : shell).put(url, res);
      } catch (e) { /* 略過 */ }
    }));
    // 不在這裡 skipWaiting：由頁面上的「更新」按鈕決定何時切換
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL, DATA, TILES]);
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('hk-') && !keep.has(n)).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function shellFirst(request) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
  return res;
}

const offlinePage = msg => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>離線</title><p>' + msg + '</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

// 首頁（scope 根目錄或 index.html）：app shell 以快取為主（離線也能開）；沒有快取才走網路
async function navigation(request) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match('index.html');
  if (hit) return hit;
  try { return await fetch(request); }
  catch (e) { return offlinePage('目前沒有網路，而且這個網站還沒有被儲存到這支手機。請連上網路後再開一次。'); }
}

// 其他頁面（例如 demos/*.html、不存在的路徑）：照常走網路，回什麼就是什麼（含 404），也不寫進快取；
// 只有離線連不上時才退回一頁說明，附上回首頁的連結
async function otherPage(request) {
  try { return await fetch(request); }
  catch (e) { return offlinePage('目前沒有網路，這一頁沒有被儲存。<a href="' + self.registration.scope + '">回到北海道雪球追景</a>'); }
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(DATA);
  const hit = await cache.match(event.request, { ignoreSearch: true });
  const oldText = hit ? hit.clone().text().catch(() => null) : null;   // 要在把 hit 交給頁面之前先複製，之後 body 就被讀走了
  const update = fetch(event.request).then(async res => {
    if (!(res.ok && res.type === 'basic')) return res;   // 404 與錯誤回應不進快取
    const old = await oldText;
    const text = old == null ? null : await res.clone().text().catch(() => null);
    await cache.put(event.request.url.split('?')[0], res.clone());
    if (old != null && text != null && old !== text) {   // 這次畫面用的是舊資料，而新資料內容不同：告訴頁面
      const list = await self.clients.matchAll({ type: 'window' });
      list.forEach(c => c.postMessage({ type: 'DATA_UPDATED', url: event.request.url.split('?')[0] }));
    }
    return res;
  });
  if (hit) { event.waitUntil(update.catch(() => {})); return hit; }
  return update;
}

// health.json：網路優先。3 秒內沒回來（或離線、回錯誤）就先用快取；網路回應晚到時仍會寫進快取
const HEALTH_TIMEOUT = 3000;
async function networkFirst(event) {
  const cache = await caches.open(DATA);
  const key = event.request.url.split('?')[0];
  const net = fetch(event.request).then(async res => {
    if (res.ok && res.type === 'basic') await cache.put(key, res.clone());
    return res;
  });
  event.waitUntil(net.catch(() => {}));
  const timer = new Promise(resolve => setTimeout(resolve, HEALTH_TIMEOUT, null));
  const first = await Promise.race([net.catch(() => null), timer]);
  if (first && first.ok) return first;
  const hit = await cache.match(key);
  if (hit) return hit;
  return first || net;   // 沒有快取：等網路（失敗就讓頁面自己處理，health 是選用資料）
}

async function tile(event) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(event.request.url);
  if (hit) {
    const at = Number(hit.headers.get('x-hk-cached-at') || 0);
    if (Date.now() - at < TILE_TTL) return hit;
  }
  try {
    const res = await fetch(event.request);
    if (res.ok && res.type !== 'opaque') {
      const body = await res.clone().blob();
      const headers = new Headers({ 'Content-Type': res.headers.get('Content-Type') || 'image/png', 'x-hk-cached-at': String(Date.now()) });
      event.waitUntil(cache.put(event.request.url, new Response(body, { headers })).then(async () => {
        const keys = await cache.keys();
        if (keys.length > TILE_MAX) await Promise.all(keys.slice(0, keys.length - TILE_MAX).map(k => cache.delete(k)));
      }).catch(() => {}));
    }
    return res;
  } catch (e) {
    if (hit) return hit;   // 離線時過期的圖磚也比沒有好
    throw e;
  }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === TILE_HOST) { event.respondWith(tile(event)); return; }
  if (url.origin !== self.location.origin) return;                     // YouTube、縮圖、攝影機圖片：不經手
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return;
  const path = url.pathname.slice(scope.length);
  if (req.mode === 'navigate') { event.respondWith(path === '' || path === 'index.html' ? navigation(req) : otherPage(req)); return; }
  if (path === 'data/health.json') { event.respondWith(networkFirst(event)); return; }
  if (/^data\/[^/]+\.json$/.test(path)) { event.respondWith(staleWhileRevalidate(event)); return; }
  if (/^(index\.html|tokens\.css|styles\.css|app\.js|manifest\.webmanifest)$/.test(path) || /^(vendor|img|icons|fonts)\//.test(path) || path === '') {
    event.respondWith(shellFirst(req)); return;
  }
});
