(() => {
  'use strict';

  const LS_ENABLED = 'tj_clicker_enabled';
  const LS_NAV_MODE = 'tj_clicker_nav_mode';
  const LS_BINDINGS = 'tj_clicker_bindings';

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

  let tabTimer = null;
  let toastTimer = null;

  let isBigScreen = false;
  let sidebarWasCollapsedBeforeBig = false;

  let inSongSelect = false;
  let songSelectTimer = null;
  let songSelectIdx = -1;
  let songSelectButtons = [];
  let sidebarWasCollapsedBeforeSelect = false;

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
    // Allow matching plain key if shift+key isn't explicitly listed (except Shift+F5)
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
        .tj-clicker-wrap { display: none !important; }
      }
      .tj-clicker-btn.is-off { opacity: 0.6; }
      .tj-clicker-panel {
        position: absolute; top: calc(100% + 8px); right: 0; z-index: 1200;
        width: 330px; max-width: calc(100vw - 24px);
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
        if (!inSongSelect) el.hidden = true;
      }, durationMs);
    }
  }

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

    // 1. Chorus multi_part mode: navigate via .note buttons in #scores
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

    // 2. Single-voice mode with activeGrid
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

    // 3. Single-voice mode with activeTimeline barlines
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

    // 4. Fallback: no measure data -> smooth half-screen scroll
    scrollScoreHalfScreen(dir);
  }

  function doToggleBigScreen(fromEscapeEvent) {
    const collapseBtn = document.getElementById('sidebarCollapseBtn');
    const expandBtn = document.getElementById('sidebarExpandBtn');
    const currentlyFull = !!document.fullscreenElement;

    if (isBigScreen || currentlyFull) {
      if (currentlyFull && !fromEscapeEvent && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      if (!sidebarWasCollapsedBeforeBig && document.body.classList.contains('desktop-sidebar-collapsed')) {
        expandBtn?.click();
      }
      isBigScreen = false;
      showToast('🗗 已退出大屏模式');
      return;
    }

    // If Escape was pressed while NOT in big screen, don't enter big screen
    if (fromEscapeEvent) return;

    sidebarWasCollapsedBeforeBig = document.body.classList.contains('desktop-sidebar-collapsed');
    if (!sidebarWasCollapsedBeforeBig) {
      collapseBtn?.click();
    }
    isBigScreen = true;
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    showToast('⛶ 已进入大屏模式');
  }

  document.addEventListener('fullscreenchange', () => {
    if (isBigScreen && !document.fullscreenElement) {
      if (!sidebarWasCollapsedBeforeBig && document.body.classList.contains('desktop-sidebar-collapsed')) {
        document.getElementById('sidebarExpandBtn')?.click();
      }
      isBigScreen = false;
      showToast('🗗 已退出大屏模式');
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

  // ---------- Song Select Mode ----------
  function getSidebarSongs() {
    return Array.from(document.querySelectorAll('aside.sidebar .song')).filter(btn => {
      if (btn.hidden || btn.disabled) return false;
      if (btn.closest('[hidden]')) return false;
      return true;
    });
  }

  function clearSongHover() {
    document.querySelectorAll('aside.sidebar .song.tj-clicker-song-hover').forEach(el => {
      el.classList.remove('tj-clicker-song-hover');
    });
  }

  function highlightSongIndex(idx) {
    clearSongHover();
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
    sidebarWasCollapsedBeforeSelect = document.body.classList.contains('desktop-sidebar-collapsed');
    if (sidebarWasCollapsedBeforeSelect) {
      document.getElementById('sidebarExpandBtn')?.click();
    }
    const activeIdx = songSelectButtons.findIndex(b => b.classList.contains('is-active'));
    highlightSongIndex(activeIdx >= 0 ? activeIdx : 0);
    showToast('选曲模式：按上下键选歌，按 □ 确认', 0);
    resetSongSelectTimeout();
  }

  function exitSongSelect(confirmSelection, isTimeout = false) {
    clearTimeout(songSelectTimer);
    const chosen = confirmSelection ? songSelectButtons[songSelectIdx] : null;
    inSongSelect = false;
    clearSongHover();
    if (sidebarWasCollapsedBeforeSelect && !document.body.classList.contains('desktop-sidebar-collapsed')) {
      document.getElementById('sidebarCollapseBtn')?.click();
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
    if (!songSelectButtons.length) return;
    highlightSongIndex(songSelectIdx + dir);
    const name = (songSelectButtons[songSelectIdx]?.textContent || '').trim().replace(/\s+/g, ' ');
    showToast(`🎶 选歌：${name}`, 0);
    resetSongSelectTimeout();
  }

  // ---------- Keyboard Listener ----------
  document.addEventListener('keydown', e => {
    if (testingMode && panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      lastTestKeyToken = keyTokenFromEvent(e);
      updateTestReadout(e);
      return;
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

    // Ignore auto-repeat for discrete actions
    if (e.repeat && (isPlayPauseKey || isSongSelectKey || isBigScreenKey || isTogglePartKey)) {
      return;
    }

    // 1. Song Select Mode active
    if (inSongSelect) {
      if (isPrevKey) { moveSongSelect(-1); return; }
      if (isNextKey) { moveSongSelect(1); return; }
      if (isSongSelectKey) {
        clearTimeout(tabTimer);
        tabTimer = null;
        exitSongSelect(false);
        return;
      }
      if (isPlayPauseKey) {
        if (tabTimer) {
          clearTimeout(tabTimer);
          tabTimer = null;
          exitSongSelect(false);
        } else {
          tabTimer = setTimeout(() => {
            tabTimer = null;
            if (inSongSelect) exitSongSelect(true);
          }, 350);
        }
        return;
      }
      return;
    }

    // 2. Normal Classroom Mode
    if (isSongSelectKey) {
      clearTimeout(tabTimer);
      tabTimer = null;
      enterSongSelect();
      return;
    }

    if (isPlayPauseKey) {
      if (tabTimer) {
        clearTimeout(tabTimer);
        tabTimer = null;
        enterSongSelect();
      } else {
        tabTimer = setTimeout(() => {
          tabTimer = null;
          doPlayPause();
        }, 350);
      }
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

  function updateTestReadout(e) {
    if (!readoutEl) return;
    const token = keyTokenFromEvent(e);
    readoutEl.textContent = `收到键值: key="${e.key}" | code="${e.code}" → 绑定标识: ${token}`;
    panelEl?.querySelectorAll('[data-bind-action]').forEach(b => { b.disabled = false; });
  }

  function refreshPanelUI() {
    if (!toolbarBtn || !panelEl) return;
    toolbarBtn.classList.toggle('is-off', !enabled);
    toolbarBtn.setAttribute('aria-pressed', String(enabled));
    const chk = panelEl.querySelector('#tjClickerEnabledChk');
    if (chk) chk.checked = enabled;
    const sel = panelEl.querySelector('#tjClickerNavModeSel');
    if (sel) sel.value = navMode;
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
    const settingsPopover = actions.querySelector('.settings-popover');
    if (settingsPopover) {
      actions.insertBefore(wrap, settingsPopover);
    } else {
      actions.append(wrap);
    }
    refreshPanelUI();
  }

  injectStyles();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildToolbarUI);
  } else {
    buildToolbarUI();
  }
})();
