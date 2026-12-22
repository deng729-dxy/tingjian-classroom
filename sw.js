// 听见课堂 · 离线缓存层
// 目的：把谱面、节奏数据、歌词与双轨音频缓存在本机（手机/教室电脑），
// 换歌回来、断网、Pages 缓存过期时都不再重新下载。
// 资源与音频分开版本：升级脚本缓存时不必让用户重下几十兆音频。
const AUDIO_VERSION = 'v4';
const ASSET_VERSION = 'v20261221';
const AUDIO = 'tj-audio-' + AUDIO_VERSION;
const ASSET = 'tj-asset-' + ASSET_VERSION;
const SONGS_CACHE = 'tingjian-songs-v1';
const DEV = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(self.location.hostname);
// 公开站音频走 jsDelivr：国内实测 200~300KB/s，GitHub Pages 只有 10~60KB/s。
// 这些 CDN 上的音频同样要能被缓存，否则断网和换歌会退回慢线路。
const CDN_HOSTS = ['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'testingcf.jsdelivr.net'];

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.indexOf('tj-') === 0 && k !== AUDIO && k !== ASSET && k !== SONGS_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const data = event.data || {};
  // 页面侧不要自己写死缓存名：v1→v2 时两边不同步，导致“缓存了却永远命中不了”，
  // 表现为点播后一直转圈、音频永远走网络。
  if (data.type === 'tj-names') {
    if (event.source) event.source.postMessage({ type: 'tj-names', version: AUDIO_VERSION, audio: AUDIO, asset: ASSET });
  }
  if (data.type === 'tj-clear') {
    event.waitUntil((async () => {
      await caches.delete(AUDIO);
      await caches.delete(ASSET);
      if (event.source) event.source.postMessage({ type: 'tj-cleared' });
    })());
  }
  if (data.type === 'tj-purge-song' && data.songId) {
    const needle = '/' + data.songId + '/';
    event.waitUntil((async () => {
      const names = await caches.keys();
      await Promise.all(names.map(async name => {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        await Promise.all(reqs.filter(r => r.url.includes(needle)).map(r => cache.delete(r)));
      }));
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
function isHtml(path) { return /\.html?$/i.test(path); }

async function matchSongsCache(url) {
  try {
    const hasT = /[?&]t=/.test(url);
    const sc = await caches.open(SONGS_CACHE);
    return (await sc.match(url)) || (!hasT ? await sc.match(url, { ignoreSearch: true }) : null) || null;
  } catch (e) { return null; }
}

async function cacheFirst(name, req) {
  const songHit = await matchSongsCache(req.url);
  if (songHit) return songHit;
  const hasT = /[?&]t=/.test(req.url);
  const cache = await caches.open(name);
  let hit = await cache.match(req.url);
  if (!hit && !hasT) {
    // Fallback match ignoring query string if exact versioned key not present.
    hit = await cache.match(req.url, { ignoreSearch: true });
  }
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req.url, res.clone()).catch(() => {});
  return res;
}

// 线上会每 15 秒轮询 library-state.json?v=时间戳，查询串每次都变；
// 若按完整 URL 存缓存，一节课下来会堆出上千条。这里按“路径”归一化存，
// 只保留最新一份：有网优先拉取最新，断网时回退到单曲离线缓存或本地缓存。
async function networkFirstJson(req) {
  const url = new URL(req.url);
  const key = url.origin + url.pathname;
  const cache = await caches.open(ASSET);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch (error) {
    const songHit = await matchSongsCache(req.url);
    if (songHit) return songHit;
    const hit = await cache.match(key);
    return hit || offlineAnswer(req);
  }
}

async function networkFirst(name, req) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req.url, res.clone()).catch(() => {});
    return res;
  } catch (error) {
    const hit = (await cache.match(req.url)) || (await cache.match(req.url, { ignoreSearch: true }));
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

// 音频：整首已缓存时按 Range 回 206 切片，浏览器才会认为“可拖动”。
// 任何异常都退回网络请求，避免一次响应失败被浏览器判成“格式不支持”。
async function audioResponse(req, fromCdn) {
  try {
    const songHit = await matchSongsCache(req.url);
    if (songHit) return await sliceFromCache(songHit, req);
    // 本机教师端（127.0.0.1）未手动离线缓存时一律走原路径
    if (DEV && !fromCdn) return fetch(req);
    const cache = await caches.open(AUDIO);
    let hit = await cache.match(req.url);
    if (!hit) hit = await cache.match(req.url, { ignoreSearch: true });
    if (hit) {
      const size = Number(hit.headers.get('Content-Length') || 0);
      if (size) return await sliceFromCache(hit, req);
    }
    const res = await fetch(req);
    // 整首（没有 Range）拿到 200 时顺手存起来，第一次听就有离线副本。
    if (fromCdn && res && res.status === 200 && !req.headers.get('range')) {
      cache.put(req.url, res.clone()).catch(() => {});
    }
    return res;
  } catch (error) {
    return fetch(req);
  }
}

async function sliceFromCache(cached, req) {
  const type = cached.headers.get('Content-Type') || 'audio/mp4';
  const range = req.headers.get('Range') || req.headers.get('range');
  const blob = await cached.blob();
  // 页面给 <audio> 设了 crossOrigin="anonymous"（否则 Web Audio 会把跨域音源静音），
  // 这些请求就是 CORS 模式，SW 合成出来的响应必须自带 ACAO，否则离线时音频被判为无效。
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' };
  if (!range) {
    return new Response(blob, { status: 200, headers: { ...cors, 'Content-Type': type, 'Content-Length': String(blob.size), 'Accept-Ranges': 'bytes' } });
  }
  const total = blob.size;
  const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  let start = m[1] ? Number(m[1]) : 0;
  let end = m[2] ? Number(m[2]) : total - 1;
  if (!Number.isFinite(start) || start >= total) {
    return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': 'bytes */' + total } });
  }
  if (!Number.isFinite(end) || end > total - 1) end = total - 1;
  const chunk = blob.slice(start, end + 1, type);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      ...cors,
      'Content-Type': type,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
      'Content-Length': String(chunk.size),
      'Accept-Ranges': 'bytes',
      'X-TJ-SW': 'slice'
    }
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  const path = url.pathname;
  const sameOrigin = url.origin === self.location.origin;
  const fromCdn = !sameOrigin && CDN_HOSTS.indexOf(url.hostname) >= 0;

  if (!sameOrigin && !fromCdn) return;
  if (fromCdn) {
    // 音频与简谱图片保持 Cache-First；代码与 JSON 清单统一 Network-First
    if (isAudio(path)) event.respondWith(audioResponse(req, true));
    else if (isBinary(path)) event.respondWith(cacheFirst(ASSET, req));
    else if (isCode(path)) event.respondWith(networkFirst(ASSET, req));
    else if (isJson(path)) event.respondWith(networkFirstJson(req));
    return;
  }

  if (req.mode === 'navigate' || isHtml(path)) { event.respondWith(networkFirst(ASSET, req)); return; }
  // 本机教师端用接口取列表：网络优先，断网时回退缓存，避免曲目列表空白。
  if (path === '/api/songs' || path === '/api/library-state') { event.respondWith(networkFirstJson(req)); return; }
  if (isAudio(path)) { event.respondWith(audioResponse(req, false)); return; }
  if (isBinary(path)) { event.respondWith(cacheFirst(ASSET, req)); return; }
  if (isJson(path)) { event.respondWith(networkFirstJson(req)); return; }
  if (isCode(path)) { event.respondWith(networkFirst(ASSET, req)); return; }
});
