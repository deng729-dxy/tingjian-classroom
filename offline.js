// 听见课堂 · 轻量级原生 Cache API 离线缓存
// 使用原生 window.caches ('tingjian-songs-v1') 并发缓存单首曲目资源，
// 并以 localStorage 极简索引判断缓存状态，不阻塞播歌、不依赖 Service Worker 激活。
(function () {
  const CACHE_NAME = 'tingjian-songs-v1';
  const INDEX_KEY = 'tj-offline-songs-v1';
  const HAS_CACHE_API = typeof window !== 'undefined' && 'caches' in window;

  const style = document.createElement('style');
  style.textContent = `
  .tj-offline-chip{display:inline-flex;align-items:center;gap:5px;padding:7px 12px;border-radius:9px;
    border:1px solid #dce5dd;background:#ffffff;color:#14624e;font:500 12.5px/1.2 system-ui,-apple-system,"PingFang SC",sans-serif;
    cursor:pointer;box-shadow:0 2px 6px rgba(19,56,48,.04);transition:border-color .15s,background .15s,opacity .15s}
  .tj-offline-chip:hover{border-color:#9fc4b5;background:#f7fbf9}
  .tj-offline-chip[data-state="busy"]{cursor:progress;opacity:.8}
  .tj-offline-chip[data-state="done"]{border-color:rgba(31,122,99,.45);color:#14624e;background:#e4f4ed}
  .tj-offline-chip[data-state="unsupported"]{background:#f1f5f3;color:#8c9c95;border-color:#dce5dd;cursor:not-allowed;opacity:.75}
  .tj-offline-msg{width:100%;margin:6px 0 0;font:12px/1.6 system-ui,sans-serif;color:#5f746b;white-space:pre-line;display:none}`;
  document.head.appendChild(style);

  const host = document.getElementById('tbGroupShare') || document.querySelector('.header-actions') || document.querySelector('main header') || document.querySelector('header') || document.body;
  const btn = document.createElement('button');
  btn.id = 'tjOfflineBtn';
  btn.type = 'button';
  btn.className = 'tj-offline-chip';
  btn.textContent = '离线缓存';
  const msg = document.createElement('p');
  msg.id = 'tjOfflineMsg';
  msg.className = 'tj-offline-msg';
  host.append(btn);
  (document.querySelector('main header') || host).after(msg);

  let msgTimer = null;
  function say(text, durationMs) {
    if (msgTimer) { clearTimeout(msgTimer); msgTimer = null; }
    msg.textContent = text || '';
    msg.style.display = text ? 'block' : 'none';
    if (text && durationMs) {
      msgTimer = setTimeout(() => { msg.textContent = ''; msg.style.display = 'none'; }, durationMs);
    }
  }

  // ---------- 轻量索引（仅存 songId -> { ts, urls }） ----------
  function readIndex() {
    try {
      const raw = localStorage.getItem(INDEX_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
  }

  function writeIndex(index) {
    try { localStorage.setItem(INDEX_KEY, JSON.stringify(index)); } catch {}
  }

  function isSongCached(songId) {
    if (!HAS_CACHE_API || !songId) return false;
    return Boolean(readIndex()[songId]);
  }

  function getActiveSong() {
    return (typeof selectedSong !== 'undefined' && selectedSong && selectedSong.id) ? selectedSong : null;
  }

  let running = false;

  function refreshButton(song) {
    const target = song || getActiveSong();
    if (!HAS_CACHE_API) {
      btn.dataset.state = 'unsupported';
      btn.setAttribute('aria-disabled', 'true');
      btn.title = '当前环境不支持浏览器离线缓存（请使用 HTTPS 或 localhost）';
      btn.textContent = '离线缓存';
      return;
    }
    btn.removeAttribute('aria-disabled');
    if (running) return;
    if (target && isSongCached(target.id)) {
      btn.dataset.state = 'done';
      btn.title = '该曲目已离线缓存，点击可清除';
      btn.textContent = '已缓存（点击可清除）';
    } else {
      btn.dataset.state = '';
      btn.title = '将当前曲目的音频、谱图与数据缓存到本机';
      btn.textContent = '离线缓存';
    }
  }

  function songBase(song) {
    return song.base || ('library/' + song.id + '/');
  }

  function withRev(url, song) {
    if (!song) return url;
    const params = [];
    if (song.mediaRevision) params.push('v=' + encodeURIComponent(song.mediaRevision));
    if (song.materialUpdatedAt) params.push('t=' + encodeURIComponent(song.materialUpdatedAt));
    if (!params.length) return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + params.join('&');
  }

  function audioUrl(song, file) {
    const path = songBase(song) + file;
    if (typeof window.tjMediaUrl === 'function') return window.tjMediaUrl(path, song);
    return withRev(path, song);
  }

  function collectSongUrls(song) {
    const base = songBase(song);
    const urls = [];
    const add = u => {
      if (!u) return;
      try { urls.push(new URL(u, location.href).href); } catch {}
    };

    // 1. 双轨音频（与页面 <audio> 地址保持一致）
    add(audioUrl(song, 'accompaniment.m4a'));
    add(audioUrl(song, 'vocals.m4a'));

    // 2. 核心 JSON 数据
    if (song.gridTimelineRevision) add(base + 'grid-timeline.json?v=' + encodeURIComponent(song.gridTimelineRevision));
    else add(base + 'grid-timeline.json');
    add(base + 'score-map.json' + (song.scoreRevision ? '?v=' + encodeURIComponent(song.scoreRevision) : ''));
    const tlRev = song.timelineRevision || song.scoreRevision || '';
    add(base + 'timeline.json' + (tlRev ? '?v=' + encodeURIComponent(tlRev) : ''));
    add(base + 'follow-path.json' + (song.manualFollowRevision ? '?v=' + encodeURIComponent(song.manualFollowRevision) : ''));
    add(base + 'annotations.json');
    add(withRev(base + 'lyrics.json', song));

    // 3. 简谱图片（优先从曲目元数据与当前已渲染谱页收集，避免额外串行拉取）
    const imgSet = new Set();
    if (song.scoreImages && typeof song.scoreImages === 'object') {
      for (const k of Object.keys(song.scoreImages)) {
        imgSet.add(song.scoreImages[k] || k);
      }
    }
    if (song.firstScorePage) imgSet.add(song.firstScorePage);
    document.querySelectorAll('#scores .page img').forEach(img => {
      const src = img.currentSrc || img.getAttribute('src');
      if (src) add(src);
    });
    if (!imgSet.size && !document.querySelector('#scores .page img')) {
      imgSet.add(song.id === 'builtin' ? 'score-1.jpg' : 'page-1.jpg');
    }
    for (const p of imgSet) add(withRev(base + p, song));

    return Array.from(new Set(urls));
  }

  async function cacheOneUrl(cache, url) {
    const hit = await cache.match(url);
    if (hit) return true;
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res || !res.ok) return false;
      await cache.put(url, res.clone());
      return true;
    } catch {
      return false;
    }
  }

  async function cacheCurrentSong(song) {
    running = true;
    btn.dataset.state = 'busy';
    try {
      const urls = collectSongUrls(song);
      const total = urls.length;
      if (!total) {
        say('未找到可缓存的曲目资源。', 4000);
        return;
      }
      let done = 0;
      const stored = [];
      btn.textContent = '缓存中 0/' + total;

      const cache = await caches.open(CACHE_NAME);
      await Promise.all(urls.map(async url => {
        const ok = await cacheOneUrl(cache, url);
        if (ok) stored.push(url);
        done++;
        btn.textContent = '缓存中 ' + done + '/' + total;
      }));

      if (!stored.length) {
        say('缓存失败，请检查网络连接后重试。', 5000);
        return;
      }
      const index = readIndex();
      index[song.id] = { ts: Date.now(), urls: stored };
      writeIndex(index);
      say('《' + (song.title || song.id) + '》已离线缓存（' + stored.length + ' 项资源），下次播放将毫秒级命中本地缓存。', 5000);
    } catch (e) {
      say('缓存失败：' + (e && e.message ? e.message : '未知错误'), 5000);
    } finally {
      running = false;
      refreshButton(song);
    }
  }

  async function clearSongCache(song) {
    running = true;
    btn.dataset.state = 'busy';
    btn.textContent = '清除中…';
    try {
      const index = readIndex();
      const entry = index[song.id];
      const urls = (entry && Array.isArray(entry.urls)) ? entry.urls : collectSongUrls(song);
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(urls.map(u => cache.delete(u).catch(() => {})));
      delete index[song.id];
      writeIndex(index);
      say('已清除《' + (song.title || song.id) + '》的离线缓存。', 3500);
    } catch (e) {
      say('清除缓存失败：' + (e && e.message ? e.message : '未知错误'), 4000);
    } finally {
      running = false;
      refreshButton(song);
    }
  }

  btn.addEventListener('click', () => {
    if (!HAS_CACHE_API) {
      say('当前环境不支持浏览器离线缓存（常见于非 HTTPS 局域网地址或受限内置浏览器），请使用 HTTPS 或本机 localhost 访问。', 6000);
      return;
    }
    if (running) return;
    const song = getActiveSong();
    if (!song) {
      say('请先选择一首曲目。', 3000);
      return;
    }
    if (isSongCached(song.id)) clearSongCache(song);
    else cacheCurrentSong(song);
  });

  // ---------- 毫秒级优先读取缓存接口（未命中无缝回退网络） ----------
  window.tjIsSongCached = isSongCached;
  window.tjRefreshOfflineButton = refreshButton;

  window.tjInvalidateSongCaches = async function (song) {
    const songId = typeof song === 'string' ? song : song?.id;
    if (!songId) return;
    try {
      const index = readIndex();
      if (index[songId]) {
        delete index[songId];
        writeIndex(index);
      }
      refreshButton(typeof song === 'object' ? song : null);
    } catch {}
    if (!HAS_CACHE_API) return;
    const needle = '/' + songId + '/';
    try {
      const names = await caches.keys();
      await Promise.all(names.map(async name => {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        await Promise.all(reqs.filter(r => r.url.includes(needle)).map(r => cache.delete(r)));
      }));
    } catch {}
    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'tj-purge-song', songId });
      }
    } catch {}
  };

  window.tjCachedFetch = async function (url, opts) {
    if (HAS_CACHE_API) {
      try {
        const cache = await caches.open(CACHE_NAME);
        const abs = new URL(url, location.href).href;
        const hit = (await cache.match(abs)) || (await cache.match(abs, { ignoreSearch: true }));
        if (hit) return hit;
      } catch {}
    }
    return fetch(url, opts);
  };

  const activeBlobUrls = [];
  window.tjRevokeAudioBlobs = function () {
    while (activeBlobUrls.length) {
      try { URL.revokeObjectURL(activeBlobUrls.pop()); } catch {}
    }
  };

  window.tjResolveCachedAudio = async function (url) {
    if (!HAS_CACHE_API || !url) return null;
    // 若 Service Worker 已接管，由 SW 直接按 Range 206 响应，无需主线程生成 Blob URL
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) return null;
    const song = getActiveSong();
    if (!song || !isSongCached(song.id)) return null;
    try {
      const cache = await caches.open(CACHE_NAME);
      const abs = new URL(url, location.href).href;
      const hit = (await cache.match(abs)) || (await cache.match(abs, { ignoreSearch: true }));
      if (!hit) return null;
      const blob = await hit.blob();
      const objUrl = URL.createObjectURL(blob);
      activeBlobUrls.push(objUrl);
      return objUrl;
    } catch { return null; }
  };

  // 兼容旧调用点，不再后台自动全量下载拖慢切歌
  window.tjAutoCacheSong = function (song) { refreshButton(song); };

  // 立即初始化按钮状态（不等待 Service Worker）
  refreshButton();

  // Service Worker 仅作为后台增强注册，失败或不可用不影响按钮与 Cache API 使用
  if ('serviceWorker' in navigator && HAS_CACHE_API) {
    const regSw = () => navigator.serviceWorker.register('sw.js').catch(() => {});
    if (document.readyState === 'complete') regSw();
    else window.addEventListener('load', regSw, { once: true });
  }
})();
