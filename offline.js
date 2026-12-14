// 听见课堂 · 离线缓存面板
// 把整本曲库的谱面与双轨音频存进本机缓存，上课时直接读本地，不再等网络。
(function () {
  // 缓存名与 sw.js 保持一致（默认 v4），并向已激活的 Service Worker 确认。
  let AUDIO = 'tj-audio-v4';
  let ASSET = 'tj-asset-v4';
  const doneKey = 'tj-offline-done';
  if (!('serviceWorker' in navigator) || !('caches' in self)) return;

  const style = document.createElement('style');
  style.textContent = `
  .tj-offline-chip{display:inline-flex;align-items:center;gap:5px;padding:7px 12px;border-radius:9px;
    border:1px solid #dce5dd;background:#ffffff;color:#14624e;font:500 12.5px/1.2 system-ui,-apple-system,"PingFang SC",sans-serif;
    cursor:pointer;box-shadow:0 2px 6px rgba(19,56,48,.04);transition:border-color .15s,background .15s}
  .tj-offline-chip:hover{border-color:#9fc4b5;background:#f7fbf9}
  .tj-offline-chip[data-state="busy"]{cursor:progress;opacity:.75}
  .tj-offline-chip[data-state="done"]{border-color:rgba(31,122,99,.45);color:#14624e;background:#e4f4ed}
  .tj-offline-msg{width:100%;margin:6px 0 0;font:12px/1.6 system-ui,sans-serif;color:#5f746b;white-space:pre-line;display:none}`;
  document.head.appendChild(style);

  const host = document.querySelector('.header-actions') || document.querySelector('main header') || document.querySelector('header') || document.body;
  const btn = document.createElement('button');
  btn.id = 'tjOfflineBtn';
  btn.type = 'button';
  btn.className = 'tj-offline-chip';
  btn.textContent = '离线缓存';
  const msg = document.createElement('p');
  msg.id = 'tjOfflineMsg';
  msg.className = 'tj-offline-msg';
  host.prepend(btn);
  (document.querySelector('main header') || host).after(msg);

  const say = text => { msg.textContent = text; msg.style.display = text ? 'block' : 'none'; };
  const mb = n => (n / 1048576).toFixed(1) + ' MB';

  function askNames() {
    return new Promise(async resolve => {
      let target = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!target && navigator.serviceWorker && navigator.serviceWorker.ready) {
        try {
          const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 1000))]);
          target = reg && reg.active;
        } catch (e) {}
      }
      if (!target) return resolve();
      const onMessage = event => {
        const data = event.data || {};
        if (data.type !== 'tj-names') return;
        if (data.audio) AUDIO = data.audio;
        if (data.asset) ASSET = data.asset;
        navigator.serviceWorker.removeEventListener('message', onMessage);
        resolve();
      };
      navigator.serviceWorker.addEventListener('message', onMessage);
      target.postMessage({ type: 'tj-names' });
      setTimeout(() => { navigator.serviceWorker.removeEventListener('message', onMessage); resolve(); }, 1200);
    });
  }

  async function catalog() {
    try {
      const r = await fetch('catalog.json', { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch (e) {}
    try {
      const r = await fetch('/api/songs', { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch (e) {}
    return [];
  }

  function songBase(song) {
    return song.base || ('library/' + song.id + '/');
  }

  function withRev(url, song) {
    return song.mediaRevision ? url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(song.mediaRevision) : url;
  }

  // 必须和页面 <audio> 用完全相同的地址，否则缓存键对不上，等于白存。
  function audioUrl(song, file) {
    const path = songBase(song) + file;
    if (typeof window.tjMediaUrl === 'function') return window.tjMediaUrl(path, song);
    return withRev(path, song);
  }

  function pagesOf(song, map) {
    const out = [];
    const images = song.scoreImages && typeof song.scoreImages === 'object' ? song.scoreImages : null;
    if (images) {
      for (const key of Object.keys(images)) {
        const published = images[key] || key;
        out.push(published);
        if (published !== key) out.push(key);
      }
    }
    if (map && Array.isArray(map.pages)) {
      for (const p of map.pages) {
        if (out.indexOf(p) < 0) out.push(p);
        const webp = p.replace(/\.(jpg|jpeg|png)$/i, '.webp');
        if (webp !== p && out.indexOf(webp) < 0) out.push(webp);
      }
    }
    return out;
  }

  // CDN 在并发拉取时会偶发 429/连接中断；失败一次就静默跳过，
  // 结果是“显示缓存完成、其实少了两首”，所以这里重试三次再放弃。
  async function fetchRetry(url, tries) {
    const limit = tries || 3;
    for (let i = 0; i < limit; i++) {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (r.ok) return r;
        if (r.status !== 429 && r.status < 500) return r;
      } catch (e) {}
      await new Promise(resolve => setTimeout(resolve, 500 * (i + 1)));
    }
    return null;
  }

  async function store(name, url) {
    const cache = await caches.open(name);
    const hit = await cache.match(url);
    if (hit) return Number(hit.headers.get('Content-Length') || 0);
    const res = await fetchRetry(url);
    if (!res || !res.ok) return 0;
    const blob = await res.blob().catch(() => null);
    if (!blob) return 0;
    const type = res.headers.get('Content-Type') || (url.indexOf('.m4a') >= 0 ? 'audio/mp4' : 'application/octet-stream');
    await cache.put(url, new Response(blob, {
      status: 200,
      headers: {
        // 页面里 <audio> 带 crossOrigin="anonymous"，按 CORS 模式取；离线命中时
        // 若响应没有 ACAO，浏览器会当成失败，缓存了也放不出声。
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
        'Content-Type': type,
        'Content-Length': String(blob.size),
        'Accept-Ranges': 'bytes'
      }
    }));
    return blob.size;
  }

  let bytesSoFar = 0;
  let startedAt = 0;

  async function cacheSong(song) {
    const base = songBase(song);
    let bytes = 0;
    const add = n => { if (n > 0) { bytes += n; bytesSoFar += n; } };
    // 音频最大，先发出去和谱面并行抢带宽；两条音轨按顺序取，避免一次开四条
    // 大文件连接被 CDN 限流。谱页等节奏地图回来再按清单取。
    const audioJobs = (async () => {
      for (const file of ['accompaniment.m4a', 'vocals.m4a']) {
        add(await store(AUDIO, audioUrl(song, file)).catch(() => 0));
      }
    })();
    const mapJob = (async () => {
      try {
        const mapUrl = base + 'score-map.json' + (song.scoreRevision ? '?v=' + encodeURIComponent(song.scoreRevision) : '');
        const r = await fetch(mapUrl, { cache: 'no-store' });
        if (!r.ok) return;
        const text = await r.text();
        add(await store(ASSET, mapUrl));
        const manualUrl = base + 'follow-path.json' + (song.manualFollowRevision ? '?v=' + encodeURIComponent(song.manualFollowRevision) : '');
        add(await store(ASSET, manualUrl));
        add(await store(ASSET, base + 'annotations.json'));
        add(await store(ASSET, withRev(base + 'lyrics.json', song)));
        let parsed = null;
        try { parsed = JSON.parse(text); } catch (e) {}
        const pages = pagesOf(song, parsed);
        await Promise.all(pages.map(page => store(ASSET, withRev(base + page, song)).then(add).catch(() => {})));
      } catch (e) {}
    })();
    await Promise.all([mapJob, audioJobs]);
    return bytes;
  }

  async function countCached() {
    try {
      const cache = await caches.open(AUDIO);
      const keys = await cache.keys();
      return keys.filter(k => /accompaniment\.m4a/.test(k.url)).length;
    } catch (e) { return 0; }
  }

  async function refreshLabel() {
    await askNames();
    const cached = await countCached();
    const songs = await catalog();
    const total = songs.length || 0;
    if (!total) { btn.textContent = '离线缓存'; return; }
    if (cached >= total) {
      btn.dataset.state = 'done';
      btn.textContent = '已缓存 ' + cached + ' 首 · 可离线上课';
    } else {
      btn.dataset.state = '';
      btn.textContent = '离线缓存 (' + cached + '/' + total + ')';
    }
  }

  let running = false;
  async function run() {
    if (running) return;
    running = true;
    btn.dataset.state = 'busy';
    try {
      await askNames();
      if (navigator.storage && navigator.storage.persist) {
        try { await navigator.storage.persist(); } catch (e) {}
      }
      const songs = await catalog();
      if (!songs.length) { say('没有读到曲目列表，请先联网打开一次。'); return; }
      bytesSoFar = 0;
      startedAt = Date.now();
      let done = 0;
      const report = () => {
        const seconds = Math.max(1, (Date.now() - startedAt) / 1000);
        const speed = bytesSoFar / seconds / 1024;
        say('已缓存 ' + done + '/' + songs.length + ' 首 · ' + mb(bytesSoFar) +
            '\n平均 ' + speed.toFixed(0) + ' KB/s，可以边上课边存');
        btn.textContent = '缓存中 ' + done + '/' + songs.length;
      };
      const timer = setInterval(report, 800);
      // 两首并行：CDN 单连接通常跑不满带宽，开两条能快一倍左右。
      const queue = songs.slice();
      const worker = async () => {
        while (queue.length) {
          const song = queue.shift();
          try { await cacheSong(song); } catch (e) {}
          done++;
          report();
        }
      };
      await Promise.all([worker(), worker()]);
      clearInterval(timer);
      localStorage.setItem(doneKey, String(Date.now()));
      const seconds = Math.max(1, (Date.now() - startedAt) / 1000);
      const cached = await countCached();
      const missing = Math.max(0, songs.length - cached);
      say('已缓存 ' + cached + '/' + songs.length + ' 首，共 ' + mb(bytesSoFar) + '（' + (bytesSoFar / seconds / 1024).toFixed(0) + ' KB/s）' +
          (missing ? '\n还有 ' + missing + ' 首没取全，再点一次会只补这几首。' : '\n以后上课点歌直接读本机，换歌回来也不用再下载。'));
      setTimeout(() => say(''), 8000);
    } catch (e) {
      say('缓存中断：' + (e && e.message ? e.message : '未知错误') + '\n已缓存的部分仍然可用，再点一次可续传。');
    } finally {
      running = false;
      await refreshLabel();
    }
  }

  btn.addEventListener('click', () => { run(); });

  navigator.serviceWorker.addEventListener('message', event => {
    const data = event.data || {};
    if (data.type === 'tj-stats' && data.report) {
      say('音频 ' + data.report.audio + ' 个 · 资源 ' + data.report.asset + ' 个 · 约 ' + mb(data.report.bytes));
      setTimeout(() => say(''), 5000);
    }
  });

  // 首次访问时 Service Worker 尚未接管，页面外壳不会被自动缓存；
  // 这里按页面真实引用把 HTML/JS/CSS 主动存一份，断网后脚本才跑得起来。
  async function cacheShell() {
    await askNames();
    const cache = await caches.open(ASSET);
    const urls = [location.href];
    for (const s of document.querySelectorAll('script[src]')) urls.push(new URL(s.getAttribute('src'), location.href).href);
    // 公开站的脚本由页面里的装载器从 jsDelivr 取，DOM 里没有 script[src]；
    // 用装载器留下的清单把它们也存一份，断网时页面才不是空壳。
    if (Array.isArray(window.__TJ_ASSETS)) urls.push(...window.__TJ_ASSETS);
    for (const l of document.querySelectorAll('link[rel="stylesheet"][href]')) urls.push(new URL(l.getAttribute('href'), location.href).href);
    await Promise.all(urls.map(async u => {
      try {
        if (await cache.match(u)) return;
        const res = await fetch(u, { cache: 'no-store' });
        if (!res.ok) return;
        await cache.put(u, res.clone());
      } catch (e) {}
    }));
  }

  async function boot() {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      if (!(reg && reg.active)) await navigator.serviceWorker.ready;
      await askNames();
      await refreshLabel();
      await cacheShell();
    } catch (e) {
      btn.textContent = '离线缓存不可用';
      btn.dataset.state = '';
    }
  }

  const autoCached = new Set();
  const isLocalHost = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(location.hostname);
  // 边学边自动持久化缓存当前曲目：换歌再切回原歌时直接命中本地缓存，绝不重新下载。
  window.tjAutoCacheSong = function (song) {
    if (isLocalHost || running || !song || !song.id) return;
    const key = song.id + '|' + (song.mediaRevision || '') + '|' + (song.scoreRevision || '') + '|' + (song.manualFollowRevision || 0);
    if (autoCached.has(key)) return;
    autoCached.add(key);
    setTimeout(async () => {
      if (running) return;
      try {
        await askNames();
        if (navigator.storage && navigator.storage.persist) {
          try { await navigator.storage.persist(); } catch (e) {}
        }
        await cacheSong(song);
        await refreshLabel();
      } catch (e) {
        autoCached.delete(key);
      }
    }, 1800);
  };

  if (document.readyState === 'complete') boot();
  else window.addEventListener('load', boot);
})();
