// 听见声乐课堂 · 独立「合唱专栏」多声部同步播放与教师端双模式导入模块
(function () {
  'use strict';

  const LS_PREFIX = 'tj_chorus_grid_';
  const sidebar = document.querySelector('aside.sidebar');
  const workspace = document.querySelector('main.workspace');
  const scoresEl = document.getElementById('scores');
  const footerEl = document.querySelector('footer.player-bar');
  if (!sidebar || !workspace || !scoresEl || !footerEl) return;

  const isTeacher = () => window.IS_TEACHER_MODE === true && document.body.classList.contains('teacher-mode');

  // 1. 侧边栏独立「合唱专栏」分组 + 仅教师端可见「＋ 导入合唱曲目」按钮
  const groupEl = document.createElement('div');
  groupEl.className = 'chorus-sidebar-group';
  groupEl.hidden = true;
  groupEl.innerHTML = `
    <p class="label chorus-label">合唱专栏</p>
    <button type="button" id="chorusImportBtn" class="import-button chorus-import-btn teacher-only" hidden>＋ 导入合唱曲目</button>
    <div class="chorus-list" data-chorus-list></div>
  `;
  sidebar.append(groupEl);
  const chorusListEl = groupEl.querySelector('[data-chorus-list]');
  const chorusImportBtn = groupEl.querySelector('#chorusImportBtn');

  function syncChorusTeacherUI() {
    const canImport = isTeacher();
    if (chorusImportBtn) chorusImportBtn.hidden = !canImport;
    groupEl.hidden = !canImport && !st.songs.length;
    if (st.active || st.activeFullSplitSong) {
      const exportBtn = document.getElementById('exportVideoBtn');
      if (exportBtn) exportBtn.hidden = !canImport;
    }
    if (canImport) refreshChorusSyncDots();
  }

  // 监听 body.teacher-mode 变化（由 library.js setOwner 切换，不改动单声部权限规则）
  new MutationObserver(syncChorusTeacherUI).observe(document.body, {
    attributes: true,
    attributeFilter: ['class'],
  });

  // 2. 合唱专用底部控制栏（仅「多声部模式 multi_part」显示；「成品分离模式 full_split」直接复用单声部 footer.player-bar）
  const barEl = document.createElement('footer');
  barEl.className = 'player-bar chorus-player-bar';
  barEl.hidden = true;
  barEl.innerHTML = `
    <div class="chorus-parts-row">
      <div class="chorus-rail chorus-quick-rail">
        <div class="chorus-quick-btns" data-ch-quick role="group" aria-label="快捷声部切换"></div>
      </div>
      <div class="chorus-rail chorus-check-rail">
        <span class="chorus-rail-label">自由组合</span>
        <div class="chorus-check-btns" data-ch-checks role="group" aria-label="声部自由组合"></div>
      </div>
    </div>
    <div class="chorus-transport-row">
      <button type="button" class="chorus-play-btn" data-ch-play disabled>▶ 播放</button>
      <div class="timeline">
        <input type="range" min="0" max="1" step="0.01" value="0" data-ch-seek disabled aria-label="合唱播放进度">
        <span data-ch-time>00:00 / 00:00</span>
      </div>
      <div class="chorus-meta-controls">
        <label class="mixer-item speed-item"><span>速度</span>
          <select data-ch-speed aria-label="合唱播放速度">
            <option value="0.5">0.5×</option>
            <option value="0.67">0.67×</option>
            <option value="0.75">0.75×</option>
            <option value="0.85">0.85×</option>
            <option value="1" selected>1.0×</option>
            <option value="1.25">1.25×</option>
          </select>
        </label>
        <span class="chorus-status-pill" data-ch-status role="status">准备中…</span>
      </div>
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

  const isMobileOrWeChat = () => /MicroMessenger|iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || '') || window.innerWidth <= 768;

  // 3. 合唱播放引擎状态（Web Audio API 统一时钟 + 按需轻量化加载 + 漂移校准）
  const st = {
    active: false,             // multi_part 播放引擎激活态
    activeFullSplitSong: null, // full_split 合唱曲目激活态（复用单声部双轨播放器）
    enteringFullSplit: false,
    songs: [],
    song: null,
    tracks: [],                // normalized playable tracks for active multi_part song
    grid: null,
    audioCtx: null,
    masterGain: null,
    compressor: null,
    audioUnlocked: false,
    buffers: new Map(),        // trackId -> AudioBuffer
    trackState: new Map(),     // trackId -> 'idle' | 'loading' | 'ready' | 'error'
    trackProgress: new Map(),  // trackId -> 0..100
    loadingPromises: new Map(),// trackId -> Promise<AudioBuffer>
    abortCtrls: new Map(),     // trackId -> AbortController
    enabled: new Map(),        // trackId -> boolean
    gains: new Map(),          // trackId -> GainNode
    sources: [],               // [{ trackId, src, startedAtCtx, startedOffset, rate }]
    duration: 0,
    durationFromAudio: false,
    playing: false,
    pendingPlay: false,
    offset: 0,
    startedAt: 0,
    rate: 1.0,
    rafId: 0,
    lastDriftCheckTs: 0,
    lastRowKey: '',
    draggingSeek: false,
    loadEpoch: 0,
    syncMap: new Map(),
  };

  function chUrl(song, file) {
    if (!song || !file) return '';
    if (/^(https?:|blob:|data:|\/)/i.test(file)) return file;
    const base = song.base || `chorus/${song.id}/`;
    const u = base + file;
    const params = [];
    if (song.mediaRevision) params.push('v=' + encodeURIComponent(song.mediaRevision));
    if (song.materialUpdatedAt) params.push('t=' + encodeURIComponent(song.materialUpdatedAt));
    return params.length ? u + (u.includes('?') ? '&' : '?') + params.join('&') : u;
  }

  function getChoralMode(song) {
    return song?.choralMode === 'full_split' ? 'full_split' : 'multi_part';
  }

  function scoreAudioFormat(url) {
    const clean = String(url || '').split('?')[0].toLowerCase();
    if (clean.endsWith('.m4a') || clean.endsWith('.aac')) return 4;
    if (clean.endsWith('.mp3')) return 3;
    if (clean.endsWith('.ogg') || clean.endsWith('.opus')) return 2;
    if (clean.endsWith('.wav') || clean.endsWith('.flac')) return 1;
    return 2;
  }

  function pickLightweightSrc(item) {
    if (!item) return '';
    const candidates = [];
    if (typeof item === 'string') candidates.push(item);
    else {
      [item.lightAudioUrl, item.compressedUrl, item.m4aUrl, item.mp3Url, item.audioUrl, item.src, item.fallbackSrc, item.wavUrl]
        .forEach(u => { if (typeof u === 'string' && u.trim()) candidates.push(u.trim()); });
      if (Array.isArray(item.sources)) {
        item.sources.forEach(u => { if (typeof u === 'string' && u.trim()) candidates.push(u.trim()); });
      }
    }
    if (!candidates.length) return '';
    let best = candidates[0];
    let bestScore = scoreAudioFormat(best);
    for (let i = 1; i < candidates.length; i++) {
      const sc = scoreAudioFormat(candidates[i]);
      if (sc > bestScore) { best = candidates[i]; bestScore = sc; }
    }
    return best;
  }

  function getPlayableTracks(song) {
    if (!song || getChoralMode(song) === 'full_split') return [];
    const list = [];
    if (Array.isArray(song.parts) && song.parts.length) {
      song.parts.forEach((p, idx) => {
        const src = pickLightweightSrc(p);
        if (src) {
          list.push({
            id: p.id || `part-${idx + 1}`,
            label: p.name || `声部 ${idx + 1}`,
            src,
            isAccompaniment: false,
          });
        }
      });
      const accSrc = pickLightweightSrc({
        m4aUrl: song.accompanimentM4aUrl,
        mp3Url: song.accompanimentMp3Url,
        audioUrl: song.accompanimentUrl,
        wavUrl: song.accompanimentWavUrl,
      });
      if (accSrc) {
        list.push({ id: '__acc__', label: '伴奏', src: accSrc, isAccompaniment: true });
      }
      return list;
    }
    if (Array.isArray(song.tracks)) {
      song.tracks.forEach((t, idx) => {
        const src = pickLightweightSrc(t);
        if (!src) return;
        const isAcc = !!t.isAccompaniment || t.id === '__acc__';
        list.push({
          id: t.id || `tr-${idx + 1}`,
          label: t.label || t.id || (isAcc ? '伴奏' : `声部 ${idx + 1}`),
          src,
          isAccompaniment: isAcc,
        });
      });
      const accSrc = pickLightweightSrc({
        m4aUrl: song.accompanimentM4aUrl,
        mp3Url: song.accompanimentMp3Url,
        audioUrl: song.accompanimentUrl,
      });
      if (accSrc && !list.some(x => x.isAccompaniment)) {
        list.push({ id: '__acc__', label: '伴奏', src: accSrc, isAccompaniment: true });
      }
      return list;
    }
    return [];
  }

  function getPartCount(song) {
    if (Array.isArray(song?.parts)) return song.parts.length;
    if (Array.isArray(song?.tracks)) return song.tracks.filter(t => !t?.isAccompaniment && t?.id !== '__acc__').length;
    return 0;
  }

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const s = Math.floor(sec);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function ensureAudioCtx() {
    if (!st.audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      st.audioCtx = new AC();
      st.compressor = st.audioCtx.createDynamicsCompressor();
      st.compressor.threshold.value = -10;
      st.compressor.knee.value = 16;
      st.compressor.ratio.value = 6;
      st.compressor.attack.value = 0.003;
      st.compressor.release.value = 0.14;
      st.masterGain = st.audioCtx.createGain();
      st.masterGain.gain.value = 0.92;
      st.compressor.connect(st.masterGain);
      st.masterGain.connect(st.audioCtx.destination);
    }
    if (st.audioCtx.state === 'suspended') {
      st.audioCtx.resume().catch(() => {});
    }
  }

  // iOS Safari / 微信浏览器用户手势内同步解锁 AudioContext
  function unlockAudioContextSync() {
    ensureAudioCtx();
    if (!st.audioCtx) return;
    try {
      if (st.audioCtx.state === 'suspended') st.audioCtx.resume().catch(() => {});
      if (!st.audioUnlocked) {
        const silent = st.audioCtx.createBuffer(1, 1, 22050);
        const src = st.audioCtx.createBufferSource();
        src.buffer = silent;
        src.connect(st.audioCtx.destination);
        src.start(0);
        st.audioUnlocked = true;
      }
    } catch {}
  }

  window.addEventListener('tj-score-zoom-change', () => {
    if (st.active && st.grid) renderChorusFollow(currentTime());
  });
  window.addEventListener('tj-layout-change', () => {
    if (st.active && st.grid) renderChorusFollow(currentTime());
  });
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (st.active && st.grid) renderChorusFollow(currentTime());
    }).observe(scoresEl);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('WeixinJSBridgeReady', () => {
      if (st.active) unlockAudioContextSync();
    }, false);
  }

  function currentTime() {
    if (!st.playing || !st.audioCtx) return Math.max(0, Math.min(st.duration || 0, st.offset));
    const elapsed = (st.audioCtx.currentTime - st.startedAt) * st.rate;
    const dur = st.duration || Number.MAX_SAFE_INTEGER;
    return Math.max(0, Math.min(dur, st.offset + elapsed));
  }

  function stopSources() {
    for (const entry of st.sources) {
      try {
        entry.src.onended = null;
        entry.src.stop();
        entry.src.disconnect();
      } catch {}
    }
    st.sources = [];
  }

  function releaseChorusAudioMemory() {
    stopSources();
    for (const ctrl of st.abortCtrls.values()) {
      try { ctrl.abort(); } catch {}
    }
    st.abortCtrls.clear();
    for (const g of st.gains.values()) {
      try { g.disconnect(); } catch {}
    }
    st.gains.clear();
    st.buffers.clear();
    st.trackState.clear();
    st.trackProgress.clear();
    st.loadingPromises.clear();
    st.pendingPlay = false;
  }

  function computeTrackGain(tr) {
    if (!st.enabled.get(tr.id)) return 0;
    let activeCount = 0;
    let hasVocal = false;
    for (const item of st.tracks) {
      if (st.enabled.get(item.id)) {
        activeCount++;
        if (!item.isAccompaniment) hasVocal = true;
      }
    }
    if (activeCount <= 0) return 0;
    if (activeCount === 1) return 0.95;
    const baseGain = Math.min(0.82, 0.96 / Math.sqrt(activeCount));
    if (tr.isAccompaniment && hasVocal) return baseGain * 0.85;
    return baseGain;
  }

  function applyTrackGains(immediate) {
    if (!st.song) return;
    const now = st.audioCtx ? st.audioCtx.currentTime : 0;
    for (const tr of st.tracks) {
      const g = st.gains.get(tr.id);
      if (!g) continue;
      const val = computeTrackGain(tr);
      try {
        g.gain.cancelScheduledValues(now);
        if (immediate || !st.audioCtx) {
          g.gain.setValueAtTime(val, now);
        } else {
          g.gain.setValueAtTime(g.gain.value, now);
          g.gain.linearRampToValueAtTime(val, now + 0.025);
        }
      } catch {
        g.gain.value = val;
      }
    }
    syncPartButtonsUI();
  }

  function updateLoadingStatusText() {
    if (!st.active || !st.song) return;
    const loadingTracks = st.tracks.filter(tr => st.trackState.get(tr.id) === 'loading');
    if (loadingTracks.length) {
      const avgPct = Math.round(
        loadingTracks.reduce((sum, tr) => sum + (st.trackProgress.get(tr.id) || 0), 0) / loadingTracks.length
      );
      statusEl.textContent = loadingTracks.length === 1
        ? `加载「${loadingTracks[0].label}」${avgPct}%…`
        : `加载 ${loadingTracks.length} 条声部 ${avgPct}%…`;
      return;
    }
    const errTracks = st.tracks.filter(tr => st.trackState.get(tr.id) === 'error' && st.enabled.get(tr.id));
    if (errTracks.length) {
      statusEl.textContent = `声部「${errTracks[0].label}」加载失败，请重试`;
      return;
    }
    const readyCount = st.tracks.filter(tr => st.trackState.get(tr.id) === 'ready').length;
    if (st.playing) return;
    if (readyCount === 0 && st.tracks.length > 0) {
      statusEl.textContent = isMobileOrWeChat()
        ? '已就绪 · 点「播放」按需加载已选声部'
        : `${st.tracks.length} 条声部待加载`;
    } else if (readyCount > 0) {
      statusEl.textContent = `${readyCount}/${st.tracks.length} 轨已就绪 · ${st.song.subtitle || ''}`;
    }
  }

  async function fetchArrayBufferWithProgress(url, signal, onPct) {
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error(`音频加载失败 (${r.status})`);
    const total = Number(r.headers.get('content-length')) || 0;
    if (!r.body || typeof r.body.getReader !== 'function' || !total) {
      if (onPct) onPct(30);
      const ab = await r.arrayBuffer();
      if (onPct) onPct(92);
      return ab;
    }
    const reader = r.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        if (onPct) onPct(Math.min(92, Math.round((received / total) * 92)));
      }
    }
    const merged = new Uint8Array(received);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.byteLength;
    }
    return merged.buffer;
  }

  function attachTrackToLivePlayback(tr) {
    if (!st.playing || !st.audioCtx) return;
    if (st.sources.some(e => e.trackId === tr.id)) return;
    const buf = st.buffers.get(tr.id);
    if (!buf) return;

    let g = st.gains.get(tr.id);
    if (!g) {
      g = st.audioCtx.createGain();
      g.connect(st.compressor);
      st.gains.set(tr.id, g);
    }
    const now = st.audioCtx.currentTime;
    const when = now + 0.03;
    const offsetAtWhen = Math.max(0, st.offset + (when - st.startedAt) * st.rate);
    if (offsetAtWhen >= buf.duration - 0.05) return;

    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(0, now);

    const src = st.audioCtx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = st.rate;
    src.connect(g);
    src.start(when, offsetAtWhen);
    st.sources.push({
      trackId: tr.id,
      src,
      startedAtCtx: when,
      startedOffset: offsetAtWhen,
      rate: st.rate,
    });
    applyTrackGains(false);
  }

  function loadTrackBuffer(tr, epoch) {
    if (!tr || !st.song) return Promise.reject(new Error('无效声部'));
    if (st.buffers.has(tr.id)) return Promise.resolve(st.buffers.get(tr.id));
    if (st.loadingPromises.has(tr.id)) return st.loadingPromises.get(tr.id);

    ensureAudioCtx();
    const ctrl = new AbortController();
    st.abortCtrls.set(tr.id, ctrl);
    st.trackState.set(tr.id, 'loading');
    st.trackProgress.set(tr.id, 5);
    syncPartButtonsUI();
    updateLoadingStatusText();

    const p = (async () => {
      try {
        const ab = await fetchArrayBufferWithProgress(
          chUrl(st.song, tr.src),
          ctrl.signal,
          pct => {
            if (epoch !== st.loadEpoch || !st.active) return;
            st.trackProgress.set(tr.id, pct);
            updateLoadingStatusText();
          }
        );
        if (epoch !== st.loadEpoch || !st.active) throw new Error('ABORTED');
        st.trackProgress.set(tr.id, 95);
        updateLoadingStatusText();
        const buf = await st.audioCtx.decodeAudioData(ab);
        if (epoch !== st.loadEpoch || !st.active) throw new Error('ABORTED');

        st.buffers.set(tr.id, buf);
        st.trackState.set(tr.id, 'ready');
        st.trackProgress.set(tr.id, 100);

        if (!st.durationFromAudio || buf.duration > st.duration) {
          st.duration = st.durationFromAudio ? Math.max(st.duration, buf.duration) : buf.duration;
          st.durationFromAudio = true;
          seekEl.max = st.duration;
          seekEl.disabled = false;
          if (!st.draggingSeek) {
            const cur = currentTime();
            timeEl.textContent = `${fmtTime(cur)} / ${fmtTime(st.duration)}`;
          }
        }
        syncPartButtonsUI();
        updateLoadingStatusText();

        if (st.playing && st.enabled.get(tr.id)) {
          attachTrackToLivePlayback(tr);
        }
        return buf;
      } catch (err) {
        if (epoch === st.loadEpoch && st.active && err?.name !== 'AbortError' && err?.message !== 'ABORTED') {
          st.trackState.set(tr.id, 'error');
          st.trackProgress.set(tr.id, 0);
          syncPartButtonsUI();
          updateLoadingStatusText();
        }
        throw err;
      } finally {
        st.abortCtrls.delete(tr.id);
        st.loadingPromises.delete(tr.id);
      }
    })();

    st.loadingPromises.set(tr.id, p);
    return p;
  }

  function startPlaybackAt(sec, isResync) {
    if (!st.song || !st.buffers.size) return;
    ensureAudioCtx();
    stopSources();
    const maxDur = st.duration || 0;
    st.offset = Math.max(0, Math.min(maxDur, sec));
    if (maxDur > 0 && st.offset >= maxDur - 0.05) st.offset = 0;

    const now = st.audioCtx.currentTime;
    const startWhen = now + (isResync ? 0.015 : 0.025);
    for (const tr of st.tracks) {
      const buf = st.buffers.get(tr.id);
      if (!buf || st.offset >= buf.duration - 0.05) continue;
      let g = st.gains.get(tr.id);
      if (!g) {
        g = st.audioCtx.createGain();
        g.connect(st.compressor);
        st.gains.set(tr.id, g);
      }
      const targetVal = computeTrackGain(tr);
      g.gain.cancelScheduledValues(now);
      if (isResync) {
        g.gain.setValueAtTime(targetVal * 0.6, now);
        g.gain.linearRampToValueAtTime(targetVal, startWhen + 0.02);
      } else {
        g.gain.setValueAtTime(targetVal, now);
      }
      const src = st.audioCtx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = st.rate;
      src.connect(g);
      src.start(startWhen, st.offset);
      st.sources.push({
        trackId: tr.id,
        src,
        startedAtCtx: startWhen,
        startedOffset: st.offset,
        rate: st.rate,
      });
    }

    st.startedAt = startWhen;
    st.playing = true;
    st.pendingPlay = false;
    st.lastDriftCheckTs = performance.now();
    playBtn.disabled = false;
    playBtn.textContent = 'Ⅱ 暂停';
    syncPartButtonsUI();
  }

  function pausePlayback() {
    if (st.playing) {
      st.offset = currentTime();
      st.playing = false;
    }
    st.pendingPlay = false;
    stopSources();
    playBtn.disabled = !st.tracks.length;
    playBtn.textContent = '▶ 播放';
    updateLoadingStatusText();
  }

  function seekTo(sec) {
    const t = Math.max(0, Math.min(st.duration || 0, sec));
    st.offset = t;
    st.lastRowKey = '';
    seekEl.value = t;
    timeEl.textContent = `${fmtTime(t)} / ${fmtTime(st.duration)}`;
    if (st.playing) startPlaybackAt(t, false);
    else renderChorusFollow(t);
  }

  function onTrackSelectionChanged() {
    applyTrackGains(false);
    if (!st.song) return;
    const epoch = st.loadEpoch;
    const missingEnabled = st.tracks.filter(tr => st.enabled.get(tr.id) && !st.buffers.has(tr.id));
    if (missingEnabled.length && (st.playing || !isMobileOrWeChat())) {
      missingEnabled.forEach(tr => {
        loadTrackBuffer(tr, epoch).catch(() => {});
      });
    } else {
      updateLoadingStatusText();
    }
  }

  function syncPartButtonsUI() {
    if (!st.song) return;
    const tracks = st.tracks;
    const allOn = tracks.length > 0 && tracks.every(tr => !!st.enabled.get(tr.id));
    const enabledTracks = tracks.filter(tr => !!st.enabled.get(tr.id));
    const soloId = enabledTracks.length === 1 && !enabledTracks[0].isAccompaniment
      ? enabledTracks[0].id : null;

    quickEl.querySelectorAll('button[data-quick]').forEach(btn => {
      const qVal = btn.dataset.quick;
      const isOn = qVal === '__all__' ? allOn : (soloId === qVal);
      btn.classList.toggle('is-active', isOn);
      btn.setAttribute('aria-pressed', String(isOn));
    });
    checksEl.querySelectorAll('input[data-track-id]').forEach(inp => {
      const id = inp.dataset.trackId;
      const state = st.trackState.get(id) || 'idle';
      inp.checked = !!st.enabled.get(id);
      const pill = inp.closest('label');
      if (pill) {
        pill.classList.toggle('is-checked', inp.checked);
        pill.classList.toggle('is-loading', state === 'loading');
        pill.classList.toggle('is-ready', state === 'ready');
        pill.classList.toggle('is-error', state === 'error');
      }
    });
  }

  function buildPartControls(tracks) {
    quickEl.replaceChildren();
    checksEl.replaceChildren();
    if (!tracks.length) return;

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'ch-part-btn ch-part-all-btn';
    allBtn.dataset.quick = '__all__';
    allBtn.textContent = '合奏(全选)';
    allBtn.onclick = () => {
      tracks.forEach(tr => st.enabled.set(tr.id, true));
      onTrackSelectionChanged();
    };
    quickEl.append(allBtn);

    tracks.forEach(tr => {
      if (!tr.isAccompaniment) {
        const soloBtn = document.createElement('button');
        soloBtn.type = 'button';
        soloBtn.className = 'ch-part-btn';
        soloBtn.dataset.quick = tr.id;
        const shortName = tr.label && tr.label.length <= 8 ? tr.label : tr.id;
        soloBtn.textContent = `只听 ${shortName}`;
        soloBtn.onclick = () => {
          tracks.forEach(x => st.enabled.set(x.id, x.id === tr.id));
          onTrackSelectionChanged();
        };
        quickEl.append(soloBtn);
      }

      const lbl = document.createElement('label');
      lbl.className = 'ch-check-pill' + (tr.isAccompaniment ? ' is-acc-pill' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.trackId = tr.id;
      cb.checked = !!st.enabled.get(tr.id);
      cb.onchange = () => {
        st.enabled.set(tr.id, cb.checked);
        onTrackSelectionChanged();
      };
      const sp = document.createElement('span');
      sp.textContent = tr.isAccompaniment ? `🎹 ${tr.label}` : tr.label;
      const dot = document.createElement('i');
      dot.className = 'ch-track-dot';
      dot.setAttribute('aria-hidden', 'true');
      lbl.append(cb, sp, dot);
      checksEl.append(lbl);
    });
    syncPartButtonsUI();
  }

  function renderChorusFollow(t) {
    if (!st.active || !st.grid || typeof GridSweepEngine === 'undefined') return;
    const cur = GridSweepEngine.stateAt(st.grid, t, st.duration);
    const allSweeps = scoresEl.querySelectorAll('.grid-sweep-block');
    const showBar = document.getElementById('showBar')?.checked !== false;
    const hasLoading = st.tracks.some(tr => st.trackState.get(tr.id) === 'loading');
    if (!cur || !showBar) {
      allSweeps.forEach(el => { el.hidden = true; });
      if (!hasLoading && st.song?.leadInMeasures && t < (st.grid.timeline[0]?.startTime || 0)) {
        const left = Math.max(0, (st.grid.timeline[0]?.startTime || 0) - t);
        statusEl.textContent = `预备拍倒计时 ${left.toFixed(1)}s`;
      }
      return;
    }
    if (!hasLoading && st.playing) {
      statusEl.textContent = `第 ${cur.measureId} 小节 · ${st.song?.subtitle || ''}`;
    }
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
      sweepEl.style.borderWidth = Math.max(1.5, (stage.clientWidth / 900) * 1.5).toFixed(2) + 'px';
    } else if (isLine) {
      sweepEl.style.left = (cur.x * 100) + '%';
      sweepEl.style.width = '0px';
      sweepEl.style.borderWidth = '';
    } else {
      sweepEl.style.left = (cur.x1 * 100) + '%';
      sweepEl.style.width = (cur.width * 100) + '%';
      sweepEl.style.borderWidth = '';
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

  function checkChorusDriftAndEnd(t) {
    if (!st.playing || !st.audioCtx) return;
    if (st.duration > 0 && t >= st.duration - 0.04) {
      pausePlayback();
      st.offset = 0;
      seekEl.value = 0;
      timeEl.textContent = `00:00 / ${fmtTime(st.duration)}`;
      renderChorusFollow(0);
      return;
    }
    const nowMs = performance.now();
    if (nowMs - st.lastDriftCheckTs < 400) return;
    st.lastDriftCheckTs = nowMs;

    if (st.audioCtx.state === 'suspended') {
      st.audioCtx.resume().catch(() => {});
      return;
    }
    const ctxNow = st.audioCtx.currentTime;
    let needResync = false;
    for (const entry of st.sources) {
      if (!st.enabled.get(entry.trackId)) continue;
      const trackT = entry.startedOffset + (ctxNow - entry.startedAtCtx) * entry.rate;
      if (Math.abs(trackT - t) > 0.04 || Math.abs(entry.rate - st.rate) > 0.001) {
        needResync = true;
        break;
      }
    }
    if (!needResync) {
      for (const tr of st.tracks) {
        if (!st.enabled.get(tr.id)) continue;
        const buf = st.buffers.get(tr.id);
        if (buf && t < buf.duration - 0.1 && !st.sources.some(e => e.trackId === tr.id)) {
          attachTrackToLivePlayback(tr);
        }
      }
    } else {
      startPlaybackAt(t, true);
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
      checkChorusDriftAndEnd(t);
    }
    st.rafId = requestAnimationFrame(tick);
  }
  st.rafId = requestAnimationFrame(tick);

  function renderChorusPages(song, grid) {
    scoresEl.dataset.mode = 'chorus_grid';
    scoresEl.replaceChildren();
    (song.pages || []).forEach((name, idx) => {
      const page = document.createElement('div');
      page.className = 'page';
      page.dataset.page = String(idx + 1);
      const img = document.createElement('img');
      img.src = chUrl(song, name);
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

  function highlightChorusSidebar(activeId) {
    chorusListEl.querySelectorAll('.song').forEach(btn => {
      btn.classList.toggle('is-active', !!activeId && btn.dataset.chorusId === activeId);
    });
    if (activeId) {
      document.querySelectorAll('.library-list .song, aside > .song[data-song-id]').forEach(b => b.classList.remove('is-active'));
    }
    if (typeof window.tjUpdateSidebarHighlight === 'function') window.tjUpdateSidebarHighlight();
  }

  // 顶部菜单栏统一：合唱导出视频仅教师端可用，原谱 PDF 链接按曲目实际 PDF 显示
  function setChorusChrome(on, song) {
    document.body.classList.toggle('is-chorus-mode', on);
    footerEl.hidden = on;
    barEl.hidden = !on;
    const exportBtn = document.getElementById('exportVideoBtn');
    const pdfLink = document.querySelector('header.song-header a');
    if (exportBtn) {
      exportBtn.hidden = on ? !isTeacher() : false;
      exportBtn.textContent = on ? '导出音视频' : '导出视频';
    }
    if (pdfLink) {
      if (on) {
        if (song?.pdfSrc) {
          pdfLink.href = chUrl(song, song.pdfSrc);
          pdfLink.setAttribute('download', `${song.title || '合唱'}-原谱.pdf`);
          pdfLink.textContent = '原谱 PDF ↗';
          pdfLink.hidden = false;
        } else {
          pdfLink.hidden = true;
        }
      } else {
        pdfLink.hidden = false;
      }
    }
    highlightChorusSidebar(on ? song?.id : '');
  }

  window.tjGetActiveChorusSong = function () {
    if (st.activeFullSplitSong) {
      return {
        ...st.activeFullSplitSong,
        isChorus: true,
        choralMode: 'full_split',
      };
    }
    if (!st.active || !st.song) return null;
    const tracks = getPlayableTracks(st.song);
    return {
      ...st.song,
      isChorus: true,
      choralMode: 'multi_part',
      studioAudioSrc: st.song.studioAudioSrc || st.song.accompanimentUrl || tracks[0]?.src || '',
    };
  };

  // 提供给 teaching-tools.js「分声部导出视频」的只读上下文（仅教师端多声部合唱使用）
  window.tjGetChorusExportContext = function () {
    if (st.activeFullSplitSong) {
      return {
        isChorus: true,
        choralMode: 'full_split',
        song: st.activeFullSplitSong,
        title: st.activeFullSplitSong.title || '合唱',
      };
    }
    if (!st.active || !st.song) return null;
    return {
      isChorus: true,
      choralMode: 'multi_part',
      song: st.song,
      title: st.song.title || '合唱',
      grid: st.grid,
      tracks: st.tracks.map(tr => ({
        id: tr.id,
        label: tr.label,
        src: tr.src,
        url: chUrl(st.song, tr.src),
        isAccompaniment: !!tr.isAccompaniment,
      })),
      enabledIds: st.tracks.filter(tr => !!st.enabled.get(tr.id)).map(tr => tr.id),
      rate: Number(st.rate) || 1,
      pauseChorus: () => pausePlayback(),
    };
  };

  window.tjApplyChorusGridTimeline = function (songId, payload) {
    if (!songId || !payload) return;
    try { localStorage.setItem(LS_PREFIX + songId, JSON.stringify(payload)); } catch {}
    if (st.activeFullSplitSong && st.activeFullSplitSong.id === songId) {
      try { localStorage.setItem('tj_grid_timeline_' + songId, JSON.stringify(payload)); } catch {}
      openChorusSong(st.activeFullSplitSong);
      return;
    }
    if (st.active && st.song && st.song.id === songId) {
      st.grid = typeof GridSweepEngine !== 'undefined' ? GridSweepEngine.normalize(payload) : null;
      if (st.grid && typeof window.tjSetGridCursorMode === 'function') {
        window.tjSetGridCursorMode('highlight');
      }
      renderChorusPages(st.song, st.grid);
      renderChorusFollow(currentTime());
      statusEl.textContent = `已应用最新合唱网格（${st.grid?.measures?.length || 0} 小节）`;
    }
  };

  window.tjLeaveChorus = function () {
    if (st.enteringFullSplit) return;
    if (st.active) {
      pausePlayback();
      releaseChorusAudioMemory();
      st.active = false;
      st.song = null;
      st.tracks = [];
      st.grid = null;
      setChorusChrome(false, null);
    }
    if (st.activeFullSplitSong) {
      st.activeFullSplitSong = null;
      const exportBtn = document.getElementById('exportVideoBtn');
      if (exportBtn) exportBtn.hidden = false;
      highlightChorusSidebar('');
    }
  };

  function estimateGridDuration(grid) {
    if (!grid) return 0;
    if (Number(grid.duration) > 0) return Number(grid.duration);
    const tl = Array.isArray(grid.timeline) ? grid.timeline : [];
    if (tl.length) {
      const last = tl[tl.length - 1];
      return Number(last.endTime || last.startTime || 0);
    }
    return 0;
  }

  async function openChorusSong(song) {
    const mode = getChoralMode(song);

    // 模式 A（成品分离模式）：直接复用现有「伴奏 + 导唱」播放界面，不显示多余的多声部面板
    if (mode === 'full_split') {
      if (st.active) {
        pausePlayback();
        releaseChorusAudioMemory();
        st.active = false;
        st.song = null;
        st.tracks = [];
        st.grid = null;
        setChorusChrome(false, null);
      }
      st.activeFullSplitSong = { ...song, isChorus: true, choralMode: 'full_split' };
      st.enteringFullSplit = true;
      try {
        if (typeof loadSong === 'function') {
          await loadSong(st.activeFullSplitSong);
        }
      } finally {
        st.enteringFullSplit = false;
      }
      const exportBtn = document.getElementById('exportVideoBtn');
      if (exportBtn) exportBtn.hidden = !isTeacher();
      highlightChorusSidebar(song.id);
      return;
    }

    // 模式 B（多声部模式）：Web Audio API 多声部同步播放界面
    st.activeFullSplitSong = null;
    if (typeof window.tjClearSoloSelection === 'function') window.tjClearSoloSelection();
    else if (typeof pause === 'function') pause();
    pausePlayback();
    releaseChorusAudioMemory();

    const epoch = ++st.loadEpoch;
    const tracks = getPlayableTracks(song);
    st.active = true;
    st.song = song;
    st.tracks = tracks;
    st.offset = 0;
    st.duration = 0;
    st.durationFromAudio = false;
    st.lastRowKey = '';
    st.enabled.clear();
    tracks.forEach(tr => {
      st.enabled.set(tr.id, true);
      st.trackState.set(tr.id, 'idle');
      st.trackProgress.set(tr.id, 0);
    });

    const h1 = document.querySelector('.song-heading h1');
    if (h1) h1.textContent = `${song.title}（合唱）`;
    setChorusChrome(true, song);
    buildPartControls(tracks);

    playBtn.disabled = !tracks.length;
    seekEl.disabled = true;
    seekEl.value = 0;
    timeEl.textContent = '00:00 / 00:00';
    statusEl.textContent = tracks.length
      ? (isMobileOrWeChat() ? '正在加载合唱简谱…' : `正在加载合唱简谱与 ${tracks.length} 条声部…`)
      : '已加载合唱谱面（声部音频待上传）';

    // 1. 加载网格时间轴并优先渲染简谱（不阻塞首屏视觉）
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
      window.tjSetGridCursorMode('highlight');
    }
    const estDur = estimateGridDuration(st.grid);
    if (estDur > 0) {
      st.duration = estDur;
      seekEl.max = estDur;
      seekEl.disabled = false;
      timeEl.textContent = `00:00 / ${fmtTime(estDur)}`;
    }
    renderChorusPages(song, st.grid);
    renderChorusFollow(0);

    if (!tracks.length) return;

    // 2. 手机端 / 微信端改为按需加载：先显示简谱与控制台，点击播放时只下载当前勾选声部
    if (isMobileOrWeChat()) {
      playBtn.disabled = false;
      updateLoadingStatusText();
      return;
    }

    // 3. 桌面端并行按需预加载当前已勾选的声部（带真实百分比）
    const toPreload = tracks.filter(tr => st.enabled.get(tr.id));
    try {
      await Promise.all(toPreload.map(tr => loadTrackBuffer(tr, epoch)));
      if (epoch !== st.loadEpoch || !st.active) return;
      playBtn.disabled = false;
      updateLoadingStatusText();
      renderChorusFollow(currentTime());
    } catch (err) {
      if (epoch !== st.loadEpoch || !st.active) return;
      if (st.buffers.size > 0) playBtn.disabled = false;
      updateLoadingStatusText();
    }
  }

  // 播放栏事件绑定（iOS / 微信手势内同步解锁 AudioContext，并按需加载已选声部）
  playBtn.onclick = async () => {
    if (!st.active || !st.song || !st.tracks.length) return;
    if (st.playing) {
      pausePlayback();
      return;
    }
    unlockAudioContextSync();

    let enabledTracks = st.tracks.filter(tr => st.enabled.get(tr.id));
    if (!enabledTracks.length) {
      // 用户取消勾选了全部声部时，自动恢复全选以便有声音播放
      st.tracks.forEach(tr => st.enabled.set(tr.id, true));
      syncPartButtonsUI();
      enabledTracks = st.tracks.slice();
    }

    const missing = enabledTracks.filter(tr => !st.buffers.has(tr.id));
    if (!missing.length) {
      startPlaybackAt(st.offset, false);
      return;
    }

    const epoch = st.loadEpoch;
    st.pendingPlay = true;
    playBtn.disabled = true;
    playBtn.textContent = '加载中…';
    updateLoadingStatusText();

    try {
      await Promise.all(missing.map(tr => loadTrackBuffer(tr, epoch)));
      if (epoch !== st.loadEpoch || !st.active || !st.pendingPlay) return;
      if (st.audioCtx && st.audioCtx.state === 'suspended') {
        await st.audioCtx.resume().catch(() => {});
      }
      startPlaybackAt(st.offset, false);
    } catch (err) {
      if (epoch !== st.loadEpoch || !st.active) return;
      st.pendingPlay = false;
      playBtn.disabled = false;
      playBtn.textContent = '▶ 播放';
      statusEl.textContent = '加载失败：' + (err?.message || '请检查网络后重试');
    }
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
    if (st.playing && st.audioCtx) {
      const cur = currentTime();
      const now = st.audioCtx.currentTime;
      st.offset = cur;
      st.startedAt = now;
      st.rate = newRate;
      for (const entry of st.sources) {
        try {
          entry.src.playbackRate.setValueAtTime(newRate, now);
          entry.startedOffset = cur;
          entry.startedAtCtx = now;
          entry.rate = newRate;
        } catch {}
      }
    } else {
      st.rate = newRate;
    }
  };

  document.getElementById('cursorModeSwitch')?.addEventListener('click', () => {
    if (st.active) renderChorusFollow(currentTime());
  });

  // =========================================================================
  // 4. 教师端「导入合唱曲目」弹窗（仅 IS_TEACHER_MODE === true 可用）
  // =========================================================================
  const importDialog = document.createElement('dialog');
  importDialog.className = 'import-dialog chorus-import-dialog';
  importDialog.innerHTML = `
    <form method="dialog"><button class="close-dialog" type="submit" aria-label="关闭">×</button></form>
    <div class="ch-dialog-title-row">
      <h2>导入合唱曲目</h2>
      <button type="button" class="btn-secondary ch-ai-cfg-btn" data-ch-ai-cfg-btn>⚙ AI 识谱设置</button>
    </div>
    <p class="hint">请选择合唱模式，并上传合唱简谱与对应音频；导入完成后即可点击「制作跟谱」绘制整组大谱表小节格子。</p>

    <div class="ch-mode-cards" role="radiogroup" aria-label="选择合唱导入模式">
      <label class="ch-mode-card is-selected" data-ch-mode-card="full_split">
        <input type="radio" name="choralMode" value="full_split" checked>
        <div class="ch-mode-card-body">
          <strong>模式 A：成品分离模式（有成品音频）</strong>
          <small>拖入成品合唱音视频自动分离，或分别拖入伴奏与人声；播放端直接复用「伴奏 + 导唱」界面。</small>
        </div>
      </label>
      <label class="ch-mode-card" data-ch-mode-card="multi_part">
        <input type="radio" name="choralMode" value="multi_part">
        <div class="ch-mode-card-body">
          <strong>模式 B：多声部模式（分部教唱）</strong>
          <small>自由增删任意数量声部，分别上传各声部音频与可选总伴奏；支持单声部独听与任意合奏组合。</small>
        </div>
      </label>
    </div>

    <div class="ch-common-fields">
      <label>曲目名称（必填）
        <input id="chTitleInput" type="text" maxlength="100" placeholder="例如：你来了 / 领航">
      </label>
      <label>副标题 / 调号拍号（选填）
        <input id="chSubtitleInput" type="text" maxlength="80" placeholder="例如：四声部 SATB · 1=F · 4/4">
      </label>
      <div class="photo-label" data-ch-score-label>合唱简谱文件（必填 · 支持多张图片 JPG/PNG/WebP、PDF 或 Word 拖拽上传）</div>
      <div class="ch-pages-manager" data-ch-pages-mgr hidden></div>
      <label class="drop-zone ch-score-drop" data-ch-score-drop tabindex="0">
        <span data-ch-score-text>将合唱简谱图片（可多选）、PDF 或 Word（.docx/.doc）拖到这里，或点击选择</span>
        <input type="file" data-ch-score-input accept="image/jpeg,image/png,image/webp,application/pdf,.pdf,.docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword" multiple hidden>
      </label>
    </div>

    <!-- 模式 A：成品分离模式 -->
    <section class="ch-mode-panel" data-ch-panel="full_split">
      <div class="ch-submode-tabs" role="radiogroup" aria-label="成品音频上传方式">
        <label class="ch-sub-tab" data-ch-split-tab="keep" hidden>
          <input type="radio" name="chSplitSource" value="keep" hidden>
          保留现有音轨（不修改音频）
        </label>
        <label class="ch-sub-tab is-active" data-ch-split-tab="auto_split">
          <input type="radio" name="chSplitSource" value="auto_split" checked hidden>
          拖入一首成品合唱音视频（自动分离）
        </label>
        <label class="ch-sub-tab" data-ch-split-tab="dual_upload">
          <input type="radio" name="chSplitSource" value="dual_upload" hidden>
          直接分别拖入伴奏与人声
        </label>
      </div>

      <div class="ch-keep-audio-box" data-ch-split-box="keep" hidden>
        当前已保存伴奏与人声导唱音轨；如只需改名或追加简谱页，保持此项即可。
      </div>

      <div data-ch-split-box="auto_split">
        <label class="drop-zone" data-ch-full-drop tabindex="0">
          <span data-ch-full-text>将成品合唱音频或 MV 拖到这里，或点击选择（自动分离伴奏与人声导唱）</span>
          <input type="file" data-ch-full-input accept="audio/*,video/*,.mp3,.m4a,.wav,.flac,.mp4,.mov,.mkv,.webm" hidden>
        </label>
      </div>

      <div class="ch-dual-grid" data-ch-split-box="dual_upload" hidden>
        <label class="drop-zone" data-ch-acc-drop tabindex="0">
          <span data-ch-acc-text>伴奏音频（必填）· 拖入或点击选择</span>
          <input type="file" data-ch-acc-input accept="audio/*,.mp3,.m4a,.wav,.flac" hidden>
        </label>
        <label class="drop-zone" data-ch-voc-drop tabindex="0">
          <span data-ch-voc-text>人声 / 导唱音频（必填）· 拖入或点击选择</span>
          <input type="file" data-ch-voc-input accept="audio/*,.mp3,.m4a,.wav,.flac" hidden>
        </label>
      </div>
    </section>

    <!-- 模式 B：多声部模式 -->
    <section class="ch-mode-panel" data-ch-panel="multi_part" hidden>
      <div class="ch-templates-bar">
        <span class="ch-templates-label">快捷模板：</span>
        <button type="button" class="btn-secondary ch-tpl-btn" data-ch-tpl="2">二声部</button>
        <button type="button" class="btn-secondary ch-tpl-btn" data-ch-tpl="3">三声部</button>
        <button type="button" class="btn-secondary ch-tpl-btn" data-ch-tpl="4">四声部 SATB（女高/女低/男高/男低）</button>
        <button type="button" class="btn-secondary ch-add-part-btn" data-ch-add-part>＋ 添加声部</button>
      </div>

      <div class="ch-ai-bar" data-ch-ai-bar>
        <div class="ch-ai-bar-top">
          <button type="button" class="ch-ai-run-btn" data-ch-ai-run>✨ AI 识谱（自动填谱）</button>
          <span class="ch-ai-status" data-ch-ai-status>上传多页简谱图片后可一键逐页识谱；也可不配 API Key，在声部中直接粘贴简谱合成钢琴音。</span>
        </div>
        <div class="ch-ai-pages" data-ch-ai-pages hidden></div>
      </div>

      <div class="ch-parts-list" data-ch-parts-list></div>

      <div class="ch-master-acc-wrap">
        <div class="photo-label">总伴奏音频（可选）</div>
        <div class="ch-master-acc-row">
          <label class="drop-zone ch-compact-drop" data-ch-macc-drop tabindex="0">
            <span data-ch-macc-text>可选：将总伴奏音频拖到这里，或点击选择</span>
            <input type="file" data-ch-macc-input accept="audio/*,.mp3,.m4a,.wav,.flac" hidden>
          </label>
          <button type="button" class="btn-secondary ch-clear-btn" data-ch-macc-clear hidden>清除</button>
        </div>
      </div>
    </section>

    <div class="ch-import-footer">
      <progress data-ch-progress max="100" value="0" style="width:100%"></progress>
      <p class="ch-import-status" data-ch-import-status role="status">请填写曲目名称、上传合唱简谱并添加音频。</p>
      <div class="ch-import-actions">
        <button type="button" class="btn-secondary" data-ch-cancel>取消</button>
        <button type="button" class="ch-submit-btn" data-ch-submit>开始导入合唱曲目</button>
      </div>
    </div>
  `;
  document.body.append(importDialog);

  // 4.1 通用 AI 视觉接口本地配置弹窗（仅保存在当前浏览器 localStorage，绝不写入代码或上传仓库）
  const aiCfgDialog = document.createElement('dialog');
  aiCfgDialog.className = 'import-dialog ch-ai-cfg-dialog';
  aiCfgDialog.innerHTML = `
    <form method="dialog"><button class="close-dialog" type="submit" aria-label="关闭">×</button></form>
    <h3>AI 识谱视觉接口设置</h3>
    <p class="hint">支持任意 OpenAI 兼容视觉接口及 Google Gemini；所有配置<strong>仅保存在当前浏览器 localStorage 中</strong>，绝不上传至 GitHub。</p>
    <div class="ch-ai-presets">
      <span class="ch-templates-label">一键预设：</span>
      <button type="button" class="btn-secondary ch-ai-preset-btn" data-ai-preset="gemini">Google Gemini</button>
      <button type="button" class="btn-secondary ch-ai-preset-btn" data-ai-preset="openai_compat">国内通用（OpenAI 兼容格式）</button>
    </div>
    <p class="ch-ai-preset-hint" data-ai-preset-hint></p>
    <div class="ch-common-fields ch-ai-fields">
      <label>接口地址（Base URL）
        <input type="text" data-ai-base-url placeholder="https://generativelanguage.googleapis.com/v1beta/openai">
      </label>
      <label>密钥（API Key）
        <div class="ch-ai-key-row">
          <input type="password" data-ai-api-key autocomplete="off" placeholder="仅保存在本机浏览器，留空则不调用在线 AI">
          <button type="button" class="btn-secondary ch-ai-eye-btn" data-ai-eye>显示</button>
        </div>
      </label>
      <label>模型名称
        <input type="text" data-ai-model placeholder="例如：gemini-2.5-flash / qwen-vl-max / glm-4v-plus">
      </label>
    </div>
    <div class="ch-import-actions">
      <button type="button" class="btn-secondary" data-ai-clear>清空密钥</button>
      <button type="button" class="btn-secondary" data-ai-cancel>取消</button>
      <button type="button" class="ch-submit-btn" data-ai-save>保存配置</button>
    </div>
  `;
  document.body.append(aiCfgDialog);

  const aq = sel => aiCfgDialog.querySelector(sel);
  const aiBaseUrlInp = aq('[data-ai-base-url]');
  const aiApiKeyInp = aq('[data-ai-api-key]');
  const aiModelInp = aq('[data-ai-model]');
  const aiEyeBtn = aq('[data-ai-eye]');
  const aiPresetHint = aq('[data-ai-preset-hint]');
  let activeAiPreset = 'gemini';

  function syncAiPresetUI(presetId) {
    activeAiPreset = presetId === 'openai_compat' ? 'openai_compat' : 'gemini';
    const presets = window.ChoralPianoSynth?.AI_PRESETS;
    aiCfgDialog.querySelectorAll('[data-ai-preset]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.aiPreset === activeAiPreset);
    });
    if (aiPresetHint && presets?.[activeAiPreset]) {
      aiPresetHint.textContent = presets[activeAiPreset].hint || '';
    }
  }

  function openAiCfgModal() {
    if (!isTeacher() || !window.ChoralPianoSynth) return;
    const cfg = window.ChoralPianoSynth.getAiConfig();
    aiBaseUrlInp.value = cfg.baseUrl || '';
    aiApiKeyInp.value = cfg.apiKey || '';
    aiModelInp.value = cfg.model || '';
    aiApiKeyInp.type = 'password';
    aiEyeBtn.textContent = '显示';
    syncAiPresetUI(cfg.preset);
    aiCfgDialog.showModal();
  }

  aiCfgDialog.querySelectorAll('[data-ai-preset]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.aiPreset;
      const preset = window.ChoralPianoSynth?.AI_PRESETS?.[id];
      syncAiPresetUI(id);
      if (preset) {
        aiBaseUrlInp.value = preset.baseUrl;
        aiModelInp.value = preset.model;
      }
    };
  });
  aiEyeBtn.onclick = () => {
    const show = aiApiKeyInp.type === 'password';
    aiApiKeyInp.type = show ? 'text' : 'password';
    aiEyeBtn.textContent = show ? '隐藏' : '显示';
  };
  aq('[data-ai-clear]').onclick = () => {
    window.ChoralPianoSynth?.clearAiKey();
    aiApiKeyInp.value = '';
    setAiStatus('已清空本地保存的 API Key。');
  };
  aq('[data-ai-cancel]').onclick = () => aiCfgDialog.close();
  aq('[data-ai-save]').onclick = () => {
    window.ChoralPianoSynth?.saveAiConfig({
      preset: activeAiPreset,
      baseUrl: aiBaseUrlInp.value,
      apiKey: aiApiKeyInp.value,
      model: aiModelInp.value,
    });
    aiCfgDialog.close();
    setAiStatus('AI 识谱配置已保存到当前浏览器（localStorage）。');
  };

  const dq = sel => importDialog.querySelector(sel);
  const dialogTitleEl = dq('.ch-dialog-title-row h2');
  const scoreLabelEl = dq('[data-ch-score-label]');
  const pagesMgrEl = dq('[data-ch-pages-mgr]');
  const keepTabEl = dq('[data-ch-split-tab="keep"]');
  const aiCfgBtn = dq('[data-ch-ai-cfg-btn]');
  const aiRunBtn = dq('[data-ch-ai-run]');
  const aiStatusEl = dq('[data-ch-ai-status]');
  const aiPagesEl = dq('[data-ch-ai-pages]');
  if (aiCfgBtn) aiCfgBtn.onclick = openAiCfgModal;
  const titleInput = dq('#chTitleInput');
  const subtitleInput = dq('#chSubtitleInput');
  const scoreDrop = dq('[data-ch-score-drop]');
  const scoreText = dq('[data-ch-score-text]');
  const scoreInput = dq('[data-ch-score-input]');
  const fullDrop = dq('[data-ch-full-drop]');
  const fullText = dq('[data-ch-full-text]');
  const fullInput = dq('[data-ch-full-input]');
  const accDrop = dq('[data-ch-acc-drop]');
  const accText = dq('[data-ch-acc-text]');
  const accInput = dq('[data-ch-acc-input]');
  const vocDrop = dq('[data-ch-voc-drop]');
  const vocText = dq('[data-ch-voc-text]');
  const vocInput = dq('[data-ch-voc-input]');
  const mAccDrop = dq('[data-ch-macc-drop]');
  const mAccText = dq('[data-ch-macc-text]');
  const mAccInput = dq('[data-ch-macc-input]');
  const mAccClear = dq('[data-ch-macc-clear]');
  const partsListEl = dq('[data-ch-parts-list]');
  const progEl = dq('[data-ch-progress]');
  const importStatusEl = dq('[data-ch-import-status]');
  const submitBtn = dq('[data-ch-submit]');
  const cancelBtn = dq('[data-ch-cancel]');

  let partSeq = 1;
  let pageItemUid = 1;
  let previewingPartId = '';
  const formState = {
    editSongId: '',
    editSong: null,
    choralMode: 'full_split',
    splitSource: 'auto_split',
    scorePdf: null,
    originalPdf: null,
    scoreImages: [],
    pageItems: [], // [{ uid, kind: 'existing'|'new_image'|'new_pdf', name?, file?, previewUrl?, origIndex? }]
    docConverting: false,
    fullMedia: null,
    accFile: null,
    vocFile: null,
    masterAccFile: null,
    existingMasterAcc: '',
    clearMasterAcc: false,
    parts: [],
    aiBusy: false,
    aiPageResults: [], // [{ status: 'idle'|'running'|'ok'|'error', error?, partsMap?, key?, bpm? }]
    busy: false,
  };

  function makePart(name, overrides) {
    const isPiano = overrides?.inputMode === 'piano' || overrides?.sourceType === 'piano_synth';
    return {
      id: overrides?.id || ('part-' + (partSeq++)),
      name,
      inputMode: isPiano ? 'piano' : 'upload',
      sourceType: isPiano ? 'piano_synth' : 'upload',
      file: null,
      existingAudioUrl: overrides?.existingAudioUrl || '',
      key: overrides?.key || '1=C',
      bpm: Number(overrides?.bpm) || 80,
      jianpu: typeof overrides?.jianpu === 'string' ? overrides.jianpu : '',
      synthToken: '',
      synthFilename: '',
      synthFormat: '',
      synthSizeBytes: 0,
      synthDuration: 0,
      audioUrl: overrides?.existingAudioUrl || '',
      synthDirty: false,
      synthJustSaved: false,
      synthBusy: false,
      synthMsg: '',
    };
  }

  function revokePagePreviewUrls() {
    for (const item of (formState.pageItems || [])) {
      if (item && item.kind === 'new_image' && item.previewUrl && item.previewUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(item.previewUrl); } catch {}
      }
    }
  }

  function syncAiImagesFromPageItems() {
    const newImgs = formState.pageItems.filter(it => it.kind === 'new_image' && it.file).map(it => it.file);
    formState.scoreImages = newImgs;
    formState.scorePdf = (formState.pageItems.find(it => it.kind === 'new_pdf') || {}).file || null;
    if (formState.aiPageResults.length !== newImgs.length) {
      formState.aiPageResults = newImgs.map(() => ({ status: 'idle' }));
    }
    renderAiPagesBar();
  }

  function renderPagesManager() {
    if (!pagesMgrEl) return;
    const items = formState.pageItems || [];
    if (!items.length) {
      pagesMgrEl.hidden = true;
      pagesMgrEl.replaceChildren();
      return;
    }
    pagesMgrEl.hidden = false;
    pagesMgrEl.replaceChildren();

    const tip = document.createElement('div');
    if (formState.editSongId) {
      const origPages = Array.isArray(formState.editSong?.pages) ? formState.editSong.pages : [];
      const pureAppend = origPages.length > 0
        && items.length >= origPages.length
        && origPages.every((name, idx) => items[idx]?.kind === 'existing' && items[idx]?.name === name);
      tip.className = 'ch-pages-tip' + (pureAppend ? ' is-safe' : ' is-warn');
      tip.textContent = pureAppend
        ? `共 ${items.length} 页 · 原有第 1~${origPages.length} 页未变动，保存后将完整保留已画好的「制作跟谱」格子与时间轴。`
        : `共 ${items.length} 页 · 已调整/替换/删除原有页面，保存后将按新页序自动重排对应跟谱格子。`;
    } else {
      tip.className = 'ch-pages-tip is-safe';
      tip.textContent = `共 ${items.length} 页${formState.originalPdf ? ' · 已关联原谱 PDF' : ''} · 支持调序、单页替换、删页或在末尾继续追加新页。`;
    }
    pagesMgrEl.append(tip);

    const grid = document.createElement('div');
    grid.className = 'ch-pages-grid';
    items.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'ch-page-thumb-card';

      const preview = document.createElement('div');
      preview.className = 'ch-page-thumb-preview';
      if (item.kind === 'new_pdf') {
        const pdfTag = document.createElement('div');
        pdfTag.className = 'ch-page-pdf-tag';
        pdfTag.textContent = 'PDF';
        preview.append(pdfTag);
      } else {
        const img = document.createElement('img');
        img.src = item.previewUrl || '';
        img.alt = `第 ${idx + 1} 页`;
        preview.append(img);
      }

      const meta = document.createElement('div');
      meta.className = 'ch-page-thumb-meta';
      const tag = item.kind === 'existing' ? '原有页' : item.kind === 'new_pdf' ? '追加 PDF' : '新增页';
      meta.textContent = `第 ${idx + 1} 页 · ${tag}`;
      meta.title = item.name || item.file?.name || '';

      const actions = document.createElement('div');
      actions.className = 'ch-page-thumb-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn-secondary ch-pg-btn';
      upBtn.textContent = '↑';
      upBtn.title = '上移一页';
      upBtn.disabled = idx === 0 || formState.busy || formState.docConverting;
      upBtn.onclick = () => {
        formState.originalPdf = null;
        [items[idx - 1], items[idx]] = [items[idx], items[idx - 1]];
        syncAiImagesFromPageItems();
        renderPagesManager();
      };

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn-secondary ch-pg-btn';
      downBtn.textContent = '↓';
      downBtn.title = '下移一页';
      downBtn.disabled = idx === items.length - 1 || formState.busy || formState.docConverting;
      downBtn.onclick = () => {
        formState.originalPdf = null;
        [items[idx + 1], items[idx]] = [items[idx], items[idx + 1]];
        syncAiImagesFromPageItems();
        renderPagesManager();
      };

      const repBtn = document.createElement('button');
      repBtn.type = 'button';
      repBtn.className = 'btn-secondary ch-pg-btn';
      repBtn.textContent = '换';
      repBtn.title = '替换此页图片';
      repBtn.disabled = formState.busy || formState.docConverting;
      repBtn.onclick = () => {
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = 'image/jpeg,image/png,image/webp';
        picker.onchange = () => {
          const f = picker.files?.[0];
          if (!f) return;
          formState.originalPdf = null;
          if (item.kind === 'new_image' && item.previewUrl?.startsWith('blob:')) {
            try { URL.revokeObjectURL(item.previewUrl); } catch {}
          }
          items[idx] = {
            uid: 'pg-' + (pageItemUid++),
            kind: 'new_image',
            file: f,
            previewUrl: URL.createObjectURL(f),
          };
          syncAiImagesFromPageItems();
          renderPagesManager();
        };
        picker.click();
      };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-secondary ch-pg-btn is-danger';
      delBtn.textContent = '×';
      delBtn.title = '删除此页';
      delBtn.disabled = items.length <= 1 || formState.busy || formState.docConverting;
      delBtn.onclick = () => {
        if (items.length <= 1) return;
        formState.originalPdf = null;
        const removed = items.splice(idx, 1)[0];
        if (removed?.kind === 'new_image' && removed.previewUrl?.startsWith('blob:')) {
          try { URL.revokeObjectURL(removed.previewUrl); } catch {}
        }
        syncAiImagesFromPageItems();
        renderPagesManager();
      };

      actions.append(upBtn, downBtn, repBtn, delBtn);
      card.append(preview, meta, actions);
      grid.append(card);
    });
    pagesMgrEl.append(grid);
  }

  function setAiStatus(msg) {
    if (aiStatusEl) aiStatusEl.textContent = msg;
  }

  function fmtBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  }

  function stitchAiPagesIntoParts() {
    const pages = formState.aiPageResults || [];
    if (!pages.some(p => p && p.status === 'ok')) return;
    formState.parts.forEach(part => {
      const segs = [];
      pages.forEach(pr => {
        const txt = pr && pr.status === 'ok' && pr.partsMap ? (pr.partsMap[part.id] || '').trim() : '';
        if (txt) segs.push(txt);
      });
      if (segs.length) {
        part.jianpu = segs.join('\n');
        if (part.synthToken) part.synthDirty = true;
      }
    });
  }

  function renderAiPagesBar() {
    if (!aiPagesEl) return;
    const imgs = formState.scoreImages || [];
    if (!imgs.length) {
      aiPagesEl.hidden = true;
      aiPagesEl.replaceChildren();
      return;
    }
    aiPagesEl.hidden = false;
    aiPagesEl.replaceChildren();
    imgs.forEach((img, idx) => {
      const pr = formState.aiPageResults[idx] || { status: 'idle' };
      const chip = document.createElement('span');
      chip.className = 'ch-ai-page-chip is-' + pr.status;
      const label = document.createElement('span');
      const statusTxt = pr.status === 'running' ? '识别中…'
        : pr.status === 'ok' ? '✓ 已识别'
        : pr.status === 'error' ? '✕ 失败'
        : '待识别';
      label.textContent = `第 ${idx + 1} 页 · ${statusTxt}`;
      if (pr.error) chip.title = pr.error;
      chip.append(label);

      if (pr.status === 'ok' || pr.status === 'error') {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'ch-ai-retry-btn';
        retryBtn.textContent = '重识';
        retryBtn.disabled = formState.aiBusy || formState.busy;
        retryBtn.onclick = () => runAiRecognition([idx]);
        chip.append(retryBtn);
      }
      aiPagesEl.append(chip);
    });
  }

  async function runAiRecognition(targetIndices) {
    if (!isTeacher() || formState.aiBusy || formState.busy) return;
    const synth = window.ChoralPianoSynth;
    if (!synth) { setAiStatus('AI 识谱模块未加载，请刷新页面重试。'); return; }
    const imgs = formState.scoreImages || [];
    if (!imgs.length) {
      setAiStatus(formState.scorePdf
        ? 'AI 识谱当前直接支持上传的简谱图片（JPG/PNG/WebP），请同时上传各页图片或直接手动输入简谱。'
        : '请先在上方上传合唱简谱图片（JPG/PNG/WebP），再点击 AI 识谱。');
      return;
    }
    if (!formState.parts.length) {
      setAiStatus('请先添加至少 1 个声部。');
      return;
    }
    const cfg = synth.getAiConfig();
    if (!cfg.apiKey) {
      setAiStatus('尚未配置 API Key，请在弹出的「AI 识谱设置」中填写（仅保存在本机浏览器）。');
      openAiCfgModal();
      return;
    }

    // 自动将未上传音频的声部切到「生成钢琴音」，方便教师直接看到识别结果并校对
    formState.parts.forEach(p => {
      if (!p.file) p.sourceType = 'piano_synth';
    });

    const indices = Array.isArray(targetIndices) && targetIndices.length
      ? targetIndices
      : imgs.map((_, i) => i);

    if (formState.aiPageResults.length !== imgs.length) {
      formState.aiPageResults = imgs.map(() => ({ status: 'idle' }));
    }

    formState.aiBusy = true;
    if (aiRunBtn) aiRunBtn.disabled = true;
    renderPartsEditor();
    renderAiPagesBar();

    let okCount = 0;
    let errCount = 0;
    let lastErr = '';

    for (let step = 0; step < indices.length; step++) {
      const idx = indices[step];
      formState.aiPageResults[idx] = { status: 'running' };
      setAiStatus(indices.length === 1
        ? `正在重新识别第 ${idx + 1} / ${imgs.length} 页…`
        : `正在识别第 ${idx + 1} / ${imgs.length} 页…`);
      renderAiPagesBar();

      try {
        const res = await synth.recognizeScorePage({
          file: imgs[idx],
          parts: formState.parts,
          pageIndex: idx,
          totalPages: imgs.length,
          config: cfg,
        });
        formState.aiPageResults[idx] = {
          status: 'ok',
          partsMap: res.partsMap,
          key: res.key,
          bpm: res.bpm,
        };
        okCount++;

        // 首页若识别出调号/速度且声部仍为默认值，自动同步
        if (idx === 0) {
          if (res.key) {
            formState.parts.forEach(p => { if (p.key === '1=C') p.key = res.key; });
          }
          if (res.bpm) {
            formState.parts.forEach(p => { if (p.bpm === 80) p.bpm = res.bpm; });
          }
        }
        stitchAiPagesIntoParts();
        renderPartsEditor();
      } catch (err) {
        errCount++;
        lastErr = err?.message || String(err);
        formState.aiPageResults[idx] = { status: 'error', error: lastErr };
      }
      renderAiPagesBar();
    }

    formState.aiBusy = false;
    if (aiRunBtn) aiRunBtn.disabled = false;
    renderAiPagesBar();

    if (errCount === 0) {
      setAiStatus(`AI 识谱完成（共 ${okCount} 页已自动拼接到各声部），请检查错音后试听或生成音轨文件。`);
    } else if (okCount > 0) {
      setAiStatus(`已完成 ${okCount} 页，${errCount} 页失败（${lastErr}），可点击对应页码旁的「重识」单独重试。`);
    } else {
      setAiStatus(`AI 识谱失败：${lastErr}`);
    }
  }

  if (aiRunBtn) aiRunBtn.onclick = () => runAiRecognition();

  async function synthesizeAndSavePart(part) {
    const synth = window.ChoralPianoSynth;
    if (!synth) throw new Error('钢琴合成器模块未加载');
    const txt = (part.jianpu || '').trim();
    if (!txt) {
      if (part.existingAudioUrl) {
        throw new Error(`检测到简谱代码为空，已阻止生成以免覆盖现有音轨（${part.existingAudioUrl}）；请先粘贴完整简谱后再生成`);
      }
      throw new Error(`声部「${part.name || part.id}」的简谱为空，请先输入简谱或使用 AI 识谱`);
    }

    const { buffer, parsed } = await synth.renderPianoBuffer(txt, { key: part.key, bpm: part.bpm });
    const wavBlob = synth.encodeMonoWav(buffer);
    const editId = formState.editSongId || '';
    const qs = new URLSearchParams({
      partId: part.id,
      duration: parsed.totalSec.toFixed(2),
      ...(editId ? { songId: editId } : {}),
    });
    const res = await fetch(`/api/admin/chorus/synth-audio?${qs.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wavBlob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '保存合成音轨失败');

    part.inputMode = 'piano';
    part.sourceType = 'piano_synth';
    part.synthFilename = data.filename || '';
    part.synthFormat = (data.format || 'm4a').toUpperCase();
    part.synthSizeBytes = Number(data.sizeBytes) || 0;
    part.synthDuration = Number(data.durationSec) || parsed.totalSec;
    part.audioUrl = data.audioUrl || '';
    part.synthDirty = false;
    part.synthJustSaved = true;

    if (editId) {
      part.synthToken = '';
      if (data.filename) part.existingAudioUrl = data.filename;
      await fetch('/api/admin/chorus/part-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editId,
          partId: part.id,
          name: (part.name || '').trim() || part.id,
          inputMode: 'piano',
          sourceType: 'piano_synth',
          jianpuText: part.jianpu || '',
          key: part.key || '1=C',
          bpm: Number(part.bpm) || 80,
          audioUrl: data.filename || part.existingAudioUrl || '',
        }),
      }).catch(() => {});
    } else {
      part.synthToken = data.token || '';
    }
    return data;
  }

  function applyTemplate(type) {
    partSeq = 1;
    if (type === '2') {
      formState.parts = [makePart('一声部'), makePart('二声部')];
    } else if (type === '3') {
      formState.parts = [makePart('一声部'), makePart('二声部'), makePart('三声部')];
    } else {
      formState.parts = [makePart('女高 (S)'), makePart('女低 (A)'), makePart('男高 (T)'), makePart('男低 (B)')];
    }
    renderPartsEditor();
  }

  function bindDropZone(zoneEl, inputEl, onFiles) {
    zoneEl.ondragover = e => { e.preventDefault(); zoneEl.classList.add('dragging'); };
    zoneEl.ondragleave = e => { if (!zoneEl.contains(e.relatedTarget)) zoneEl.classList.remove('dragging'); };
    zoneEl.ondrop = e => {
      e.preventDefault();
      zoneEl.classList.remove('dragging');
      if (e.dataTransfer?.files?.length) onFiles(e.dataTransfer.files);
    };
    zoneEl.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputEl.click(); }
    };
    inputEl.onchange = () => {
      if (inputEl.files?.length) onFiles(inputEl.files);
      inputEl.value = '';
    };
  }

  function setImportStatus(msg, pct) {
    if (typeof pct === 'number') progEl.value = Math.max(0, Math.min(100, pct));
    importStatusEl.textContent = msg;
  }

  async function handleScoreFiles(fileList) {
    if (formState.docConverting || formState.busy) return;
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const isImg = window.tjIsScoreImage || (f => /^image\/(jpeg|png|webp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name || ''));
    const isPdf = window.tjIsScorePdf || (f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''));
    const isWord = window.tjIsScoreWord || (f => /\.(docx|doc)$/i.test(f.name || ''));
    const imgs = files.filter(isImg);
    const docs = files.filter(f => isPdf(f) || isWord(f));
    if (!imgs.length && !docs.length) {
      setImportStatus('仅支持 JPG、PNG、WebP 图片、PDF 或 Word（.docx / .doc）格式的合唱简谱');
      return;
    }
    if (imgs.some(f => f.size > 20 * 1024 * 1024)) {
      setImportStatus('单张简谱图片不能超过 20 MB');
      return;
    }
    const wasEmpty = formState.pageItems.length === 0;
    if (imgs.length) {
      if (formState.pageItems.length + imgs.length > 30) {
        setImportStatus('简谱总页数不能超过 30 页');
        return;
      }
      formState.originalPdf = null;
      imgs.forEach(f => {
        formState.pageItems.push({
          uid: 'pg-' + (pageItemUid++),
          kind: 'new_image',
          file: f,
          previewUrl: URL.createObjectURL(f),
        });
      });
      syncAiImagesFromPageItems();
      renderPagesManager();
      scoreDrop.classList.add('has-files');
      scoreText.textContent = formState.editSongId
        ? `当前共 ${formState.pageItems.length} 页 · 继续拖入图片、PDF 或 Word 可追加到末尾`
        : `已选 ${formState.pageItems.length} 页简谱 · 继续拖入可追加到末尾`;
      if (!formState.editSongId && !titleInput.value.trim() && imgs[0]) {
        titleInput.value = imgs[0].name.replace(/\.[^.]+$/, '');
      }
      if (formState.editSongId) {
        setImportStatus(`已在末尾追加 ${imgs.length} 页新简谱，点击「保存素材修改」生效。`);
      }
    }
    if (docs.length) {
      formState.docConverting = true;
      submitBtn.disabled = true;
      renderPagesManager();
      try {
        for (const doc of docs) {
          const remain = 30 - formState.pageItems.length;
          if (remain <= 0) {
            setImportStatus('合唱简谱已达 30 页上限');
            break;
          }
          const res = await window.tjConvertScoreDoc(doc, {
            maxPages: remain,
            onStatus: msg => setImportStatus(msg),
          });
          res.pages.forEach(f => {
            formState.pageItems.push({
              uid: 'pg-' + (pageItemUid++),
              kind: 'new_image',
              file: f,
              previewUrl: URL.createObjectURL(f),
            });
          });
          if (wasEmpty && !imgs.length && docs.length === 1 && res.pdfFile) {
            formState.originalPdf = res.pdfFile;
          } else {
            formState.originalPdf = null;
          }
          if (!formState.editSongId && !titleInput.value.trim()) {
            titleInput.value = doc.name.replace(/\.[^.]+$/, '');
          }
          syncAiImagesFromPageItems();
          renderPagesManager();
          scoreDrop.classList.add('has-files');
          scoreText.textContent = formState.editSongId
            ? `当前共 ${formState.pageItems.length} 页 · 继续拖入图片、PDF 或 Word 可追加到末尾`
            : `已选 ${formState.pageItems.length} 页简谱${formState.originalPdf ? '（已关联原谱 PDF）' : ''} · 继续拖入可追加到末尾`;
          setImportStatus(`已自动拆页生成 ${res.pages.length} 页高清简谱${formState.originalPdf ? '，并已保留原谱 PDF' : ''}。`);
        }
      } catch (err) {
        setImportStatus(err?.message || '文档转换失败');
      } finally {
        formState.docConverting = false;
        submitBtn.disabled = false;
        renderPagesManager();
      }
    }
  }

  function renderPartsEditor() {
    partsListEl.replaceChildren();
    formState.parts.forEach((part, idx) => {
      const card = document.createElement('div');
      card.className = 'ch-part-card';
      card.dataset.partId = part.id;

      const head = document.createElement('div');
      head.className = 'ch-part-card-head';

      const idxBadge = document.createElement('span');
      idxBadge.className = 'ch-part-idx';
      idxBadge.textContent = `#${idx + 1}`;

      const nameInp = document.createElement('input');
      nameInp.type = 'text';
      nameInp.className = 'ch-part-name-input';
      nameInp.maxLength = 40;
      nameInp.value = part.name;
      nameInp.placeholder = `声部 ${idx + 1} 名称`;
      nameInp.oninput = () => { part.name = nameInp.value; };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-secondary ch-part-del';
      delBtn.textContent = '删除';
      delBtn.disabled = formState.parts.length <= 1;
      delBtn.onclick = () => {
        if (formState.parts.length <= 1) return;
        formState.parts = formState.parts.filter(p => p.id !== part.id);
        renderPartsEditor();
      };

      head.append(idxBadge, nameInp, delBtn);

      const tabs = document.createElement('div');
      tabs.className = 'ch-part-source-tabs';

      const tabUpload = document.createElement('button');
      tabUpload.type = 'button';
      tabUpload.className = 'ch-src-tab' + (part.sourceType === 'upload' ? ' is-active' : '');
      tabUpload.textContent = '拖拽上传音频';
      tabUpload.onclick = () => { part.sourceType = 'upload'; part.inputMode = 'upload'; renderPartsEditor(); };

      const tabSynth = document.createElement('button');
      tabSynth.type = 'button';
      tabSynth.className = 'ch-src-tab' + (part.sourceType === 'piano_synth' ? ' is-active' : '');
      tabSynth.textContent = '生成钢琴音';
      tabSynth.onclick = () => { part.sourceType = 'piano_synth'; part.inputMode = 'piano'; renderPartsEditor(); };

      tabs.append(tabUpload, tabSynth);

      const body = document.createElement('div');
      body.className = 'ch-part-card-body';

      if (part.sourceType === 'upload') {
        const dz = document.createElement('label');
        dz.className = 'drop-zone ch-compact-drop' + ((part.file || part.existingAudioUrl) ? ' has-files' : '');
        dz.tabIndex = 0;
        const txt = document.createElement('span');
        txt.textContent = part.file
          ? `已选新音频：${part.file.name}`
          : part.existingAudioUrl
            ? `已保留现有音频：${part.existingAudioUrl}（拖入新文件可替换）`
            : `将「${part.name || '该声部'}」音频拖到这里，或点击选择`;
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'audio/*,.mp3,.m4a,.wav,.flac';
        inp.hidden = true;
        dz.append(txt, inp);
        bindDropZone(dz, inp, files => {
          const f = files[0];
          if (!f) return;
          part.file = f;
          txt.textContent = `已选音频：${f.name}`;
          dz.classList.add('has-files');
        });
        body.append(dz);
      } else {
        const panel = document.createElement('div');
        panel.className = 'ch-piano-panel';

        const ctrlRow = document.createElement('div');
        ctrlRow.className = 'ch-piano-controls';

        // 调号选择
        const keyLbl = document.createElement('label');
        keyLbl.className = 'ch-piano-field';
        keyLbl.textContent = '调号';
        const keySel = document.createElement('select');
        const keyOpts = window.ChoralPianoSynth?.KEY_OPTIONS || [
          { value: '1=C', label: '1=C' },
          { value: '1=bD', label: '1=bD (#C)' },
          { value: '1=D', label: '1=D' },
          { value: '1=bE', label: '1=bE (#D)' },
          { value: '1=E', label: '1=E' },
          { value: '1=F', label: '1=F' },
          { value: '1=#F', label: '1=#F (bG)' },
          { value: '1=G', label: '1=G' },
          { value: '1=bA', label: '1=bA (#G)' },
          { value: '1=A', label: '1=A' },
          { value: '1=bB', label: '1=bB (#A)' },
          { value: '1=B', label: '1=B' },
        ];
        keyOpts.forEach(opt => {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          if (opt.value === part.key) o.selected = true;
          keySel.append(o);
        });
        keySel.onchange = () => {
          part.key = keySel.value;
          if (part.synthToken || part.existingAudioUrl) part.synthDirty = true;
        };
        keyLbl.append(keySel);

        // 速度 BPM
        const bpmLbl = document.createElement('label');
        bpmLbl.className = 'ch-piano-field';
        bpmLbl.textContent = '速度 (BPM)';
        const bpmInp = document.createElement('input');
        bpmInp.type = 'number';
        bpmInp.min = '30';
        bpmInp.max = '240';
        bpmInp.step = '1';
        bpmInp.value = String(part.bpm || 80);
        bpmInp.oninput = () => {
          const v = Number(bpmInp.value);
          if (Number.isFinite(v) && v >= 30 && v <= 240) {
            part.bpm = Math.round(v);
            if (part.synthToken || part.existingAudioUrl) part.synthDirty = true;
          }
        };
        bpmLbl.append(bpmInp);

        // 一键同步调号/BPM 到全部声部
        const syncAllBtn = document.createElement('button');
        syncAllBtn.type = 'button';
        syncAllBtn.className = 'btn-secondary ch-piano-sync-btn';
        syncAllBtn.textContent = '同步调号与速度到全部声部';
        syncAllBtn.onclick = () => {
          const k = part.key;
          const b = part.bpm || 80;
          formState.parts.forEach(p => {
            if (p.key !== k || p.bpm !== b) {
              p.key = k;
              p.bpm = b;
              if (p.synthToken || p.existingAudioUrl) p.synthDirty = true;
            }
          });
          renderPartsEditor();
          setAiStatus(`已将调号（${k}）与速度（${b} BPM）同步到全部 ${formState.parts.length} 个声部。`);
        };

        ctrlRow.append(keyLbl, bpmLbl, syncAllBtn);

        // 简谱文本框
        const ta = document.createElement('textarea');
        ta.className = 'ch-jianpu-input';
        ta.rows = 3;
        ta.spellcheck = false;
        ta.placeholder = "输入或粘贴简谱，例如：1 2 3 4 | 5 - 5. (6 5) | 3 (2 1) 2 - | 1' #4 b7 0 |";
        ta.value = part.jianpu || '';
        ta.oninput = () => {
          part.jianpu = ta.value;
          if (part.synthToken || part.existingAudioUrl) part.synthDirty = true;
        };

        const example = document.createElement('div');
        example.className = 'ch-jianpu-example';
        example.textContent = "示例：1 2 3 4 | (5.) ((3)) 3[1 2 3] (5) | ~ (5) - 0 |  （'高八度 ,低八度 -延音 .附点 ~连音线 ()八分 (())十六分 3[]/t()三连音）";

        // 按钮行：试听 + 生成音轨文件 + 状态提示
        const actRow = document.createElement('div');
        actRow.className = 'ch-piano-actions';

        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'btn-secondary ch-piano-btn';
        const isPlayingThis = previewingPartId === part.id;
        previewBtn.textContent = isPlayingThis ? '■ 停止试听' : '▶ 试听钢琴音';
        previewBtn.onclick = async () => {
          const synth = window.ChoralPianoSynth;
          if (!synth) return;
          if (previewingPartId === part.id) {
            previewingPartId = '';
            synth.stopPreview();
            renderPartsEditor();
            return;
          }
          if (!(part.jianpu || '').trim()) {
            part.synthMsg = '请先输入简谱后再试听';
            renderPartsEditor();
            return;
          }
          previewBtn.disabled = true;
          previewBtn.textContent = '合成试听中…';
          try {
            const { buffer, parsed } = await synth.renderPianoBuffer(part.jianpu, { key: part.key, bpm: part.bpm });
            previewingPartId = part.id;
            part.synthMsg = `试听中（${parsed.noteCount} 个音，${fmtTime(parsed.totalSec)}）`;
            renderPartsEditor();
            synth.playPreviewBuffer(buffer, () => {
              if (previewingPartId === part.id) {
                previewingPartId = '';
                part.synthMsg = '';
                renderPartsEditor();
              }
            });
          } catch (err) {
            previewingPartId = '';
            part.synthMsg = '试听失败：' + (err?.message || String(err));
            renderPartsEditor();
          }
        };

        const genBtn = document.createElement('button');
        genBtn.type = 'button';
        genBtn.className = 'ch-piano-gen-btn';
        genBtn.disabled = part.synthBusy || formState.busy;
        genBtn.textContent = part.synthBusy ? '正在合成并压缩…' : ((part.synthToken || part.synthJustSaved) && !part.synthDirty ? '重新生成音轨文件' : '🎹 生成音轨文件');
        genBtn.onclick = async () => {
          if (part.synthBusy || formState.busy) return;
          const txt = (part.jianpu || '').trim();
          if (!txt) {
            part.synthMsg = part.existingAudioUrl
              ? `⚠ 检测到当前简谱为空，已阻止生成以免覆盖现有音轨（${part.existingAudioUrl}）；请先粘贴完整简谱后再生成`
              : '请先输入简谱后再生成音轨文件';
            renderPartsEditor();
            return;
          }
          part.synthBusy = true;
          part.synthMsg = '正在本地合成并轻量化保存…';
          renderPartsEditor();
          try {
            await synthesizeAndSavePart(part);
            part.synthMsg = '';
          } catch (err) {
            part.synthMsg = '生成失败：' + (err?.message || String(err));
          } finally {
            part.synthBusy = false;
            renderPartsEditor();
          }
        };

        const badge = document.createElement('span');
        badge.className = 'ch-piano-badge';
        if (part.synthMsg) {
          badge.textContent = part.synthMsg;
          badge.classList.toggle('is-error', /失败|请先|阻止/.test(part.synthMsg));
        } else if (part.synthJustSaved || part.synthToken) {
          badge.classList.add(part.synthDirty ? 'is-stale' : 'is-ready');
          badge.textContent = part.synthDirty
            ? `已修改简谱，点「生成音轨文件」更新（当前 ${fmtTime(part.synthDuration)} · ${fmtBytes(part.synthSizeBytes)}）`
            : `✓ 已生成轻量化音轨并保存简谱（${fmtTime(part.synthDuration)} · ${fmtBytes(part.synthSizeBytes)} · ${part.synthFormat}）`;
        } else if (part.existingAudioUrl) {
          const hasSavedJianpu = !!(part.jianpu || '').trim();
          if (part.synthDirty) {
            badge.classList.add('is-stale');
            badge.textContent = `已修改简谱，点「生成音轨文件」覆盖更新（原音轨：${part.existingAudioUrl}）`;
          } else if (hasSavedJianpu) {
            badge.classList.add('is-ready');
            badge.textContent = '✓ 已保留现有音轨与简谱代码，可直接修改或续贴新页后重新生成';
          } else {
            badge.classList.add('is-warn');
            badge.textContent = '⚠ 历史曲目未保存原简谱代码（无法从音频反推）；如需修改或续页，请粘贴完整简谱后再生成，以免覆盖现有音轨';
          }
        }

        actRow.append(previewBtn, genBtn, badge);
        panel.append(ctrlRow, ta, example, actRow);
        body.append(panel);
      }

      card.append(head, tabs, body);
      partsListEl.append(card);
    });
  }

  function syncModeUI() {
    const isEdit = !!formState.editSongId;
    importDialog.querySelectorAll('[data-ch-mode-card]').forEach(card => {
      const active = card.dataset.chModeCard === formState.choralMode;
      card.classList.toggle('is-selected', active);
      card.classList.toggle('is-locked', isEdit && !active);
      const radio = card.querySelector('input[type="radio"]');
      if (radio) {
        radio.checked = active;
        radio.disabled = isEdit && !active;
      }
    });
    importDialog.querySelectorAll('[data-ch-panel]').forEach(panel => {
      panel.hidden = panel.dataset.chPanel !== formState.choralMode;
    });
    if (keepTabEl) keepTabEl.hidden = !isEdit;
    importDialog.querySelectorAll('[data-ch-split-tab]').forEach(tab => {
      const active = tab.dataset.chSplitTab === formState.splitSource;
      tab.classList.toggle('is-active', active);
      const radio = tab.querySelector('input[type="radio"]');
      if (radio) radio.checked = active;
    });
    importDialog.querySelectorAll('[data-ch-split-box]').forEach(box => {
      box.hidden = box.dataset.chSplitBox !== formState.splitSource;
    });
  }

  function resetImportModal() {
    window.ChoralPianoSynth?.stopPreview();
    revokePagePreviewUrls();
    previewingPartId = '';
    formState.editSongId = '';
    formState.editSong = null;
    formState.choralMode = 'full_split';
    formState.splitSource = 'auto_split';
    formState.scorePdf = null;
    formState.originalPdf = null;
    formState.scoreImages = [];
    formState.pageItems = [];
    formState.docConverting = false;
    formState.fullMedia = null;
    formState.accFile = null;
    formState.vocFile = null;
    formState.masterAccFile = null;
    formState.existingMasterAcc = '';
    formState.clearMasterAcc = false;
    formState.aiBusy = false;
    formState.aiPageResults = [];
    formState.busy = false;
    if (dialogTitleEl) dialogTitleEl.textContent = '导入合唱曲目';
    if (scoreLabelEl) scoreLabelEl.textContent = '合唱简谱文件（必填 · 支持多张图片 JPG/PNG/WebP、PDF 或 Word 拖拽上传）';
    submitBtn.textContent = '开始导入合唱曲目';
    setAiStatus('上传多页简谱图片、PDF 或 Word 后可一键逐页识谱；也可不配 API Key，在声部中直接粘贴简谱合成钢琴音。');
    renderAiPagesBar();
    renderPagesManager();
    titleInput.value = '';
    subtitleInput.value = '';
    scoreText.textContent = '将合唱简谱图片（可多选）、PDF 或 Word（.docx/.doc）拖到这里，或点击选择';
    scoreDrop.classList.remove('has-files');
    fullText.textContent = '将成品合唱音频或 MV 拖到这里，或点击选择（自动分离伴奏与人声导唱）';
    fullDrop.classList.remove('has-files');
    accText.textContent = '伴奏音频（必填）· 拖入或点击选择';
    accDrop.classList.remove('has-files');
    vocText.textContent = '人声 / 导唱音频（必填）· 拖入或点击选择';
    vocDrop.classList.remove('has-files');
    mAccText.textContent = '可选：将总伴奏音频拖到这里，或点击选择';
    mAccDrop.classList.remove('has-files');
    mAccClear.hidden = true;
    submitBtn.disabled = false;
    cancelBtn.disabled = false;
    setImportStatus('请填写曲目名称、上传合唱简谱并添加音频。', 0);
    applyTemplate('2');
    syncModeUI();
  }

  async function openChorusEditModal(song) {
    if (!isTeacher() || !song?.id) return;
    resetImportModal();
    let meta = song;
    try {
      const r = await fetch(`/api/admin/chorus/meta?id=${encodeURIComponent(song.id)}`, { cache: 'no-store' });
      const d = await r.json();
      if (r.ok && d?.song) meta = d.song;
    } catch {}

    formState.editSongId = meta.id;
    formState.editSong = meta;
    formState.choralMode = getChoralMode(meta);
    formState.splitSource = formState.choralMode === 'full_split' ? 'keep' : 'auto_split';
    titleInput.value = meta.title || '';
    subtitleInput.value = meta.subtitle || '';

    if (dialogTitleEl) dialogTitleEl.textContent = `修改合唱素材 · ${meta.title || meta.id}`;
    if (scoreLabelEl) scoreLabelEl.textContent = '合唱简谱管理（可调整页序、单页替换/删除，或在末尾追加新页）';
    submitBtn.textContent = '保存素材修改';
    scoreText.textContent = '继续追加新简谱图片（可多选）、PDF 或 Word（.docx/.doc）到末尾（不覆盖已有页）';

    formState.pageItems = (meta.pages || []).map((name, idx) => ({
      uid: 'pg-' + (pageItemUid++),
      kind: 'existing',
      name,
      previewUrl: chUrl(meta, name),
      origIndex: idx,
    }));
    renderPagesManager();

    if (formState.choralMode === 'full_split') {
      accText.textContent = `伴奏音频（留空保留原伴奏：${meta.accompanimentUrl || 'accompaniment.m4a'}）`;
      vocText.textContent = `人声 / 导唱音频（留空保留原人声：${meta.vocalsUrl || 'vocals.m4a'}）`;
    } else {
      partSeq = 1;
      const rawParts = Array.isArray(meta.parts) && meta.parts.length
        ? meta.parts
        : (Array.isArray(meta.tracks) ? meta.tracks.map((t, i) => ({
            id: t.id || `part-${i + 1}`,
            name: t.label || t.id || `声部 ${i + 1}`,
            audioUrl: t.src || '',
            sourceType: 'upload',
          })) : []);
      formState.parts = rawParts.map((p, idx) => {
        const mNum = /^part-(\d+)$/.exec(p.id || '');
        if (mNum) partSeq = Math.max(partSeq, Number(mNum[1]) + 1);
        const mode = p.inputMode || (p.sourceType === 'piano_synth' ? 'piano' : 'upload');
        return makePart(p.name || `声部 ${idx + 1}`, {
          id: p.id || `part-${idx + 1}`,
          inputMode: mode,
          sourceType: mode === 'piano' ? 'piano_synth' : 'upload',
          existingAudioUrl: p.audioUrl || '',
          jianpu: typeof p.jianpuText === 'string' ? p.jianpuText : '',
          key: p.key || '1=C',
          bpm: Number(p.bpm) || 80,
        });
      });
      if (!formState.parts.length) formState.parts = [makePart('一声部')];
      renderPartsEditor();

      formState.existingMasterAcc = meta.accompanimentUrl || '';
      formState.clearMasterAcc = false;
      if (formState.existingMasterAcc) {
        mAccText.textContent = `已保留现有总伴奏：${formState.existingMasterAcc}（拖入新文件可替换，或点清除移除）`;
        mAccDrop.classList.add('has-files');
        mAccClear.hidden = false;
      }
    }

    syncModeUI();
    setImportStatus('已回填现有简谱、声部与简谱代码；可增量追加页数、续贴简谱或替换音频后保存。', 0);
    importDialog.showModal();
  }
  window.tjOpenChorusEditModal = openChorusEditModal;

  // 事件绑定
  importDialog.querySelectorAll('input[name="choralMode"]').forEach(r => {
    r.onchange = () => { formState.choralMode = r.value; syncModeUI(); };
  });
  importDialog.querySelectorAll('[data-ch-split-tab]').forEach(tab => {
    tab.onclick = () => { formState.splitSource = tab.dataset.chSplitTab; syncModeUI(); };
  });
  importDialog.querySelectorAll('[data-ch-tpl]').forEach(btn => {
    btn.onclick = () => applyTemplate(btn.dataset.chTpl);
  });
  dq('[data-ch-add-part]').onclick = () => {
    formState.parts.push(makePart(`声部 ${formState.parts.length + 1}`));
    renderPartsEditor();
  };
  cancelBtn.onclick = () => {
    if (formState.busy) return;
    window.ChoralPianoSynth?.stopPreview();
    previewingPartId = '';
    importDialog.close();
  };
  importDialog.addEventListener('close', () => {
    window.ChoralPianoSynth?.stopPreview();
    previewingPartId = '';
  });
  importDialog.addEventListener('cancel', e => { if (formState.busy || formState.docConverting) e.preventDefault(); });

  bindDropZone(scoreDrop, scoreInput, handleScoreFiles);
  bindDropZone(fullDrop, fullInput, files => {
    const f = files[0];
    if (!f) return;
    formState.fullMedia = f;
    fullText.textContent = `已选成品音视频：${f.name}`;
    fullDrop.classList.add('has-files');
    if (!titleInput.value.trim()) titleInput.value = f.name.replace(/\.[^.]+$/, '');
  });
  bindDropZone(accDrop, accInput, files => {
    const f = files[0];
    if (!f) return;
    formState.accFile = f;
    accText.textContent = `已选伴奏：${f.name}`;
    accDrop.classList.add('has-files');
  });
  bindDropZone(vocDrop, vocInput, files => {
    const f = files[0];
    if (!f) return;
    formState.vocFile = f;
    vocText.textContent = `已选人声：${f.name}`;
    vocDrop.classList.add('has-files');
  });
  bindDropZone(mAccDrop, mAccInput, files => {
    const f = files[0];
    if (!f) return;
    formState.masterAccFile = f;
    mAccText.textContent = `已选总伴奏：${f.name}`;
    mAccDrop.classList.add('has-files');
    mAccClear.hidden = false;
  });
  mAccClear.onclick = () => {
    formState.masterAccFile = null;
    if (formState.existingMasterAcc) {
      formState.existingMasterAcc = '';
      formState.clearMasterAcc = true;
    }
    mAccText.textContent = '可选：将总伴奏音频拖到这里，或点击选择';
    mAccDrop.classList.remove('has-files');
    mAccClear.hidden = true;
  };

  if (chorusImportBtn) {
    chorusImportBtn.onclick = () => {
      if (!isTeacher()) return;
      resetImportModal();
      importDialog.showModal();
    };
  }

  function fileExt(file, fallback) {
    const m = /\.([a-zA-Z0-9]{1,8})$/.exec(file?.name || '');
    return m ? m[1].toLowerCase() : fallback;
  }

  function uploadRawFile(url, file, onPct) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = e => {
        if (e.lengthComputable && onPct) onPct(e.loaded / e.total);
      };
      xhr.onerror = () => reject(new Error('文件上传连接中断，请重试'));
      xhr.onload = () => {
        let data;
        try { data = JSON.parse(xhr.responseText); } catch { return reject(new Error('上传响应异常')); }
        if (xhr.status < 200 || xhr.status >= 300) return reject(new Error(data.error || '上传失败'));
        resolve(data);
      };
      xhr.send(file);
    });
  }

  async function pollChorusJob(id) {
    while (true) {
      await new Promise(r => setTimeout(r, 900));
      const r = await fetch(`/api/admin/chorus/status?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || '状态查询失败');
      setImportStatus(data.stage || '正在处理…', Number(data.progress) || 0);
      if (data.state === 'ready') return data;
      if (data.state === 'failed') throw new Error(data.stage || '处理失败');
    }
  }

  submitBtn.onclick = async () => {
    if (!isTeacher() || formState.busy || formState.docConverting) return;
    const isEdit = !!formState.editSongId;
    const title = titleInput.value.trim();
    const subtitle = subtitleInput.value.trim();
    if (!title) { setImportStatus('请填写合唱曲目名称'); titleInput.focus(); return; }

    if (isEdit) {
      if (!formState.pageItems.length) { setImportStatus('请至少保留 1 页合唱简谱'); return; }
    } else if (!formState.scorePdf && !formState.scoreImages.length) {
      setImportStatus('请上传合唱简谱图片、PDF 或 Word'); return;
    }

    if (formState.choralMode === 'full_split') {
      if (formState.splitSource === 'auto_split' && !formState.fullMedia) {
        setImportStatus('请拖入一首成品合唱音频或视频'); return;
      }
      if (!isEdit && formState.splitSource === 'dual_upload' && (!formState.accFile || !formState.vocFile)) {
        setImportStatus('请同时上传伴奏与人声两条音频'); return;
      }
    } else {
      if (!formState.parts.length) { setImportStatus('请至少保留 1 个声部'); return; }
      const missingUpload = formState.parts.find(p => p.sourceType === 'upload' && !p.file && !(isEdit && p.existingAudioUrl));
      if (missingUpload) {
        setImportStatus(`请为声部「${missingUpload.name || missingUpload.id}」上传音频，或切换为「生成钢琴音」`);
        return;
      }
      const missingSynth = formState.parts.find(p => p.sourceType === 'piano_synth' && !p.synthToken && !(isEdit && p.existingAudioUrl) && !(p.jianpu || '').trim());
      if (missingSynth) {
        setImportStatus(`声部「${missingSynth.name || missingSynth.id}」尚未输入简谱或生成钢琴音轨，请先填谱或切回拖拽上传音频`);
        return;
      }
    }

    window.ChoralPianoSynth?.stopPreview();
    previewingPartId = '';
    formState.busy = true;
    submitBtn.disabled = true;
    cancelBtn.disabled = true;

    try {
      // 若有「生成钢琴音」声部尚未点击生成（或改谱后待更新），导入/保存前自动本地合成并压缩
      if (formState.choralMode === 'multi_part') {
        const needSynth = formState.parts.filter(p =>
          p.sourceType === 'piano_synth'
          && (p.jianpu || '').trim()
          && ((!p.synthToken && !(isEdit && p.existingAudioUrl)) || p.synthDirty)
        );
        for (let i = 0; i < needSynth.length; i++) {
          const p = needSynth[i];
          setImportStatus(`正在本地合成声部「${p.name || p.id}」钢琴音轨 (${i + 1}/${needSynth.length})…`, 1);
          await synthesizeAndSavePart(p);
        }
        if (needSynth.length) renderPartsEditor();
      }

      let id = formState.editSongId;
      let newImagesToUpload = [];
      let newPdfToUpload = null;

      if (isEdit) {
        setImportStatus('正在提交合唱素材修改计划…', 2);
        const pagePlan = [];
        let imgSeq = 0;
        for (const item of formState.pageItems) {
          if (item.kind === 'existing') {
            pagePlan.push({ kind: 'existing', name: item.name });
          } else if (item.kind === 'new_image' && item.file) {
            imgSeq++;
            pagePlan.push({ kind: 'new_image', index: imgSeq });
            newImagesToUpload.push({ index: imgSeq, file: item.file });
          } else if (item.kind === 'new_pdf' && item.file) {
            pagePlan.push({ kind: 'new_pdf' });
            newPdfToUpload = item.file;
          }
        }
        const updatePayload = {
          id,
          title,
          subtitle,
          pagePlan,
          ...(formState.choralMode === 'full_split'
            ? { audioAction: formState.splitSource }
            : {
                clearMasterAcc: formState.clearMasterAcc && !formState.masterAccFile,
                parts: formState.parts.map((p, i) => ({
                  id: p.id,
                  name: (p.name || '').trim() || `声部 ${i + 1}`,
                  inputMode: p.sourceType === 'piano_synth' ? 'piano' : 'upload',
                  sourceType: p.sourceType,
                  existingAudioUrl: p.existingAudioUrl || '',
                  jianpuText: p.jianpu || '',
                  key: p.key || '1=C',
                  bpm: Number(p.bpm) || 80,
                  ...(p.sourceType === 'piano_synth' && p.synthToken ? { synthToken: p.synthToken } : {}),
                })),
              }),
        };
        const updRes = await fetch('/api/admin/chorus/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatePayload),
        });
        const updData = await updRes.json();
        if (!updRes.ok) throw new Error(updData.error || '提交素材修改失败');
      } else {
        setImportStatus('正在创建合唱导入任务…', 2);
        const createPayload = {
          title,
          subtitle,
          choralMode: formState.choralMode,
          ...(formState.choralMode === 'full_split'
            ? { splitSource: formState.splitSource }
            : {
                parts: formState.parts.map((p, i) => ({
                  id: p.id,
                  name: (p.name || '').trim() || `声部 ${i + 1}`,
                  inputMode: p.sourceType === 'piano_synth' ? 'piano' : 'upload',
                  sourceType: p.sourceType,
                  jianpuText: p.jianpu || '',
                  key: p.key || '1=C',
                  bpm: Number(p.bpm) || 80,
                  ...(p.sourceType === 'piano_synth' && p.synthToken ? { synthToken: p.synthToken } : {}),
                })),
              }),
        };
        const createRes = await fetch('/api/admin/chorus/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(createPayload),
        });
        const createData = await createRes.json();
        if (!createRes.ok) throw new Error(createData.error || '创建任务失败');
        id = createData.id;
        newPdfToUpload = formState.scorePdf;
        const orderedNewImgs = formState.pageItems.filter(it => it.kind === 'new_image' && it.file).map(it => it.file);
        newImagesToUpload = (orderedNewImgs.length ? orderedNewImgs : formState.scoreImages).map((file, i) => ({ index: i + 1, file }));
      }

      // 上传合唱简谱（PDF 或多张图片，若保留原谱 PDF 则一并上传供「原谱 PDF ↗」使用）
      if (newPdfToUpload) {
        setImportStatus('正在上传合唱简谱 PDF…', 6);
        await uploadRawFile(`/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=score_pdf&ext=pdf`, newPdfToUpload);
      }
      if (formState.originalPdf) {
        setImportStatus('正在保存原谱 PDF…', 7);
        await uploadRawFile(`/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=original_pdf&ext=pdf`, formState.originalPdf);
      }
      for (let i = 0; i < newImagesToUpload.length; i++) {
        const { index, file } = newImagesToUpload[i];
        setImportStatus(`正在上传合唱简谱第 ${i + 1} / ${newImagesToUpload.length} 页…`, 8 + Math.round(12 * (i + 1) / newImagesToUpload.length));
        await uploadRawFile(`/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=score_image&index=${index}&ext=${fileExt(file, 'jpg')}`, file);
      }

      // 上传音频
      if (formState.choralMode === 'full_split') {
        if (formState.splitSource === 'auto_split' && formState.fullMedia) {
          await uploadRawFile(
            `/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=full_media&ext=${fileExt(formState.fullMedia, 'mp4')}`,
            formState.fullMedia,
            ratio => setImportStatus(`正在上传成品合唱文件… ${Math.round(ratio * 100)}%`, 20 + Math.round(ratio * 25))
          );
        } else if (formState.splitSource === 'dual_upload') {
          if (formState.accFile) {
            await uploadRawFile(
              `/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=accompaniment&ext=${fileExt(formState.accFile, 'mp3')}`,
              formState.accFile,
              ratio => setImportStatus(`正在上传伴奏… ${Math.round(ratio * 100)}%`, 20 + Math.round(ratio * 15))
            );
          }
          if (formState.vocFile) {
            await uploadRawFile(
              `/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=vocals&ext=${fileExt(formState.vocFile, 'mp3')}`,
              formState.vocFile,
              ratio => setImportStatus(`正在上传人声… ${Math.round(ratio * 100)}%`, 35 + Math.round(ratio * 15))
            );
          }
        }
      } else {
        if (formState.masterAccFile) {
          await uploadRawFile(
            `/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=accompaniment&ext=${fileExt(formState.masterAccFile, 'mp3')}`,
            formState.masterAccFile,
            ratio => setImportStatus(`正在上传总伴奏… ${Math.round(ratio * 100)}%`, 20 + Math.round(ratio * 10))
          );
        }
        const uploadParts = formState.parts.filter(p => p.sourceType === 'upload' && p.file);
        for (let i = 0; i < uploadParts.length; i++) {
          const p = uploadParts[i];
          await uploadRawFile(
            `/api/admin/chorus/file?id=${encodeURIComponent(id)}&role=part_audio&partId=${encodeURIComponent(p.id)}&ext=${fileExt(p.file, 'mp3')}`,
            p.file,
            ratio => setImportStatus(`正在上传声部「${p.name}」… ${Math.round(ratio * 100)}%`, 30 + Math.round(((i + ratio) / Math.max(1, uploadParts.length)) * 25))
          );
        }
      }

      // 启动后台处理
      setImportStatus('文件上传完成，正在后台处理音轨与简谱…', 58);
      const startRes = await fetch('/api/admin/chorus/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) throw new Error(startData.error || '启动处理失败');

      const done = await pollChorusJob(id);
      if (done.song && typeof window.tjInvalidateSongCaches === 'function') {
        await window.tjInvalidateSongCaches(done.song).catch(() => {});
      }
      await initChorusCatalog();
      importDialog.close();
      if (done.song) {
        const latest = st.songs.find(s => s.id === done.song.id) || done.song;
        await openChorusSong(latest);
      }
    } catch (err) {
      setImportStatus(err?.message || (isEdit ? '保存素材修改失败，请重试' : '导入失败，请重试'));
    } finally {
      formState.busy = false;
      submitBtn.disabled = false;
      cancelBtn.disabled = false;
    }
  };

  async function refreshChorusSyncDots() {
    if (!isTeacher()) return;
    try {
      const r = await fetch('/api/admin/sync', { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      st.syncMap.clear();
      (d.chorusSongs || []).forEach(c => st.syncMap.set(c.id, c));
      chorusListEl.querySelectorAll('.chorus-song-btn').forEach(btn => {
        const dot = btn.querySelector('.sync-dot');
        if (!dot) return;
        const info = st.syncMap.get(btn.dataset.chorusId);
        const state = info?.state === 'synced' ? 'synced' : info?.state === 'failed' ? 'error' : 'syncing';
        dot.className = 'sync-dot is-' + state;
        dot.title = info?.message || (state === 'synced' ? '已同步公网' : '待同步公网');
      });
    } catch {}
  }
  window.tjRefreshChorusSyncDots = refreshChorusSyncDots;

  // 5. 初始化读取 chorus/catalog.json 渲染侧边栏
  async function initChorusCatalog() {
    try {
      const r = await fetch('chorus/catalog.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) { syncChorusTeacherUI(); return; }
      const data = await r.json();
      const songs = Array.isArray(data?.songs) ? data.songs : [];
      st.songs = songs;
      const showDots = isTeacher();
      chorusListEl.replaceChildren();
      songs.forEach(song => {
        const mode = getChoralMode(song);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'song chorus-song-btn';
        btn.dataset.chorusId = song.id;
        const badgeText = mode === 'full_split' ? '成品合唱' : `${getPartCount(song)}声部`;
        const row = document.createElement('div');
        row.className = 'song-row';
        const titleSpan = document.createElement('span');
        titleSpan.className = 'song-title';
        titleSpan.textContent = song.title;
        const metaWrap = document.createElement('span');
        metaWrap.className = 'chorus-card-meta';
        const badgeSpan = document.createElement('span');
        badgeSpan.className = 'chorus-badge';
        badgeSpan.textContent = badgeText;
        metaWrap.append(badgeSpan);
        if (showDots) {
          const info = st.syncMap.get(song.id);
          const syncState = info?.state === 'synced' ? 'synced' : info?.state === 'failed' ? 'error' : 'syncing';
          const dot = document.createElement('i');
          dot.className = 'sync-dot is-' + syncState;
          dot.title = info?.message || (syncState === 'synced' ? '已同步公网' : '待同步公网');
          metaWrap.append(dot);
        }
        row.append(titleSpan, metaWrap);
        const sub = document.createElement('small');
        sub.textContent = song.subtitle || '';
        btn.append(row, sub);
        btn.onclick = () => openChorusSong(song);
        chorusListEl.append(btn);
      });
      syncChorusTeacherUI();
      if (st.active && st.song) highlightChorusSidebar(st.song.id);
      else if (st.activeFullSplitSong) highlightChorusSidebar(st.activeFullSplitSong.id);
    } catch {
      syncChorusTeacherUI();
    }
  }
  window.tjRefreshChorusCatalog = initChorusCatalog;
  window.tjOnChorusRenamed = async function (updatedSong) {
    if (updatedSong) {
      if (st.active && st.song && st.song.id === updatedSong.id) {
        st.song.title = updatedSong.title;
        st.song.subtitle = updatedSong.subtitle;
        const h1 = document.querySelector('.song-heading h1');
        if (h1) h1.textContent = `${updatedSong.title}（合唱）`;
      } else if (st.activeFullSplitSong && st.activeFullSplitSong.id === updatedSong.id) {
        st.activeFullSplitSong.title = updatedSong.title;
        st.activeFullSplitSong.subtitle = updatedSong.subtitle;
        const h1 = document.querySelector('.song-heading h1');
        if (h1) h1.textContent = updatedSong.title;
      }
    }
    await initChorusCatalog();
  };
  initChorusCatalog();
  setInterval(() => { if (isTeacher() && st.songs.length) refreshChorusSyncDots(); }, 5000);
})();
