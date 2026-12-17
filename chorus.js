// 听见声乐课堂 · 独立「合唱专栏」多声部同步播放模块（Web Audio API 统一时钟，tracks 数组动态扩展）
(function () {
  'use strict';

  const LS_PREFIX = 'tj_chorus_grid_';
  const sidebar = document.querySelector('aside.sidebar');
  const workspace = document.querySelector('main.workspace');
  const scoresEl = document.getElementById('scores');
  const footerEl = document.querySelector('footer.player-bar');
  if (!sidebar || !workspace || !scoresEl || !footerEl) return;

  // 1. 侧边栏独立「合唱专栏」分组
  const groupEl = document.createElement('div');
  groupEl.className = 'chorus-sidebar-group';
  groupEl.hidden = true;
  groupEl.innerHTML = `<p class="label chorus-label">合唱专栏</p><div class="chorus-list" data-chorus-list></div>`;
  sidebar.append(groupEl);
  const chorusListEl = groupEl.querySelector('[data-chorus-list]');

  // 2. 合唱专用底部控制栏（独立于单声部 footer.player-bar，位于下方不遮挡谱面）
  const barEl = document.createElement('footer');
  barEl.className = 'player-bar chorus-player-bar';
  barEl.hidden = true;
  barEl.innerHTML = `
    <div class="chorus-parts-row">
      <div class="chorus-quick-btns" data-ch-quick></div>
      <div class="chorus-check-btns" data-ch-checks></div>
    </div>
    <div class="chorus-transport-row">
      <button type="button" class="chorus-play-btn" data-ch-play disabled>▶ 播放</button>
      <div class="timeline">
        <input type="range" min="0" max="1" step="0.01" value="0" data-ch-seek disabled aria-label="合唱播放进度">
        <span data-ch-time>00:00 / 00:00</span>
      </div>
      <label class="mixer-item speed-item"><span>速度</span>
        <select data-ch-speed>
          <option value="0.5">0.5×</option>
          <option value="0.67">0.67×</option>
          <option value="0.75">0.75×</option>
          <option value="0.85">0.85×</option>
          <option value="1" selected>1.0×</option>
        </select>
      </label>
      <span class="chorus-status-pill" data-ch-status>准备中…</span>
    </div>
  `;
  footerEl.after(barEl);

  const cq = sel => barEl.querySelector(sel);
  const playBtn = cq('[data-ch-play]');
  const seekEl = cq('[data-ch-seek]');
  const timeEl = cq('[data-ch-time]');
  const speedEl = cq('[data-ch-speed]');
  const statusEl = cq('[data-ch-status]');
  const quickEl = cq('[data-ch-quick]');
  const checksEl = cq('[data-ch-checks]');

  // 3. 合唱播放引擎状态（Web Audio API 统一时钟）
  const st = {
    active: false,
    songs: [],
    song: null,
    grid: null,
    audioCtx: null,
    masterGain: null,
    compressor: null,
    buffers: new Map(), // trackId -> AudioBuffer
    enabled: new Map(), // trackId -> boolean
    gains: new Map(),   // trackId -> GainNode
    sources: [],        // active AudioBufferSourceNodes
    duration: 0,
    playing: false,
    offset: 0,          // song time in seconds when started/paused
    startedAt: 0,       // audioCtx.currentTime when started
    rate: 1.0,
    rafId: 0,
    lastRowKey: '',
    draggingSeek: false,
    loadEpoch: 0,
  };

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const s = Math.floor(sec);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function ensureAudioCtx() {
    if (!st.audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      st.audioCtx = new AC();
      // 动态压缩限幅器 + 主音量，防多声部叠加爆音
      st.compressor = st.audioCtx.createDynamicsCompressor();
      st.compressor.threshold.value = -12;
      st.compressor.knee.value = 18;
      st.compressor.ratio.value = 6;
      st.compressor.attack.value = 0.005;
      st.compressor.release.value = 0.12;
      st.masterGain = st.audioCtx.createGain();
      st.masterGain.gain.value = 0.92;
      st.compressor.connect(st.masterGain);
      st.masterGain.connect(st.audioCtx.destination);
    }
    if (st.audioCtx.state === 'suspended') {
      st.audioCtx.resume().catch(() => {});
    }
  }

  function currentTime() {
    if (!st.playing || !st.audioCtx) return Math.max(0, Math.min(st.duration, st.offset));
    const elapsed = (st.audioCtx.currentTime - st.startedAt) * st.rate;
    return Math.max(0, Math.min(st.duration, st.offset + elapsed));
  }

  function stopSources() {
    for (const src of st.sources) {
      try { src.onended = null; src.stop(); src.disconnect(); } catch {}
    }
    st.sources = [];
  }

  function applyTrackGains() {
    if (!st.song) return;
    let activeCount = 0;
    for (const tr of st.song.tracks) {
      if (st.enabled.get(tr.id)) activeCount++;
    }
    // 动态音量平衡：单声部 0.92，两声部 ~0.68，三声部 ~0.55，多声部按 1/sqrt(N) 自动防爆音
    const targetGain = activeCount <= 1 ? 0.92 : Math.min(0.85, 0.95 / Math.sqrt(activeCount));
    const now = st.audioCtx ? st.audioCtx.currentTime : 0;
    for (const tr of st.song.tracks) {
      const g = st.gains.get(tr.id);
      if (!g) continue;
      const val = st.enabled.get(tr.id) ? targetGain : 0;
      try {
        g.gain.cancelScheduledValues(now);
        g.gain.setTargetAtTime(val, now, 0.015);
      } catch {
        g.gain.value = val;
      }
    }
    syncPartButtonsUI();
  }

  function startPlaybackAt(sec) {
    if (!st.song || !st.buffers.size) return;
    ensureAudioCtx();
    stopSources();
    st.offset = Math.max(0, Math.min(st.duration, sec));
    if (st.offset >= st.duration - 0.05) st.offset = 0;

    // 所有声部在同一 AudioContext 时钟起跑，严格零偏移
    const startWhen = st.audioCtx.currentTime + 0.02;
    let primarySrc = null;
    for (const tr of st.song.tracks) {
      const buf = st.buffers.get(tr.id);
      if (!buf) continue;
      let g = st.gains.get(tr.id);
      if (!g) {
        g = st.audioCtx.createGain();
        g.connect(st.compressor);
        st.gains.set(tr.id, g);
      }
      const src = st.audioCtx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = st.rate;
      src.connect(g);
      src.start(startWhen, st.offset);
      st.sources.push(src);
      if (!primarySrc) primarySrc = src;
    }

    st.startedAt = startWhen;
    st.playing = true;
    applyTrackGains();
    playBtn.textContent = 'Ⅱ 暂停';

    if (primarySrc) {
      primarySrc.onended = () => {
        if (!st.playing) return;
        if (currentTime() >= st.duration - 0.15) {
          pausePlayback();
          st.offset = 0;
          seekEl.value = 0;
          timeEl.textContent = `00:00 / ${fmtTime(st.duration)}`;
          renderChorusFollow(0);
        }
      };
    }
  }

  function pausePlayback() {
    if (st.playing) {
      st.offset = currentTime();
      st.playing = false;
    }
    stopSources();
    playBtn.textContent = '▶ 播放';
  }

  function seekTo(sec) {
    const t = Math.max(0, Math.min(st.duration || 0, sec));
    st.offset = t;
    st.lastRowKey = '';
    seekEl.value = t;
    timeEl.textContent = `${fmtTime(t)} / ${fmtTime(st.duration)}`;
    if (st.playing) startPlaybackAt(t);
    else renderChorusFollow(t);
  }

  function syncPartButtonsUI() {
    if (!st.song) return;
    const tracks = st.song.tracks;
    const allOn = tracks.every(tr => !!st.enabled.get(tr.id));
    const soloId = tracks.filter(tr => !!st.enabled.get(tr.id)).length === 1
      ? tracks.find(tr => !!st.enabled.get(tr.id))?.id : null;

    quickEl.querySelectorAll('button[data-quick]').forEach(btn => {
      const qVal = btn.dataset.quick;
      const isOn = qVal === '__all__' ? allOn : (soloId === qVal);
      btn.classList.toggle('is-active', isOn);
      btn.setAttribute('aria-pressed', String(isOn));
    });
    checksEl.querySelectorAll('input[data-track-id]').forEach(inp => {
      inp.checked = !!st.enabled.get(inp.dataset.trackId);
      inp.closest('label')?.classList.toggle('is-checked', inp.checked);
    });
  }

  function buildPartControls(song) {
    quickEl.replaceChildren();
    checksEl.replaceChildren();

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'ch-part-btn';
    allBtn.dataset.quick = '__all__';
    allBtn.textContent = '合奏(全选)';
    allBtn.onclick = () => {
      song.tracks.forEach(tr => st.enabled.set(tr.id, true));
      applyTrackGains();
    };
    quickEl.append(allBtn);

    song.tracks.forEach(tr => {
      const soloBtn = document.createElement('button');
      soloBtn.type = 'button';
      soloBtn.className = 'ch-part-btn';
      soloBtn.dataset.quick = tr.id;
      soloBtn.textContent = `只听 ${tr.id}`;
      soloBtn.onclick = () => {
        song.tracks.forEach(x => st.enabled.set(x.id, x.id === tr.id));
        applyTrackGains();
      };
      quickEl.append(soloBtn);

      const lbl = document.createElement('label');
      lbl.className = 'ch-check-pill';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.trackId = tr.id;
      cb.checked = true;
      cb.onchange = () => {
        st.enabled.set(tr.id, cb.checked);
        applyTrackGains();
      };
      const sp = document.createElement('span');
      sp.textContent = tr.label;
      lbl.append(cb, sp);
      checksEl.append(lbl);
    });
    syncPartButtonsUI();
  }

  function renderChorusFollow(t) {
    if (!st.active || !st.grid || typeof GridSweepEngine === 'undefined') return;
    const cur = GridSweepEngine.stateAt(st.grid, t, st.duration);
    const allSweeps = scoresEl.querySelectorAll('.grid-sweep-block');
    const showBar = document.getElementById('showBar')?.checked !== false;
    if (!cur || !showBar) {
      allSweeps.forEach(el => { el.hidden = true; });
      if (st.song?.leadInMeasures && t < (st.grid.timeline[0]?.startTime || 0)) {
        const left = Math.max(0, (st.grid.timeline[0]?.startTime || 0) - t);
        statusEl.textContent = `预备拍倒计时 ${left.toFixed(1)}s`;
      }
      return;
    }
    statusEl.textContent = `第 ${cur.measureId} 小节 · ${st.song?.subtitle || ''}`;
    const targetPageNum = st.grid.perPage ? (cur.pageIndex + 1) : 1;
    const stage = scoresEl.querySelector(`.page[data-page="${targetPageNum}"]`);
    const sweepEl = stage?.querySelector('.grid-sweep-block');
    allSweeps.forEach(el => { if (el !== sweepEl) el.hidden = true; });
    if (!stage || !sweepEl) return;

    const mode = typeof window.tjGetGridCursorMode === 'function' ? window.tjGetGridCursorMode() : 'highlight';
    const isHighlight = mode === 'highlight';
    const isLine = !isHighlight && document.getElementById('followStyle')?.value === 'line';
    sweepEl.classList.toggle('is-highlight-mode', isHighlight);
    sweepEl.classList.toggle('is-line-only', isLine);
    sweepEl.style.top = (cur.y1 * 100) + '%';
    sweepEl.style.height = ((cur.y2 - cur.y1) * 100) + '%';
    if (isHighlight) {
      sweepEl.style.left = (cur.x1 * 100) + '%';
      sweepEl.style.width = ((cur.x2 - cur.x1) * 100) + '%';
    } else if (isLine) {
      sweepEl.style.left = (cur.x * 100) + '%';
      sweepEl.style.width = '0px';
    } else {
      sweepEl.style.left = (cur.x1 * 100) + '%';
      sweepEl.style.width = (cur.width * 100) + '%';
    }
    sweepEl.hidden = false;

    const followOn = document.getElementById('follow')?.checked !== false;
    if (!followOn) return;
    const aheadSec = Number(document.getElementById('lookAhead')?.value || 1.5) * st.rate;
    const ahead = GridSweepEngine.stateAt(st.grid, t + aheadSec, st.duration) || cur;
    const rowKey = `${ahead.pageIndex}:${ahead.row}`;
    if (rowKey !== st.lastRowKey) {
      st.lastRowKey = rowKey;
      const aheadStage = scoresEl.querySelector(`.page[data-page="${ahead.pageIndex + 1}"]`) || stage;
      if (typeof scrollScoreLineIntoView === 'function') {
        scrollScoreLineIntoView(aheadStage, ahead.y1);
      } else {
        aheadStage.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  function tick() {
    if (st.active && st.playing) {
      const t = currentTime();
      if (!st.draggingSeek) {
        seekEl.value = t;
        timeEl.textContent = `${fmtTime(t)} / ${fmtTime(st.duration)}`;
      }
      renderChorusFollow(t);
    }
    st.rafId = requestAnimationFrame(tick);
  }
  st.rafId = requestAnimationFrame(tick);

  function renderChorusPages(song, grid) {
    scoresEl.dataset.mode = 'chorus_grid';
    scoresEl.replaceChildren();
    song.pages.forEach((name, idx) => {
      const page = document.createElement('div');
      page.className = 'page';
      page.dataset.page = String(idx + 1);
      const img = document.createElement('img');
      img.src = song.base + name;
      img.alt = `${song.title} 第 ${idx + 1} 页`;
      if (idx > 0) { img.loading = 'lazy'; img.decoding = 'async'; }
      const notes = document.createElement('div');
      notes.className = 'notes';
      const sweep = document.createElement('div');
      sweep.className = 'grid-sweep-block';
      sweep.hidden = true;
      page.append(img, notes, sweep);
      scoresEl.append(page);
    });

    if (grid && typeof GridSweepEngine !== 'undefined') {
      const segs = GridSweepEngine.segments(grid, st.duration || 280);
      segs.forEach(seg => {
        const notesEl = scoresEl.querySelector(`.page[data-page="${seg.page}"] .notes`);
        if (!notesEl) return;
        const b = document.createElement('button');
        b.className = 'note';
        b.style.cssText = `left:${seg.x * 100}%;top:${seg.y * 100}%;width:${seg.w * 100}%;height:${seg.h * 100}%`;
        b.setAttribute('aria-label', `跳到第 ${seg.measureId} 小节`);
        b.onclick = () => seekTo(seg.start);
        notesEl.append(b);
      });
    }
  }

  function setChorusChrome(on) {
    document.body.classList.toggle('is-chorus-mode', on);
    footerEl.hidden = on;
    barEl.hidden = !on;
    // 合唱模式下隐藏单声部专属按钮（MP4 导出、PDF 下载），不改动旧导出代码
    const exportBtn = document.getElementById('exportVideoBtn');
    const pdfLink = document.querySelector('header.song-header a');
    if (exportBtn) exportBtn.hidden = on;
    if (pdfLink) pdfLink.hidden = on;
    chorusListEl.querySelectorAll('.song').forEach(btn => {
      btn.classList.toggle('is-active', on && btn.dataset.chorusId === st.song?.id);
    });
    if (on) {
      document.querySelectorAll('.library-list .song, aside .song[data-song-id]').forEach(b => b.classList.remove('is-active'));
    }
  }

  window.tjGetActiveChorusSong = function () {
    if (!st.active || !st.song) return null;
    return {
      ...st.song,
      isChorus: true,
      studioAudioSrc: st.song.studioAudioSrc || 'you_came_all.mp3',
    };
  };

  window.tjApplyChorusGridTimeline = function (songId, payload) {
    if (!songId || !payload) return;
    try { localStorage.setItem(LS_PREFIX + songId, JSON.stringify(payload)); } catch {}
    if (st.active && st.song && st.song.id === songId) {
      st.grid = typeof GridSweepEngine !== 'undefined' ? GridSweepEngine.normalize(payload) : null;
      if (st.grid && typeof window.tjSetGridCursorMode === 'function') {
        window.tjSetGridCursorMode(st.grid.cursorMode || 'highlight');
      }
      renderChorusPages(st.song, st.grid);
      renderChorusFollow(currentTime());
      statusEl.textContent = `已应用最新合唱网格（${st.grid?.measures?.length || 0} 小节）`;
    }
  };

  window.tjLeaveChorus = function () {
    if (!st.active) return;
    pausePlayback();
    st.active = false;
    st.song = null;
    st.grid = null;
    setChorusChrome(false);
  };

  async function openChorusSong(song) {
    if (typeof pause === 'function') pause();
    pausePlayback();
    const epoch = ++st.loadEpoch;
    st.active = true;
    st.song = song;
    st.offset = 0;
    st.duration = 0;
    st.lastRowKey = '';
    st.buffers.clear();
    st.gains.clear();
    song.tracks.forEach(tr => st.enabled.set(tr.id, true));

    const h1 = document.querySelector('.song-heading h1');
    if (h1) h1.textContent = `${song.title}（合唱）`;
    setChorusChrome(true);
    buildPartControls(song);

    playBtn.disabled = true;
    seekEl.disabled = true;
    seekEl.value = 0;
    timeEl.textContent = '00:00 / 00:00';
    statusEl.textContent = `正在加载 ${song.tracks.length} 条声部音频…`;

    // 1. 加载网格时间轴（支持 localStorage 与服务端最新版本比较）
    let rawGrid = null, lsGrid = null;
    try {
      const ls = localStorage.getItem(LS_PREFIX + song.id);
      if (ls) lsGrid = JSON.parse(ls);
    } catch {}
    if (song.timelineSrc) {
      try {
        const r = await fetch(song.base + song.timelineSrc + '?t=' + Date.now(), { cache: 'no-store' });
        if (r.ok) rawGrid = await r.json();
      } catch {}
    }
    if (lsGrid && (!rawGrid || (Number(lsGrid.savedAt) || 0) >= (Number(rawGrid.savedAt) || 0))) {
      rawGrid = lsGrid;
    }
    if (epoch !== st.loadEpoch || !st.active) return;

    st.grid = rawGrid && typeof GridSweepEngine !== 'undefined' ? GridSweepEngine.normalize(rawGrid) : null;
    if (st.grid && typeof window.tjSetGridCursorMode === 'function') {
      window.tjSetGridCursorMode(st.grid.cursorMode || 'highlight');
    }
    renderChorusPages(song, st.grid);

    // 2. 并行拉取并解码全部声部音频到统一 Web Audio 时钟
    try {
      ensureAudioCtx();
      const decoded = await Promise.all(song.tracks.map(async tr => {
        const r = await fetch(song.base + tr.src);
        if (!r.ok) throw new Error(`音频 ${tr.label} 加载失败 (${r.status})`);
        const ab = await r.arrayBuffer();
        const buf = await st.audioCtx.decodeAudioData(ab);
        return { id: tr.id, buf };
      }));
      if (epoch !== st.loadEpoch || !st.active) return;

      let maxDur = 0;
      decoded.forEach(({ id, buf }) => {
        st.buffers.set(id, buf);
        if (buf.duration > maxDur) maxDur = buf.duration;
      });
      st.duration = maxDur;
      seekEl.max = maxDur;
      seekEl.disabled = false;
      playBtn.disabled = false;
      timeEl.textContent = `00:00 / ${fmtTime(maxDur)}`;
      statusEl.textContent = `${song.tracks.length} 声部已同步就绪 · ${song.subtitle || ''}`;
      renderChorusFollow(0);
    } catch (err) {
      if (epoch !== st.loadEpoch || !st.active) return;
      statusEl.textContent = '加载失败：' + (err?.message || String(err));
    }
  }

  // 播放栏事件绑定
  playBtn.onclick = () => {
    if (st.playing) pausePlayback();
    else startPlaybackAt(st.offset);
  };
  seekEl.oninput = () => {
    st.draggingSeek = true;
    const t = Number(seekEl.value);
    timeEl.textContent = `${fmtTime(t)} / ${fmtTime(st.duration)}`;
    renderChorusFollow(t);
  };
  seekEl.onchange = () => {
    st.draggingSeek = false;
    seekTo(Number(seekEl.value));
  };
  speedEl.onchange = () => {
    const newRate = Number(speedEl.value) || 1;
    if (st.playing) {
      const cur = currentTime();
      st.rate = newRate;
      startPlaybackAt(cur);
    } else {
      st.rate = newRate;
    }
  };

  // 顶部「移动扫色 / 小节点亮」切换时同步刷新合唱画面
  document.getElementById('cursorModeSwitch')?.addEventListener('click', () => {
    if (st.active) renderChorusFollow(currentTime());
  });

  // 4. 初始化读取 chorus/catalog.json 渲染侧边栏
  async function initChorusCatalog() {
    try {
      const r = await fetch('chorus/catalog.json', { cache: 'no-cache' });
      if (!r.ok) return;
      const data = await r.json();
      const songs = Array.isArray(data?.songs) ? data.songs : [];
      if (!songs.length) return;
      st.songs = songs;
      chorusListEl.replaceChildren();
      songs.forEach(song => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'song chorus-song-btn';
        btn.dataset.chorusId = song.id;
        btn.innerHTML = `<div class="song-row"><span class="song-title">${song.title}</span><span class="chorus-badge">${song.tracks.length}声部</span></div><small>${song.subtitle || ''}</small>`;
        btn.onclick = () => openChorusSong(song);
        chorusListEl.append(btn);
      });
      groupEl.hidden = false;
    } catch {}
  }
  initChorusCatalog();
})();
