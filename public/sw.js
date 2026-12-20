/* 注音拼音挑戰 — Service Worker
 * - 安裝時預先快取「程式外殼」（html、打包後的 js/css、圖示），之後可離線開啟
 * - 模型與音效等大型素材：載入遊戲後由頁面通知 WARM，在背景慢慢補進快取；沒補完的素材第一次用到時也會自動存起來
 * - 清單由 vite 建置時產生的 /precache-manifest.json 提供，版本號隨內容改變，舊快取會自動清掉
 */
const PREFIX = 'zhuyin-';
const META = 'zhuyin-meta'; // 記錄「目前啟用的快取版本」，SW 被瀏覽器休眠重啟後離線也讀得到
let manifestPromise = null;

function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch('/precache-manifest.json', { cache: 'no-store' }).then((r) => {
      if (!r.ok) throw new Error('manifest ' + r.status);
      return r.json();
    });
  }
  return manifestPromise;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const m = await loadManifest();
      const cache = await caches.open(PREFIX + m.version);
      await cache.addAll(m.shell);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const m = await loadManifest().catch(() => null);
      if (m) {
        const meta = await caches.open(META);
        await meta.put('/__version', new Response(m.version));
        const keep = new Set([META, PREFIX + m.version]);
        const names = await caches.keys();
        await Promise.all(names.filter((n) => n.startsWith(PREFIX) && !keep.has(n)).map((n) => caches.delete(n)));
      }
      await self.clients.claim();
    })()
  );
});

async function currentVersion() {
  const meta = await caches.open(META);
  const hit = await meta.match('/__version');
  if (hit) return hit.text();
  return (await loadManifest()).version;
}

async function currentCache() {
  return caches.open(PREFIX + (await currentVersion()));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'HEAD') {
    // 「檔案存在嗎」的探測（例如選用的角色模型）：離線時用快取回答
    event.respondWith(headFromCache(req));
    return;
  }
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) {
    // <audio> 等媒體元素會用分段請求：快取有完整檔就切出對應區段回覆（離線也能播），沒有就交給網路
    event.respondWith(rangeFromCache(req));
    return;
  }
  if (url.pathname === '/sw.js' || url.pathname === '/precache-manifest.json') return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirstShell(req));
    return;
  }
  event.respondWith(cacheFirst(req));
});

async function headFromCache(req) {
  try {
    return await fetch(req);
  } catch (err) {
    const cache = await currentCache().catch(() => null);
    const hit = cache && (await cache.match(req.url, { ignoreVary: true }));
    if (hit) return new Response(null, { status: 200, headers: hit.headers });
    throw err;
  }
}

async function rangeFromCache(req) {
  const cache = await currentCache().catch(() => null);
  const hit = cache && (await cache.match(req.url, { ignoreVary: true }));
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!hit || !m) return fetch(req);
  const blob = await hit.blob();
  const size = blob.size;
  let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  let end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  }
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': hit.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
    },
  });
}

// 頁面：先連網（拿到最新版），失敗或太慢就用快取的外殼
async function networkFirstShell(req) {
  const cache = await currentCache().catch(() => null);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
    ]);
    if (res.ok && cache) cache.put('/', res.clone());
    return res;
  } catch {
    const hit = cache && (await cache.match('/', { ignoreVary: true }));
    if (hit) return hit;
    return fetch(req);
  }
}

// 其他靜態檔：快取優先，沒有才連網並存起來
async function cacheFirst(req) {
  const cache = await currentCache().catch(() => null);
  if (cache) {
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
  }
  const res = await fetch(req);
  if (res.ok && res.status === 200 && cache) cache.put(req, res.clone());
  return res;
}

// 背景補齊大型素材（每次最多 4 個同時下載，失敗的略過，下次再補）
async function warmMedia() {
  const m = await loadManifest();
  const cache = await currentCache();
  const queue = [];
  for (const url of m.media) {
    if (!(await cache.match(url))) queue.push(url);
  }
  async function worker() {
    while (queue.length) {
      const url = queue.shift();
      try {
        const res = await fetch(url);
        if (res.ok && res.status === 200) await cache.put(url, res);
      } catch {
        /* 離線或失敗：略過 */
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'WARM') {
    event.waitUntil(warmMedia());
  }
});
