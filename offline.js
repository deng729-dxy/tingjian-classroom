// 听见课堂 · 离线缓存面板
// 把整本曲库的谱面与双轨音频存进本机缓存，上课时直接读本地，不再等网络。
(function () {
  const AUDIO = 'tj-audio-v1';
  const ASSET = 'tj-asset-v1';
  const doneKey = 'tj-offline-done';
  if (!('serviceWorker' in navigator) || !('caches' in self)) return;

  const style = document.createElement('style');
  style.textContent = `
  #tjOfflineWrap{position:fixed;left:12px;bottom:12px;z-index:9999;font:13px/1.5 system-ui,-apple-system,"PingFang SC",sans-serif}
  #tjOfflineBtn{display:flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid rgba(0,0,0,.12);
    background:rgba(255,255,255,.94);color:#333;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.12);backdrop-filter:blur(6px)}
  #tjOfflineBtn[data-state="busy"]{cursor:progress;color:#666}
  #tjOfflineBtn[data-state="done"]{border-color:rgba(34,139,84,.35);color:#1c7a4a}
  #tjOfflineMsg{position:fixed;left:12px;bottom:56px;max-width:min(78vw,360px);padding:8px 11px;border-radius:10px;
    background:rgba(30,30,30,.92);color:#fff;font:12px/1.55 system-ui,sans-serif;display:none;white-space:pre-line}
  @media (prefers-color-scheme:dark){
    #tjOfflineBtn{background:rgba(40,40,40,.94);color:#eee;border-color:rgba(255,255,255,.16)}
  }`;
  document.head.appendChild(style);

  const wrap = document.createElement('div');
  wrap.id = 'tjOfflineWrap';
  const btn = document.createElement('button');
  btn.id = 'tjOfflineBtn';
  btn.type = 'button';
  const msg = document.createElement('div');
  msg.id = 'tjOfflineMsg';
  wrap.appendChild(btn);
  document.body.appendChild(wrap);
  document.body.appendChild(msg);

  const say = text => { msg.textContent = text; msg.style.display = text ? 'block' : 'none'; };
  const mb = n => (n / 1048576).toFixed(1) + ' MB';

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

  async function store(name, url) {
    const cache = await caches.open(name);
    const hit = await cache.match(url);
    if (hit) {
      const len = Number(hit.headers.get('Content-Length') || 0);
      return len;
    }
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return 0;
    const buf = await res.arrayBuffer();
    const type = res.headers.get('Content-Type') || (url.indexOf('.m4a') >= 0 ? 'audio/mp4' : 'application/octet-stream');
    await cache.put(url, new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Content-Length': String(buf.byteLength),
        'Accept-Ranges': 'bytes'
      }
    }));
    return buf.byteLength;
  }

  async function cacheSong(song) {
    const base = songBase(song);
    let bytes = 0;
    // 节奏地图先存，谱页再存，最后音频（和在线播放一个优先级）
    try {
      const r = await fetch(base + 'score-map.json', { cache: 'no-store' });
      if (r.ok) {
        const text = await r.text();
        bytes += await store(ASSET, base + 'score-map.json');
        let parsed = null;
        try { parsed = JSON.parse(text); } catch (e) {}
        bytes += await store(ASSET, base + 'follow-path.json');
        bytes += await store(ASSET, base + 'lyrics.json');
        for (const page of pagesOf(song, parsed)) {
          try { bytes += await store(ASSET, base + page); } catch (e) {}
        }
      }
    } catch (e) {}
    const audio = [base + 'accompaniment.m4a', base + 'vocals.m4a'];
    for (const file of audio) {
      try { bytes += await store(AUDIO, withRev(file, song)); } catch (e) {}
    }
    return bytes;
  }

  async function refreshLabel() {
    let cached = 0;
    try {
      const cache = await caches.open(AUDIO);
      const keys = await cache.keys();
      cached = keys.filter(k => /accompaniment\.m4a/.test(k.url)).length;
    } catch (e) {}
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
      if (navigator.storage && navigator.storage.persist) {
        try { await navigator.storage.persist(); } catch (e) {}
      }
      const songs = await catalog();
      if (!songs.length) { say('没有读到曲目列表，请先联网打开一次。'); return; }
      let total = 0, index = 0;
      for (const song of songs) {
        index++;
        const name = song.title || song.displayLabel || song.id;
        say('缓存 ' + index + '/' + songs.length + ' · ' + name + '\n已存 ' + mb(total));
        btn.textContent = '缓存中 ' + index + '/' + songs.length;
        const got = await cacheSong(song);
        total += got;
      }
      localStorage.setItem(doneKey, String(Date.now()));
      say('已缓存 ' + songs.length + ' 首，共 ' + mb(total) + '\n以后上课点歌直接读本机，换歌回来也不用再下载。');
      setTimeout(() => say(''), 6000);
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

  async function boot() {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      if (reg && reg.active) refreshLabel(); else setTimeout(refreshLabel, 1500);
    } catch (e) {
      btn.textContent = '离线缓存不可用';
      btn.dataset.state = '';
    }
  }

  if (document.readyState === 'complete') boot();
  else window.addEventListener('load', boot);
})();
