(() => {
  'use strict';

  const LS_ENABLED = 'tj_clicker_enabled';
  const LS_NAV_MODE = 'tj_clicker_nav_mode';
  const LS_BINDINGS = 'tj_clicker_bindings';
  const LS_FS_ZOOM = 'tj_clicker_fs_zoom';

  const ZOOM_MIN = 0.7;
  const ZOOM_MAX = 1.8;
  const ZOOM_STEP = 0.1;

  const DEFAULT_BINDINGS = {
    playPause: ['Tab'],
    songSelect: ['Enter'],
    prev: ['PageUp', 'ArrowUp', 'ArrowLeft'],
    next: ['PageDown', 'ArrowDown', 'ArrowRight'],
    bigScreen: ['F5', 'Shift+F5', 'Escape'],
    togglePart: ['b', 'B', '.'],
  };

  const ACTION_LABELS = {
    playPause: '播放 / 暂停',
    songSelect: '选曲模式',
    prev: '上一小节 / 上滚',
    next: '下一小节 / 下滚',
    bigScreen: '大屏模式',
    togglePart: '切换伴奏 / 声部',
  };

  // ---------- State ----------
  let enabled = readBool(LS_ENABLED, true);
  let navMode = localStorage.getItem(LS_NAV_MODE) === 'scroll' ? 'scroll' : 'measure';
  let bindings = loadBindings();
  let fsZoomSaved = loadFsZoom();
  let normalZoomBeforeBig = 1.0;

  let tabTimer = null;
  let hyperlinkTapCount = 0;
  let toastTimer = null;

  let isBigScreen = false;
  let sidebarWasCollapsedBeforeBig = false;

  let inSongSelect = false;
  let songSelectTimer = null;
  let songSelectIdx = -1;
  let songSelectButtons = [];
  let sidebarWasCollapsedBeforeSelect = false;

  let inZoomMode = false;
  let zoomModeTimer = null;

  let fsZoomBarEl = null;
  let fsZoomPctEl = null;
  let fsBarFadeTimer = null;

  let panelOpen = false;
  let testingMode = false;
  let lastTestKeyToken = '';

  function readBool(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      if (v === null) return fallback;
      return v === '1' || v === 'true';
    } catch {
      return fallback;
    }
  }

  function saveBool(key, val) {
    try { localStorage.setItem(key, val ? '1' : '0'); } catch {}
  }

  function clampZoom(z) {
    const n = Number(z);
    if (!Number.isFinite(n)) return 1.0;
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(n * 10) / 10));
  }

  function loadFsZoom() {
    try {
      const raw = localStorage.getItem(LS_FS_ZOOM);
      return raw ? clampZoom(parseFloat(raw)) : 1.0;
    } catch {
      return 1.0;
    }
  }

  function saveFsZoom(z) {
    fsZoomSaved = clampZoom(z);
    try { localStorage.setItem(LS_FS_ZOOM, String(fsZoomSaved)); } catch {}
    refreshPanelZoomUI();
  }

  function loadBindings() {
    try {
      const raw = localStorage.getItem(LS_BINDINGS);
      if (!raw) return cloneDefaults();
      const parsed = JSON.parse(raw);
      const out = cloneDefaults();
      for (const k of Object.keys(DEFAULT_BINDINGS)) {
        if (Array.isArray(parsed[k]) && parsed[k].length) {
          out[k] = parsed[k].filter(x => typeof x === 'string' && x);
        }
      }
      return out;
    } catch {
      return cloneDefaults();
    }
  }

  function saveBindings() {
    try { localStorage.setItem(LS_BINDINGS, JSON.stringify(bindings)); } catch {}
  }

  function cloneDefaults() {
    const out = {};
    for (const k of Object.keys(DEFAULT_BINDINGS)) {
      out[k] = DEFAULT_BINDINGS[k].slice();
    }
    return out;
  }

  function keyTokenFromEvent(e) {
    const k = e.key || '';
    if (!k) return '';
    if (k === 'F5' && e.shiftKey) return 'Shift+F5';
    return k;
  }

  function matchesBinding(action, e) {
    const list = bindings[action] || [];
    const token = keyTokenFromEvent(e);
    if (list.includes(token)) return true;
    if (e.key && list.includes(e.key)) return true;
    return false;
  }

  // ---------- Styles ----------
  function injectStyles() {
    if (document.getElementById('tj-clicker-styles')) return;
    const style = document.createElement('style');
    style.id = 'tj-clicker-styles';
    style.textContent = `
      .tj-clicker-wrap { position: relative; display: inline-flex; align-items: center; }
      @media (max-width: 768px) {
        .tj-clicker-wrap, .tj-fs-zoom-bar { display: none !important; }
      }
      .tj-clicker-btn.is-off { opacity: 0.6; }
      .tj-clicker-panel {
        position: absolute; top: calc(100% + 8px); right: 0; z-index: 1200;
        width: 336px; max-width: calc(100vw - 24px);
        background: #fff; color: #1e293b; border: 1px solid #cbd5e1;
        border-radius: 12px; box-shadow: 0 14px 36px rgba(15, 23, 42, 0.18);
        padding: 14px; font-size: 13px; line-height: 1.5;
      }
      .tj-clicker-panel[hidden] { display: none !important; }
      .tj-clicker-panel h3 {
        margin: 0 0 10px; font-size: 14px; font-weight: 700; color: #0f172a;
        display: flex; align-items: center; justify-content: space-between;
      }
      .tj-clicker-row {
        display: flex; align-items: center; justify-content: space-between;
        gap: 8px; padding: 6px 0; border-bottom: 1px solid #f1f5f9;
      }
      .tj-clicker-row label { font-weight: 600; color: #334155; cursor: pointer; }
      .tj-clicker-row select {
        font-size: 12px; padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 6px;
        background: #f8fafc; color: #0f172a; max-width: 180px;
      }
      .tj-clicker-zoom-ctrl {
        display: inline-flex; align-items: center; gap: 4px;
      }
      .tj-clicker-zoom-val {
        min-width: 44px; text-align: center; font-weight: 700; color: #0f172a; font-size: 12px;
      }
      .tj-clicker-test {
        margin-top: 10px; padding: 10px; border-radius: 8px;
        background: #f8fafc; border: 1px solid #e2e8f0;
      }
      .tj-clicker-test.is-listening {
        background: #eff6ff; border-color: #3b82f6;
      }
      .tj-clicker-test-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
      }
      .tj-clicker-test-readout {
        margin: 8px 0; padding: 6px 8px; border-radius: 6px;
        background: #fff; border: 1px dashed #cbd5e1;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px; color: #0f172a; min-height: 28px;
      }
      .tj-clicker-bind-grid {
        display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 8px;
      }
      .tj-clicker-mini-btn {
        font-size: 11px; padding: 4px 7px; border-radius: 6px;
        border: 1px solid #cbd5e1; background: #fff; color: #334155;
        cursor: pointer; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .tj-clicker-mini-btn:hover { background: #f1f5f9; border-color: #94a3b8; }
      .tj-clicker-mini-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .tj-clicker-foot {
        display: flex; justify-content: space-between; align-items: center; margin-top: 8px;
      }
      .tj-clicker-toast {
        position: fixed; left: 50%; bottom: 13%; transform: translateX(-50%);
        z-index: 9999; pointer-events: none;
        padding: 12px 24px; border-radius: 999px;
        background: rgba(15, 23, 42, 0.84); color: #fff;
        font-size: clamp(18px, 2.2vw, 28px); font-weight: 700;
        letter-spacing: 0.02em; text-align: center;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
        backdrop-filter: blur(6px);
        max-width: 86vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        transition: opacity 0.18s ease;
      }
      .tj-clicker-toast[hidden] { display: none !important; }
      .song.tj-clicker-song-hover {
        outline: 3px solid #f59e0b !important;
        outline-offset: 2px;
        background: #fef3c7 !important;
        color: #92400e !important;
      }
      .tj-fs-zoom-bar {
        position: fixed; right: 20px; bottom: 84px; z-index: 9500;
        display: inline-flex; align-items: center; gap: 6px;
        padding: 6px 10px; border-radius: 999px;
        background: rgba(15, 23, 42, 0.78); color: #fff;
        backdrop-filter: blur(6px);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
        font-size: 13px; font-weight: 600;
        transition: opacity 0.25s ease, bottom 0.2s ease;
        opacity: 1;
      }
      body.player-collapsed .tj-fs-zoom-bar { bottom: 76px; }
      body.is-chorus-mode:not(.player-collapsed) .tj-fs-zoom-bar { bottom: 138px; }
      .tj-fs-zoom-bar[hidden] { display: none !important; }
      .tj-fs-zoom-bar.is-faded { opacity: 0.25; }
      .tj-fs-zoom-bar:hover, .tj-fs-zoom-bar:focus-within { opacity: 1 !important; }
      .tj-fs-zoom-bar button {
        border: 1px solid rgba(255, 255, 255, 0.28);
        background: rgba(255, 255, 255, 0.12); color: #fff;
        border-radius: 999px; padding: 3px 10px; font-size: 13px; font-weight: 700;
        cursor: pointer; line-height: 1.3;
      }
      .tj-fs-zoom-bar button:hover { background: rgba(255, 255, 255, 0.26); }
      .tj-fs-zoom-pct { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; }
    `;
    document.head.append(style);
  }

  // ---------- Toast ----------
  let toastEl = null;
  function ensureToast() {
    if (toastEl) return toastEl;
    toastEl = document.createElement('div');
    toastEl.className = 'tj-clicker-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.hidden = true;
    document.body.append(toastEl);
    return toastEl;
  }

  function showToast(text, durationMs = 1200) {
    const el = ensureToast();
    clearTimeout(toastTimer);
    el.textContent = text;
    el.hidden = false;
    if (durationMs > 0) {
      toastTimer = setTimeout(() => {
        if (!inSongSelect && !inZoomMode) el.hidden = true;
      }, durationMs);
    }
  }

  // ---------- Unified Score Zoom Helpers ----------
  function isInBigScreen() {
    return isBigScreen || !!document.fullscreenElement;
  }

  function getCurrentScoreZoom() {
    if (window.tjMainScoreZoom && typeof window.tjMainScoreZoom.get === 'function') {
      return window.tjMainScoreZoom.get();
    }
    return 1.0;
  }

  function applyScoreZoom(targetZoom, persistIfFullscreen = true) {
    const z = clampZoom(targetZoom);
    if (window.tjMainScoreZoom) {
      if (z === 1.0) window.tjMainScoreZoom.reset();
      else window.tjMainScoreZoom.set(z);
    }
    if (persistIfFullscreen && isInBigScreen()) {
      saveFsZoom(z);
    }
    updateFsZoomBar();
    return z;
  }

  function stepScoreZoom(delta) {
    const next = clampZoom(getCurrentScoreZoom() + delta);
    applyScoreZoom(next, true);
    showToast(`🔍 ${Math.round(next * 100)}%`);
    return next;
  }

  function resetScoreZoom() {
    applyScoreZoom(1.0, true);
    showToast('🔍 100%（适配宽度）');
  }

  // ---------- Floating Fullscreen Zoom Bar ----------
  function resetFsBarFade() {
    if (!fsZoomBarEl) return;
    fsZoomBarEl.classList.remove('is-faded');
    clearTimeout(fsBarFadeTimer);
    if (!fsZoomBarEl.hidden) {
      fsBarFadeTimer = setTimeout(() => {
        if (fsZoomBarEl && !fsZoomBarEl.hidden) {
          fsZoomBarEl.classList.add('is-faded');
        }
      }, 3000);
    }
  }

  function ensureFsZoomBar() {
    if (fsZoomBarEl) return fsZoomBarEl;
    fsZoomBarEl = document.createElement('div');
    fsZoomBarEl.className = 'tj-fs-zoom-bar';
    fsZoomBarEl.hidden = true;
    fsZoomBarEl.setAttribute('role', 'region');
    fsZoomBarEl.setAttribute('aria-label', '全屏谱面缩放');
    fsZoomBarEl.innerHTML = `
      <button type="button" data-fs-zoom="out" title="缩小谱面 (-)">−</button>
      <span class="tj-fs-zoom-pct" data-fs-zoom-pct>100%</span>
      <button type="button" data-fs-zoom="in" title="放大谱面 (+)">＋</button>
      <button type="button" data-fs-zoom="reset" title="重置为 100% (0)">重置</button>
    `;
    fsZoomPctEl = fsZoomBarEl.querySelector('[data-fs-zoom-pct]');

    fsZoomBarEl.querySelector('[data-fs-zoom="out"]').onclick = () => {
      stepScoreZoom(-ZOOM_STEP);
      resetFsBarFade();
    };
    fsZoomBarEl.querySelector('[data-fs-zoom="in"]').onclick = () => {
      stepScoreZoom(ZOOM_STEP);
      resetFsBarFade();
    };
    fsZoomBarEl.querySelector('[data-fs-zoom="reset"]').onclick = () => {
      resetScoreZoom();
      resetFsBarFade();
    };
    fsZoomBarEl.addEventListener('pointerenter', resetFsBarFade);
    fsZoomBarEl.addEventListener('pointermove', resetFsBarFade);
    document.body.append(fsZoomBarEl);
    return fsZoomBarEl;
  }

  function updateFsZoomBar() {
    const bar = ensureFsZoomBar();
    const show = isInBigScreen() && window.innerWidth > 768;
    bar.hidden = !show;
    if (fsZoomPctEl) {
      fsZoomPctEl.textContent = `${Math.round(getCurrentScoreZoom() * 100)}%`;
    }
    if (show) resetFsBarFade();
    else clearTimeout(fsBarFadeTimer);
  }

  window.addEventListener('tj-score-zoom-change', () => {
    if (fsZoomPctEl) {
      fsZoomPctEl.textContent = `${Math.round(getCurrentScoreZoom() * 100)}%`;
    }
  });

  // ---------- Conflict Guard ----------
  function isInputFocused() {
    const el = document.activeElement;
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      if (!['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file'].includes(type)) {
        return true;
      }
    }
    return false;
  }

  function isBlockedByUI() {
    if (window.innerWidth <= 768) return true;
    if (document.querySelector('dialog[open]')) return true;
    if (typeof manualEditorOpen !== 'undefined' && manualEditorOpen) return true;
    if (document.body.classList.contains('is-manual-editing')) return true;
    if (isInputFocused()) return true;
    return false;
  }

  // ---------- Helpers for App Integration ----------
  function isChorusMode() {
    return document.body.classList.contains('is-chorus-mode');
  }

  function scrollTargetToCenter(pageEl, relY) {
    if (!pageEl) return;
    const scoresEl = document.getElementById('scores');
    const cs = scoresEl ? getComputedStyle(scoresEl) : null;
    const isLocalScroll = scoresEl && cs && (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && scoresEl.scrollHeight > scoresEl.clientHeight + 4;
    if (isLocalScroll) {
      const sRect = scoresEl.getBoundingClientRect();
      const pRect = pageEl.getBoundingClientRect();
      const yInView = (pRect.top - sRect.top) + relY * pRect.height;
      const targetTop = scoresEl.scrollTop + yInView - sRect.height * 0.5;
      scoresEl.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      return;
    }
    const y = pageEl.getBoundingClientRect().top + relY * pageEl.clientHeight;
    window.scrollTo({ top: Math.max(0, window.scrollY + y - window.innerHeight * 0.5), behavior: 'smooth' });
  }

  function scrollScoreHalfScreen(dir) {
    const scoresEl = document.getElementById('scores');
    const cs = scoresEl ? getComputedStyle(scoresEl) : null;
    const isLocalScroll = scoresEl && cs && (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && scoresEl.scrollHeight > scoresEl.clientHeight + 4;
    if (isLocalScroll) {
      const step = Math.max(120, Math.round(scoresEl.clientHeight * 0.5));
      scoresEl.scrollBy({ top: dir * step, behavior: 'smooth' });
    } else {
      const step = Math.max(120, Math.round(window.innerHeight * 0.5));
      window.scrollBy({ top: dir * step, behavior: 'smooth' });
    }
    showToast(dir < 0 ? '⬆ 向上滚谱' : '⬇ 向下滚谱');
  }

  // ---------- Actions ----------
  function doPlayPause() {
    if (isChorusMode()) {
      const chPlay = document.querySelector('.chorus-player-bar [data-ch-play]');
      if (!chPlay || chPlay.disabled) {
        showToast('⏳ 合唱音频加载中…');
        return;
      }
      const wasPlaying = /暂停/.test(chPlay.textContent || '');
      chPlay.click();
      showToast(wasPlaying ? '⏸ 暂停' : '▶ 播放');
      return;
    }

    const playBtn = document.getElementById('play');
    if (!playBtn) return;
    if (playBtn.disabled) {
      if (typeof warmTracks === 'function') warmTracks();
      showToast('⏳ 音频加载中…');
      return;
    }
    const wasPlaying = typeof playing !== 'undefined' ? playing : /暂停/.test(playBtn.textContent || '');
    playBtn.click();
    showToast(wasPlaying ? '⏸ 暂停' : '▶ 播放');
  }

  function doNavigateMeasure(dir) {
    if (navMode === 'scroll') {
      scrollScoreHalfScreen(dir);
      return;
    }

    if (isChorusMode()) {
      const noteBtns = Array.from(document.querySelectorAll('#scores .page .notes .note'));
      if (!noteBtns.length) {
        scrollScoreHalfScreen(dir);
        return;
      }
      let curIdx = -1;
      const activeSweep = Array.from(document.querySelectorAll('#scores .grid-sweep-block')).find(el => !el.hidden);
      if (activeSweep) {
        const pageEl = activeSweep.closest('.page');
        const swTop = parseFloat(activeSweep.style.top) || 0;
        const swLeft = parseFloat(activeSweep.style.left) || 0;
        let bestDist = Infinity;
        noteBtns.forEach((btn, idx) => {
          if (btn.closest('.page') !== pageEl) return;
          const bTop = parseFloat(btn.style.top) || 0;
          const bLeft = parseFloat(btn.style.left) || 0;
          const bW = parseFloat(btn.style.width) || 0;
          const d = Math.abs(bTop - swTop) * 10 + (swLeft >= bLeft - 0.5 && swLeft <= bLeft + bW + 0.5 ? 0 : Math.abs(bLeft - swLeft));
          if (d < bestDist) { bestDist = d; curIdx = idx; }
        });
      }
      const nextIdx = curIdx < 0
        ? (dir > 0 ? 0 : noteBtns.length - 1)
        : Math.max(0, Math.min(noteBtns.length - 1, curIdx + dir));
      const targetBtn = noteBtns[nextIdx];
      targetBtn.click();
      const pageEl = targetBtn.closest('.page');
      const relY = ((parseFloat(targetBtn.style.top) || 0) + (parseFloat(targetBtn.style.height) || 0) * 0.5) / 100;
      scrollTargetToCenter(pageEl, relY);
      const label = targetBtn.getAttribute('aria-label') || `第 ${nextIdx + 1} 小节`;
      const mMatch = label.match(/第\s*\d+\s*小节/);
      showToast((dir < 0 ? '⏮ ' : '⏭ ') + (mMatch ? mMatch[0] : `第 ${nextIdx + 1} 小节`));
      return;
    }

    if (typeof activeGrid !== 'undefined' && activeGrid && Array.isArray(activeGrid.timeline) && activeGrid.timeline.length) {
      const tl = activeGrid.timeline;
      const curT = (typeof audios !== 'undefined' && audios[0]) ? (audios[0].currentTime || 0) : 0;
      let curIdx = -1;
      for (let i = 0; i < tl.length; i++) {
        const endT = Number.isFinite(tl[i].endTime) && tl[i].endTime > tl[i].startTime
          ? tl[i].endTime
          : (i < tl.length - 1 ? tl[i + 1].startTime : curT + 1);
        if (curT >= tl[i].startTime && curT < endT) {
          curIdx = i;
          break;
        }
        if (curT >= tl[i].startTime) curIdx = i;
      }
      const nextIdx = curIdx < 0
        ? 0
        : Math.max(0, Math.min(tl.length - 1, curIdx + dir));
      const item = tl[nextIdx];
      const m = activeGrid.measuresById?.get(item.measureId);
      if (typeof duration !== 'undefined' && duration > 0 && typeof seek === 'function') {
        seek(item.startTime);
      } else if (typeof warmTracks === 'function') {
        warmTracks();
      }
      if (m) {
        const pageNum = activeGrid.perPage ? ((m.pageIndex || 0) + 1) : 1;
        const stage = document.querySelector(activeGrid.perPage ? `#scores .page[data-page="${pageNum}"]` : '#scores .grid-score-stage');
        const relY = (m.y1 + m.y2) * 0.5;
        scrollTargetToCenter(stage, relY);
      }
      showToast((dir < 0 ? '⏮ ' : '⏭ ') + `第 ${item.measureId} 小节`);
      return;
    }

    if (typeof activeTimeline !== 'undefined' && activeTimeline && Array.isArray(activeTimeline.timed)) {
      const bars = activeTimeline.timed.filter(a => a.type === 'barline');
      if (bars.length) {
        const curT = (typeof audios !== 'undefined' && audios[0]) ? (audios[0].currentTime || 0) : 0;
        let curIdx = -1;
        for (let i = 0; i < bars.length; i++) {
          if (curT >= bars[i].timestamp - 0.05) curIdx = i;
        }
        const nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(bars.length - 1, curIdx + dir));
        const target = bars[nextIdx];
        if (typeof duration !== 'undefined' && duration > 0 && typeof seek === 'function') {
          seek(target.timestamp);
        }
        const stage = document.querySelector(`#scores .page[data-page="${target.page}"]`);
        scrollTargetToCenter(stage, target.y);
        showToast((dir < 0 ? '⏮ ' : '⏭ ') + `第 ${nextIdx + 1} 小节`);
        return;
      }
    }

    scrollScoreHalfScreen(dir);
  }

  function isSidebarCollapsedNow() {
    if (window.tjPanels && typeof window.tjPanels.isSidebarCollapsed === 'function') {
      return window.tjPanels.isSidebarCollapsed();
    }
    return document.body.classList.contains('sidebar-collapsed') || document.body.classList.contains('desktop-sidebar-collapsed');
  }

  function setSidebarCollapsedNow(collapsed) {
    if (window.tjPanels && typeof window.tjPanels.setSidebarCollapsed === 'function') {
      window.tjPanels.setSidebarCollapsed(collapsed);
      return;
    }
    if (collapsed) document.getElementById('sidebarCollapseBtn')?.click();
    else document.getElementById('sidebarExpandBtn')?.click();
  }

  function exitBigScreenCleanup() {
    if (inZoomMode) exitZoomMode(false);
    if (!sidebarWasCollapsedBeforeBig && isSidebarCollapsedNow()) {
      setSidebarCollapsedNow(false);
    }
    isBigScreen = false;
    setTimeout(() => {
      applyScoreZoom(normalZoomBeforeBig, false);
      updateFsZoomBar();
    }, 260);
    updateFsZoomBar();
  }

  function doToggleBigScreen(fromEscapeEvent) {
    const currentlyFull = !!document.fullscreenElement;

    if (isBigScreen || currentlyFull) {
      if (currentlyFull && !fromEscapeEvent && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      exitBigScreenCleanup();
      showToast('🗗 已退出大屏模式');
      return;
    }

    if (fromEscapeEvent) return;

    normalZoomBeforeBig = getCurrentScoreZoom();
    sidebarWasCollapsedBeforeBig = isSidebarCollapsedNow();
    if (!sidebarWasCollapsedBeforeBig) {
      setSidebarCollapsedNow(true);
    }
    isBigScreen = true;
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    const targetFsZoom = loadFsZoom();
    applyScoreZoom(targetFsZoom, false);
    setTimeout(() => {
      if (isInBigScreen()) applyScoreZoom(targetFsZoom, false);
    }, 260);
    updateFsZoomBar();
    showToast(`⛶ 已进入大屏模式 · ${Math.round(targetFsZoom * 100)}%`);
  }

  document.addEventListener('fullscreenchange', () => {
    if (isBigScreen && !document.fullscreenElement) {
      exitBigScreenCleanup();
      showToast('🗗 已退出大屏模式');
    } else {
      updateFsZoomBar();
    }
  });

  function doTogglePartOrVocal() {
    if (isChorusMode()) {
      const quickBtns = Array.from(document.querySelectorAll('.chorus-quick-btns button[data-quick]'));
      if (!quickBtns.length) {
        showToast('当前合唱曲目暂无声部快捷按钮');
        return;
      }
      const activeIdx = quickBtns.findIndex(b => b.classList.contains('is-active'));
      const nextIdx = activeIdx >= 0 ? (activeIdx + 1) % quickBtns.length : 0;
      const target = quickBtns[nextIdx];
      target.click();
      showToast('🎵 ' + (target.textContent || '').trim());
      return;
    }

    const vocalBtn = document.getElementById('vocalToggleBtn');
    if (!vocalBtn) return;
    vocalBtn.click();
    const isOn = vocalBtn.classList.contains('is-active');
    showToast(isOn ? '🎤 导唱已开启' : '🎹 纯伴奏模式');
  }

  // ---------- Zoom Mode (Clicker 3-tap in Fullscreen) ----------
  function resetZoomModeTimeout() {
    clearTimeout(zoomModeTimer);
    zoomModeTimer = setTimeout(() => {
      if (inZoomMode) exitZoomMode(true, true);
    }, 5000);
  }

  function enterZoomMode() {
    inZoomMode = true;
    showToast('🔍 缩放模式：^ 放大 / v 缩小 / □ 退出', 0);
    resetZoomModeTimeout();
  }

  function exitZoomMode(showNotice = true, isTimeout = false) {
    clearTimeout(zoomModeTimer);
    inZoomMode = false;
    if (showNotice) {
      showToast(isTimeout ? '⏱ 缩放模式已自动退出' : '✅ 已退出缩放模式', 1200);
    }
  }

  // ---------- Song Select Mode ----------
  function getSidebarSongs() {
    const listRoot = document.querySelector('aside.sidebar .sb-list-scroll') || document.querySelector('aside.sidebar');
    if (!listRoot) return [];
    return Array.from(listRoot.querySelectorAll('.song')).filter(btn => {
      if (btn.hidden || btn.disabled) return false;
      if (btn.closest('[hidden]')) return false;
      const cs = getComputedStyle(btn);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      return true;
    });
  }

  function clearSongHover() {
    document.querySelectorAll('aside.sidebar .song.tj-clicker-song-hover').forEach(el => {
      el.classList.remove('tj-clicker-song-hover');
    });
  }

  function ensureLiveSongSelectButtons() {
    if (!songSelectButtons.length || songSelectButtons.some(b => !b.isConnected)) {
      songSelectButtons = getSidebarSongs();
    }
    return songSelectButtons;
  }

  function highlightSongIndex(idx) {
    clearSongHover();
    ensureLiveSongSelectButtons();
    if (!songSelectButtons.length) return;
    songSelectIdx = Math.max(0, Math.min(songSelectButtons.length - 1, idx));
    const btn = songSelectButtons[songSelectIdx];
    btn.classList.add('tj-clicker-song-hover');
    btn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function resetSongSelectTimeout() {
    clearTimeout(songSelectTimer);
    songSelectTimer = setTimeout(() => {
      if (inSongSelect) exitSongSelect(false, true);
    }, 8000);
  }

  function enterSongSelect() {
    songSelectButtons = getSidebarSongs();
    if (!songSelectButtons.length) {
      showToast('暂无可选曲目');
      return;
    }
    inSongSelect = true;
    sidebarWasCollapsedBeforeSelect = isSidebarCollapsedNow();
    if (sidebarWasCollapsedBeforeSelect) {
      setSidebarCollapsedNow(false);
    }
    const activeIdx = songSelectButtons.findIndex(b => b.classList.contains('is-active'));
    highlightSongIndex(activeIdx >= 0 ? activeIdx : 0);
    showToast('选曲模式：按上下键选歌，按 □ 确认', 0);
    resetSongSelectTimeout();
  }

  function exitSongSelect(confirmSelection, isTimeout = false) {
    clearTimeout(songSelectTimer);
    ensureLiveSongSelectButtons();
    const chosen = confirmSelection ? songSelectButtons[songSelectIdx] : null;
    inSongSelect = false;
    clearSongHover();
    if (sidebarWasCollapsedBeforeSelect && !isSidebarCollapsedNow()) {
      setSidebarCollapsedNow(true);
    }
    if (chosen) {
      chosen.click();
      const name = (chosen.textContent || '').trim().replace(/\s+/g, ' ');
      showToast('🎶 已打开：' + name, 1400);
    } else {
      showToast(isTimeout ? '⏱ 选曲超时，已返回当前曲目' : '↩ 已取消选曲', 1200);
    }
    songSelectButtons = [];
    songSelectIdx = -1;
  }

  function moveSongSelect(dir) {
    ensureLiveSongSelectButtons();
    if (!songSelectButtons.length) return;
    highlightSongIndex(songSelectIdx + dir);
    const name = (songSelectButtons[songSelectIdx]?.textContent || '').trim().replace(/\s+/g, ' ');
    showToast(`🎶 选歌：${name}`, 0);
    resetSongSelectTimeout();
  }

  // ---------- Keyboard Listener ----------
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (testingMode && panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      lastTestKeyToken = keyTokenFromEvent(e);
      updateTestReadout(e);
      return;
    }

    // Fullscreen keyboard shortcuts: + / = / - / _ / 0 (even if clicker toggle is off)
    if (isInBigScreen() && !isBlockedByUI() && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        e.stopPropagation();
        stepScoreZoom(ZOOM_STEP);
        resetFsBarFade();
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        e.stopPropagation();
        stepScoreZoom(-ZOOM_STEP);
        resetFsBarFade();
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        e.stopPropagation();
        resetScoreZoom();
        resetFsBarFade();
        return;
      }
    }

    if (!enabled || isBlockedByUI()) return;

    const isPlayPauseKey = matchesBinding('playPause', e);
    const isSongSelectKey = matchesBinding('songSelect', e);
    const isPrevKey = matchesBinding('prev', e);
    const isNextKey = matchesBinding('next', e);
    const isBigScreenKey = matchesBinding('bigScreen', e);
    const isTogglePartKey = matchesBinding('togglePart', e);

    if (!isPlayPauseKey && !isSongSelectKey && !isPrevKey && !isNextKey && !isBigScreenKey && !isTogglePartKey) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (e.repeat && (isPlayPauseKey || isSongSelectKey || isBigScreenKey || isTogglePartKey)) {
      return;
    }

    // 1. Fullscreen Zoom Mode active
    if (inZoomMode) {
      if (isPrevKey) {
        stepScoreZoom(ZOOM_STEP);
        resetZoomModeTimeout();
        return;
      }
      if (isNextKey) {
        stepScoreZoom(-ZOOM_STEP);
        resetZoomModeTimeout();
        return;
      }
      if (isPlayPauseKey || isSongSelectKey) {
        clearTimeout(tabTimer);
        tabTimer = null;
        hyperlinkTapCount = 0;
        exitZoomMode(true);
        return;
      }
      if (isBigScreenKey) {
        exitZoomMode(false);
        doToggleBigScreen(e.key === 'Escape');
        return;
      }
      return;
    }

    // 2. Song Select Mode active
    if (inSongSelect) {
      if (isPrevKey) { moveSongSelect(-1); return; }
      if (isNextKey) { moveSongSelect(1); return; }
      if (isSongSelectKey) {
        clearTimeout(tabTimer);
        tabTimer = null;
        hyperlinkTapCount = 0;
        exitSongSelect(false);
        enterZoomMode();
        return;
      }
      if (isPlayPauseKey) {
        if (tabTimer) {
          clearTimeout(tabTimer);
          tabTimer = null;
          hyperlinkTapCount = 0;
          exitSongSelect(false);
          enterZoomMode();
        } else {
          tabTimer = setTimeout(() => {
            tabTimer = null;
            hyperlinkTapCount = 0;
            if (inSongSelect) exitSongSelect(true);
          }, 350);
        }
        return;
      }
      return;
    }

    // 3. Normal Classroom Mode (unified 420ms buffer for 1-tap play/pause, 2-tap song select, 3-tap zoom)
    if (isPlayPauseKey || isSongSelectKey) {
      hyperlinkTapCount += isSongSelectKey ? 2 : 1;
      clearTimeout(tabTimer);
      if (hyperlinkTapCount >= 3) {
        tabTimer = null;
        hyperlinkTapCount = 0;
        enterZoomMode();
        return;
      }
      tabTimer = setTimeout(() => {
        const count = hyperlinkTapCount;
        tabTimer = null;
        hyperlinkTapCount = 0;
        if (count >= 2) enterSongSelect();
        else if (count === 1) doPlayPause();
      }, 420);
      return;
    }

    if (isPrevKey) { doNavigateMeasure(-1); return; }
    if (isNextKey) { doNavigateMeasure(1); return; }
    if (isBigScreenKey) { doToggleBigScreen(e.key === 'Escape'); return; }
    if (isTogglePartKey) { doTogglePartOrVocal(); return; }
  }, true);

  // ---------- Toolbar UI & Calibration Panel ----------
  let toolbarBtn = null;
  let panelEl = null;
  let readoutEl = null;
  let testBtn = null;
  let panelFsZoomValEl = null;

  function updateTestReadout(e) {
    if (!readoutEl) return;
    const token = keyTokenFromEvent(e);
    readoutEl.textContent = `收到键值: key="${e.key}" | code="${e.code}" → 绑定标识: ${token}`;
    panelEl?.querySelectorAll('[data-bind-action]').forEach(b => { b.disabled = false; });
  }

  function refreshPanelZoomUI() {
    if (panelFsZoomValEl) {
      panelFsZoomValEl.textContent = `${Math.round(fsZoomSaved * 100)}%`;
    }
  }

  function refreshPanelUI() {
    if (!toolbarBtn || !panelEl) return;
    toolbarBtn.classList.toggle('is-off', !enabled);
    toolbarBtn.setAttribute('aria-pressed', String(enabled));
    const chk = panelEl.querySelector('#tjClickerEnabledChk');
    if (chk) chk.checked = enabled;
    const sel = panelEl.querySelector('#tjClickerNavModeSel');
    if (sel) sel.value = navMode;
    refreshPanelZoomUI();
    panelEl.querySelectorAll('[data-bind-action]').forEach(btn => {
      const act = btn.dataset.bindAction;
      const keys = (bindings[act] || []).join(' / ');
      btn.title = `${ACTION_LABELS[act]}：当前 ${keys}`;
      btn.textContent = `设「${ACTION_LABELS[act]}」`;
      btn.disabled = !testingMode || !lastTestKeyToken;
    });
  }

  function buildToolbarUI() {
    const actions = document.querySelector('header.song-header .header-actions');
    if (!actions || document.getElementById('clickerToolbarBtn')) return;

    const wrap = document.createElement('div');
    wrap.className = 'tj-clicker-wrap';

    toolbarBtn = document.createElement('button');
    toolbarBtn.id = 'clickerToolbarBtn';
    toolbarBtn.type = 'button';
    toolbarBtn.className = 'btn-secondary tj-clicker-btn';
    toolbarBtn.textContent = '翻页笔';
    toolbarBtn.title = 'MOGCO 激光翻页笔课堂遥控设置';

    panelEl = document.createElement('div');
    panelEl.className = 'tj-clicker-panel';
    panelEl.hidden = true;
    panelEl.innerHTML = `
      <h3>
        <span>激光翻页笔设置</span>
        <button type="button" class="tj-clicker-mini-btn" data-clicker-close style="text-align:center;">✕</button>
      </h3>
      <div class="tj-clicker-row">
        <label for="tjClickerEnabledChk">启用翻页笔遥控</label>
        <input id="tjClickerEnabledChk" type="checkbox">
      </div>
      <div class="tj-clicker-row">
        <label for="tjClickerNavModeSel">上/下翻页键行为</label>
        <select id="tjClickerNavModeSel">
          <option value="measure">跳小节（无跟谱自动滚谱）</option>
          <option value="scroll">纯上下滚谱</option>
        </select>
      </div>
      <div class="tj-clicker-row">
        <label>全屏默认缩放</label>
        <div class="tj-clicker-zoom-ctrl">
          <button type="button" class="tj-clicker-mini-btn" data-fs-default="out">−</button>
          <span class="tj-clicker-zoom-val" data-fs-default-val>100%</span>
          <button type="button" class="tj-clicker-mini-btn" data-fs-default="in">＋</button>
          <button type="button" class="tj-clicker-mini-btn" data-fs-default="reset">100%</button>
        </div>
      </div>
      <div class="tj-clicker-test">
        <div class="tj-clicker-test-head">
          <strong>按键实测与一键校准</strong>
          <button type="button" class="tj-clicker-mini-btn" data-clicker-test-btn>开始实测</button>
        </div>
        <div class="tj-clicker-test-readout" data-clicker-readout>点击“开始实测”后按翻页笔任意键…</div>
        <div class="tj-clicker-bind-grid">
          <button type="button" class="tj-clicker-mini-btn" data-bind-action="playPause" disabled></button>
          <button type="button" class="tj-clicker-mini-btn" data-bind-action="songSelect" disabled></button>
          <button type="button" class="tj-clicker-mini-btn" data-bind-action="prev" disabled></button>
          <button type="button" class="tj-clicker-mini-btn" data-bind-action="next" disabled></button>
          <button type="button" class="tj-clicker-mini-btn" data-bind-action="bigScreen" disabled></button>
          <button type="button" class="tj-clicker-mini-btn" data-bind-action="togglePart" disabled></button>
        </div>
        <div class="tj-clicker-foot">
          <span style="font-size:11px;color:#64748b;">兼容 PageUp/Arrow/Tab/Enter/F5/B</span>
          <button type="button" class="tj-clicker-mini-btn" data-clicker-reset>恢复默认</button>
        </div>
      </div>
    `;

    readoutEl = panelEl.querySelector('[data-clicker-readout]');
    testBtn = panelEl.querySelector('[data-clicker-test-btn]');
    panelFsZoomValEl = panelEl.querySelector('[data-fs-default-val]');

    toolbarBtn.onclick = e => {
      e.stopPropagation();
      panelOpen = !panelOpen;
      panelEl.hidden = !panelOpen;
      if (!panelOpen) {
        testingMode = false;
        panelEl.querySelector('.tj-clicker-test')?.classList.remove('is-listening');
        if (testBtn) testBtn.textContent = '开始实测';
      }
      refreshPanelUI();
    };

    panelEl.querySelector('[data-clicker-close]').onclick = () => {
      panelOpen = false;
      testingMode = false;
      panelEl.hidden = true;
      panelEl.querySelector('.tj-clicker-test')?.classList.remove('is-listening');
      if (testBtn) testBtn.textContent = '开始实测';
    };

    panelEl.querySelector('#tjClickerEnabledChk').onchange = e => {
      enabled = !!e.target.checked;
      saveBool(LS_ENABLED, enabled);
      refreshPanelUI();
      showToast(enabled ? '✅ 翻页笔遥控已开启' : '⏸ 翻页笔遥控已关闭');
    };

    panelEl.querySelector('#tjClickerNavModeSel').onchange = e => {
      navMode = e.target.value === 'scroll' ? 'scroll' : 'measure';
      try { localStorage.setItem(LS_NAV_MODE, navMode); } catch {}
      showToast(navMode === 'scroll' ? '📜 上下键：纯滚谱模式' : '🎼 上下键：跳小节模式');
    };

    panelEl.querySelectorAll('[data-fs-default]').forEach(btn => {
      btn.onclick = () => {
        const op = btn.dataset.fsDefault;
        const next = op === 'reset' ? 1.0 : clampZoom(fsZoomSaved + (op === 'in' ? ZOOM_STEP : -ZOOM_STEP));
        saveFsZoom(next);
        if (isInBigScreen()) {
          applyScoreZoom(next, false);
        }
        showToast(`🔍 全屏默认缩放：${Math.round(next * 100)}%`);
      };
    });

    testBtn.onclick = () => {
      testingMode = !testingMode;
      panelEl.querySelector('.tj-clicker-test')?.classList.toggle('is-listening', testingMode);
      testBtn.textContent = testingMode ? '停止实测' : '开始实测';
      if (testingMode) {
        readoutEl.textContent = '请按翻页笔任意按键…';
      }
      refreshPanelUI();
    };

    panelEl.querySelectorAll('[data-bind-action]').forEach(btn => {
      btn.onclick = () => {
        if (!lastTestKeyToken) return;
        const act = btn.dataset.bindAction;
        if (!bindings[act].includes(lastTestKeyToken)) {
          bindings[act].unshift(lastTestKeyToken);
        }
        saveBindings();
        refreshPanelUI();
        showToast(`🔗 已绑定 ${lastTestKeyToken} → ${ACTION_LABELS[act]}`);
      };
    });

    panelEl.querySelector('[data-clicker-reset]').onclick = () => {
      bindings = cloneDefaults();
      saveBindings();
      lastTestKeyToken = '';
      if (readoutEl) readoutEl.textContent = '已恢复默认按键映射';
      refreshPanelUI();
      showToast('↺ 已恢复默认按键映射');
    };

    document.addEventListener('click', e => {
      if (panelOpen && !wrap.contains(e.target)) {
        panelOpen = false;
        testingMode = false;
        panelEl.hidden = true;
        panelEl.querySelector('.tj-clicker-test')?.classList.remove('is-listening');
        if (testBtn) testBtn.textContent = '开始实测';
      }
    });

    wrap.append(toolbarBtn, panelEl);
    const viewGroup = document.getElementById('tbGroupView') || actions;
    const settingsPopover = viewGroup.querySelector('.settings-popover');
    if (settingsPopover) {
      viewGroup.insertBefore(wrap, settingsPopover);
    } else {
      viewGroup.append(wrap);
    }
    refreshPanelUI();
  }

  injectStyles();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { buildToolbarUI(); ensureFsZoomBar(); });
  } else {
    buildToolbarUI();
    ensureFsZoomBar();
  }
})();
