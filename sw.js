// 听见课堂 · 离线缓存层
// 目的：把谱面、节奏数据、歌词与双轨音频缓存在本机（手机/教室电脑），
// 换歌回来、断网、Pages 缓存过期时都不再重新下载。
const VERSION = 'v1';
const AUDIO = 'tj-audio-' + VERSION;
const ASSET = 'tj-asset-' + VERSION;
const DEV = ['127.0.0.1', 'localhost', '::1'].includes(self.location.hostname);

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.indexOf('tj-') === 0 && k !== AUDIO && k !== ASSET).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'tj-clear') {
    event.waitUntil((async () => {
      await caches.delete(AUDIO);
      await caches.delete(ASSET);
      if (event.source) event.source.postMessage({ type: 'tj-cleared' });
    })());
  }
  if (data.type === 'tj-stats') {
    event.waitUntil((async () => {
      const report = { audio: 0, asset: 0, bytes: 0 };
      for (const name of [AUDIO, ASSET]) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        report[name === AUDIO ? 'audio' : 'asset'] = keys.length;
        for (const req of keys) {
          const res = await cache.match(req);
          if (!res) continue;
          const len = Number(res.headers.get('Content-Length') || 0);
          report.bytes += len;
        }
      }
      if (event.source) event.source.postMessage({ type: 'tj-stats', report });
    })());
  }
});

function isAudio(path) { return /\.(m4a|mp3|aac|wav)$/i.test(path); }
function isBinary(path) { return /\.(webp|jpg|jpeg|png|pdf|ico)$/i.test(path); }
function isJson(path) { return /\.json$/i.test(path); }
function isCode(path) { return /\.(js|css)$/i.test(path); }

async function cacheFirst(name, req) {
  const cache = await caches.open(name);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req.url, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(name, req) {
  const cache = await caches.open(name);
  const hit = await cache.match(req.url);
  const update = fetch(req).then(res => {
    if (res && res.ok) cache.put(req.url, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (hit) return hit;
  return (await update) || offlineAnswer(req);
}

async function networkFirst(name, req) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req.url, res.clone()).catch(() => {});
    return res;
  } catch (error) {
    const hit = await cache.match(req.url);
    return hit || offlineAnswer(req);
  }
}

function offlineAnswer(req) {
  if (req.mode === 'navigate') {
    return new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>离线</title><body style="font:16px/1.7 system-ui;padding:2rem;color:#333">' +
      '<h2>本机还没有缓存这个页面</h2><p>请先联网打开一次，或在「离线缓存」里把曲目缓存下来。</p></body>',
      { status: 200, headers: { 'Content-Type': 'text/html;charset=utf-8' } }
    );
  }
  return new Response('', { status: 504, statusText: 'Offline' });
}

// 音频：缓存整首后，按 Range 从本地切片返回（播放器只认 206）。
async function audioResponse(req) {
  const cache = await caches.open(AUDIO);
  const hit = await cache.match(req.url);
  if (hit) return sliceFromCache(hit, req);

  const res = await fetch(req);
  const range = res.headers.get('Content-Range') || '';
  const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range);
  const whole = res.status === 200 || (m && Number(m[1]) === 0 && Number(m[2]) === Number(m[3]) - 1);
  if (whole) {
    const type = res.headers.get('Content-Type') || 'audio/mp4';
    // 边播边存：不阻塞正在播放的请求，后台把完整文件写进缓存。
    res.clone().arrayBuffer().then(buf => {
      const body = new Response(buf, {
        status: 200,
        headers: { 'Content-Type': type, 'Content-Length': String(buf.byteLength), 'Accept-Ranges': 'bytes' }
      });
      return cache.put(req.url, body);
    }).catch(() => {});
  }
  return res;
}

async function sliceFromCache(cached, req) {
  const type = cached.headers.get('Content-Type') || 'audio/mp4';
  const range = req.headers.get('Range') || req.headers.get('range');
  if (!range) {
    if (cached.status === 200) return cached;
    return new Response(await cached.arrayBuffer(), {
      status: 200, headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes' }
    });
  }
  const buf = await cached.arrayBuffer();
  const total = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  let start = m[1] ? Number(m[1]) : 0;
  let end = m[2] ? Number(m[2]) : total - 1;
  if (!Number.isFinite(start) || start >= total) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + total } });
  }
  if (!Number.isFinite(end) || end > total - 1) end = total - 1;
  const chunk = buf.slice(start, end + 1);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': type,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
      'Content-Length': String(chunk.byteLength),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  if (req.mode === 'navigate') { event.respondWith(networkFirst(ASSET, req)); return; }
  if (isAudio(path)) { event.respondWith(audioResponse(req)); return; }
  if (isBinary(path)) { event.respondWith(cacheFirst(ASSET, req)); return; }
  if (isJson(path)) { event.respondWith(staleWhileRevalidate(ASSET, req)); return; }
  if (isCode(path)) { event.respondWith(DEV ? networkFirst(ASSET, req) : staleWhileRevalidate(ASSET, req)); return; }
});
