// 听见声乐课堂 · 内置教师端「制作跟谱」工作台（上下连续滚动 + 每页独立画线 + 批量标时间 + 一键同步到当前播放器）
(function () {
  'use strict';

  const LS_PREFIX = 'tj_grid_timeline_';

  const dialog = document.createElement('dialog');
  dialog.className = 'grid-studio-dialog';
  dialog.innerHTML = `
    <div class="gs-root">
      <div class="gs-main">
        <div class="gs-stage-col">
          <div class="gs-canvas-scroll" data-gs-scroll>
            <div class="gs-pages-stack" data-gs-pages></div>
          </div>
        </div>

        <div class="gs-resizer" data-gs-resizer title="按住左右拖动调节操作台宽度（260px ~ 600px）"></div>

        <div class="gs-panel" data-gs-panel>
          <div class="gs-panel-head">
            <div>
              <h2 data-gs-title>制作跟谱</h2>
              <p>上下连续滚动 · 每页独立画线 · 同步播放器</p>
            </div>
            <button type="button" class="gs-btn" data-gs-close>关闭</button>
          </div>

          <nav class="gs-tabs" data-gs-tabs>
            <button type="button" class="gs-tab active" data-gs-step="1">1. 切分小节</button>
            <button type="button" class="gs-tab" data-gs-step="2">2. 标记时间</button>
            <button type="button" class="gs-tab" data-gs-step="3">3. 预览保存</button>
          </nav>

          <div class="gs-panel-body">
            <div data-gs-pane="1" class="gs-pane">
              <div class="gs-card">
                <h3>画线模式 <small data-gs-linestats>0 横 / 0 边界 / 0 短竖</small></h3>
                <div class="gs-grid-2" data-gs-drawgroup>
                  <button type="button" class="gs-btn active-h" data-gs-draw="h-line">画横线（蓝）</button>
                  <button type="button" class="gs-btn" data-gs-draw="v-bound">画左右边界竖线</button>
                  <button type="button" class="gs-btn" data-gs-draw="v-short">画小节短竖线</button>
                  <button type="button" class="gs-btn" data-gs-draw="select">选中/查看格子</button>
                </div>
                <p class="gs-hint">• 滚轮可上下连续浏览全部谱页，每页各自独立画线（边界竖线互不干扰）。<br>• 点击线条选中：<kbd>W</kbd>/<kbd>S</kbd> 调横线，<kbd>A</kbd>/<kbd>D</kbd> 调竖线（配 <kbd>Shift</kbd> 大步），<kbd>Delete</kbd> 或<strong>右键</strong>删除。<br>• <kbd>Ctrl</kbd>+滚轮缩放谱面，<kbd>Shift</kbd>+滚轮/左键拖动平移谱面。</p>
              </div>

              <div class="gs-card">
                <h3>小节网格 <small data-gs-mstats>0 个小节</small></h3>
                <div class="gs-btn-row">
                  <button type="button" class="gs-btn danger" data-gs-delline disabled>删除选中线</button>
                  <button type="button" class="gs-btn danger" data-gs-cleargrid>清空全部线条</button>
                </div>
                <p class="gs-hint" data-gs-selinfo>画好至少 2 条横线后自动生成全部小节格子（跨页自动连续编号）。</p>
              </div>

              <div class="gs-card">
                <h3>导入已有方案 <small>支持 v1 / v2 JSON</small></h3>
                <label class="gs-btn" style="width:100%;cursor:pointer">导入已有 JSON 文件<input type="file" accept=".json,application/json" data-gs-import hidden></label>
              </div>
            </div>

            <div data-gs-pane="2" class="gs-pane" hidden>
              <div class="gs-card">
                <h3>标注模式 <small data-gs-tlstats>0 条记录</small></h3>
                <label class="gs-batch-toggle">
                  <input type="checkbox" data-gs-batch>
                  <span>开启「批量自动标注」（两步：点起点格 → 点终点格）</span>
                </label>
                <div class="gs-batch-banner" data-gs-batchbanner hidden></div>
                <p class="gs-hint" data-gs-markhint>当前为<strong>手动逐格标注</strong>：播放音频时点击对应小节即记录起点（支持跨页、反复/跳房子多次点击）。</p>
                <div class="gs-btn-row" style="margin-top:8px">
                  <button type="button" class="gs-btn teal" data-gs-lastend disabled>记录末尾结束时间</button>
                  <button type="button" class="gs-btn" data-gs-undo disabled>撤销</button>
                  <button type="button" class="gs-btn danger" data-gs-cleartl disabled>清空</button>
                </div>
              </div>

              <div class="gs-card" style="flex:1;min-height:0;display:flex;flex-direction:column">
                <h3>播放序列 <small>核对每小节起止与耗时</small></h3>
                <div class="gs-list" data-gs-tllist></div>
              </div>
            </div>

            <div data-gs-pane="3" class="gs-pane" hidden>
              <div class="gs-card">
                <h3>预览与光标模式</h3>
                <p class="gs-hint" style="margin-top:0">辅助网格已隐藏。切换模式实时预览，保存后将作为本曲目默认模式。</p>
                <div class="gs-seg" data-gs-cursormode role="group" aria-label="光标模式">
                  <button type="button" class="gs-seg-btn is-active" data-gs-cm="sweep">移动扫色</button>
                  <button type="button" class="gs-seg-btn" data-gs-cm="highlight">小节点亮</button>
                </div>
                <button type="button" class="gs-btn pink" data-gs-fromstart style="width:100%;margin-top:10px">从头预览播放</button>
                <p class="gs-hint" data-gs-now>当前播放小节：—</p>
              </div>

              <div class="gs-card">
                <h3>应用与导出</h3>
                <button type="button" class="gs-btn primary" data-gs-apply style="width:100%;padding:10px">同步应用到当前播放器</button>
                <p class="gs-hint" style="margin-top:6px">立即写入当前曲目与本地缓存，关闭后主站直接按新小节扫色；同时自动保存服务端。</p>
                <div class="gs-grid-2" style="margin-top:8px">
                  <button type="button" class="gs-btn" data-gs-export>导出 JSON</button>
                  <label class="gs-btn" style="cursor:pointer">导入 JSON<input type="file" accept=".json,application/json" data-gs-import3 hidden></label>
                </div>
              </div>
            </div>
          </div>

          <div class="gs-status" data-gs-status>就绪</div>
        </div>
      </div>

      <footer class="gs-audio-bar">
        <button type="button" class="gs-btn pink" data-gs-play disabled>▶ 播放 (Space)</button>
        <button type="button" class="gs-btn" data-gs-back disabled title="快捷键 F4">⏪ -2s (F4)</button>
        <button type="button" class="gs-btn" data-gs-fwd disabled title="快捷键 F5">⏩ +3s (F5)</button>
        <div class="gs-seek-wrap">
          <input type="range" min="0" max="1" step="0.01" value="0" data-gs-seek disabled>
          <span class="gs-clock" data-gs-clock>00:00.00 / 00:00.00</span>
        </div>
        <div class="gs-btn-row" style="gap:4px">
          <button type="button" class="gs-btn" data-gs-speed="0.75">0.75x</button>
          <button type="button" class="gs-btn speed-on" data-gs-speed="1">1.0x</button>
        </div>
        <div class="gs-btn-row" style="gap:3px" title="Ctrl+滚轮缩放谱面（50%~300%），Shift+滚轮或Shift+左键拖拽平移">
          <button type="button" class="gs-btn" data-gs-zoom-out>−</button>
          <button type="button" class="gs-btn" data-gs-zoom-reset style="min-width:52px">100%</button>
          <button type="button" class="gs-btn" data-gs-zoom-in>＋</button>
        </div>
        <select data-gs-track title="监听音轨">
          <option value="reference" selected>听原唱合轨</option>
          <option value="vocals">听导唱</option>
          <option value="accompaniment">听纯伴奏</option>
        </select>
        <div class="gs-offset-ctrl" data-gs-offset-wrap title="人声对齐微调（-500ms ~ +500ms，正值人声提前，负值人声延后；按住 Shift 步进 50ms）">
          <span class="gs-offset-lbl">人声微调</span>
          <button type="button" class="gs-btn gs-offset-btn" data-gs-offset-dec title="人声延后 10ms">−</button>
          <output class="gs-offset-val" data-gs-offset-val>0ms</output>
          <button type="button" class="gs-btn gs-offset-btn" data-gs-offset-inc title="人声提前 10ms">＋</button>
          <button type="button" class="gs-btn gs-offset-reset" data-gs-offset-reset title="一键归零" disabled>归零</button>
        </div>
      </footer>
    </div>
    <audio preload="auto" data-gs-audio hidden></audio>
    <audio preload="auto" data-gs-audio-voc hidden></audio>
  `;
  document.body.append(dialog);

  const q = sel => dialog.querySelector(sel);
  const audio = q('[data-gs-audio]');
  const audioVoc = q('[data-gs-audio-voc]');
  audio.crossOrigin = 'anonymous';
  audioVoc.crossOrigin = 'anonymous';
  const scrollEl = q('[data-gs-scroll]');
  const pagesStackEl = q('[data-gs-pages]');

  let gsAudioCtx = null;
  let gsGains = null;
  function ensureGsAudioCtx() {
    if (gsAudioCtx) {
      if (gsAudioCtx.state === 'suspended') gsAudioCtx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { gsAudioCtx = new AC({ latencyHint: 'playback' }); }
      catch { gsAudioCtx = new AC(); }
      const comp = gsAudioCtx.createDynamicsCompressor();
      comp.threshold.value = -6;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;
      const master = gsAudioCtx.createGain();
      master.gain.value = 0.92;
      comp.connect(master);
      master.connect(gsAudioCtx.destination);
      gsGains = [audio, audioVoc].map(a => {
        const g = gsAudioCtx.createGain();
        gsAudioCtx.createMediaElementSource(a).connect(g).connect(comp);
        return g;
      });
      if (gsAudioCtx.state === 'suspended') gsAudioCtx.resume().catch(() => {});
    } catch {
      gsAudioCtx = null;
      gsGains = null;
    }
  }

  const st = {
    open: false,
    song: null,
    base: '',
    pages: [], // [{ pageIndex, name, url, naturalWidth, naturalHeight, hLines, boundLines, vLines, dom: { card, canvas, img, measuresEl, linesEl, sweepEl, gh, gvb, gvs, metaEl } }]
    step: 1,
    drawMode: 'h-line',
    cursorMode: 'sweep', // 'sweep' | 'highlight'
    measureIdStart: 1,
    selectedLine: null, // { pageIndex, kind, id }
    measures: [],
    timeline: [],
    undoStack: [],
    batchMode: false,
    batchPending: null,
    batchNotice: null, // { kind: 'ok' | 'warn', text: string }
    nextLineId: 1,
    playing: false,
    vocalOffsetMs: 0,
    scrubbing: false,
    scrubResume: false,
    scrubTime: null,
    seekEpoch: 0,
    lastScrolledKey: '',
    activeTlIdx: -1,
    previewNorm: null,
    lastPreviewKey: '',
    activePreviewSweepEl: null,
    measureDomById: new Map(),
    rafId: 0,
    lastClockText: '',
    lastClockAt: 0,
    ownedBlobs: [],
    audioLoadSeq: 0,
    loadedAccOrigin: '',
    loadedVocOrigin: '',
    zoom: 1,
    baseWidth: 880,
    panelWidth: 350,
  };
  const gsClockEl = q('[data-gs-clock]');
  const gsNowEl = q('[data-gs-now]');

  function getPage(idx) {
    return st.pages[idx] || null;
  }

  function applyZoom(newZoom, pivotClientX, pivotClientY) {
    const oldZoom = st.zoom;
    st.zoom = Math.max(0.5, Math.min(3.0, Math.round(newZoom * 20) / 20));
    const avail = Math.max(240, scrollEl.clientWidth - 48);
    if (!st.baseWidth || oldZoom === 1 || st.zoom === 1) st.baseWidth = Math.min(920, avail);
    const targetW = Math.round(st.baseWidth * st.zoom);

    let relX = 0.5, relY = 0.5, rectBefore = null;
    if (Number.isFinite(pivotClientX) && Number.isFinite(pivotClientY)) {
      rectBefore = pagesStackEl.getBoundingClientRect();
      if (rectBefore.width > 0 && rectBefore.height > 0) {
        relX = (pivotClientX - rectBefore.left) / rectBefore.width;
        relY = (pivotClientY - rectBefore.top) / rectBefore.height;
      }
    }

    pagesStackEl.style.width = targetW + 'px';
    pagesStackEl.style.margin = targetW > avail ? '0' : '0 auto';
    st.pages.forEach(p => {
      if (p.dom?.canvas) p.dom.canvas.style.width = targetW + 'px';
    });

    const zBtn = q('[data-gs-zoom-reset]');
    if (zBtn) zBtn.textContent = Math.round(st.zoom * 100) + '%';

    if (rectBefore) {
      const rectAfter = pagesStackEl.getBoundingClientRect();
      scrollEl.scrollLeft += (rectAfter.left + relX * rectAfter.width) - pivotClientX;
      scrollEl.scrollTop += (rectAfter.top + relY * rectAfter.height) - pivotClientY;
    }
  }

  // Keep 100% zoom fitted inside left stage when panel splitter is dragged or window resizes
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (!st.open) return;
      const avail = Math.max(240, scrollEl.clientWidth - 48);
      if (st.zoom === 1) {
        st.baseWidth = Math.min(920, avail);
      }
      applyZoom(st.zoom);
    }).observe(scrollEl);
  }

  // Ctrl+Wheel zooms ONLY score pages (50%~300%); Shift+Wheel scrolls horizontally
  scrollEl.addEventListener('wheel', e => {
    if (!st.open) return;
    if (e.ctrlKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      applyZoom(st.zoom + delta, e.clientX, e.clientY);
      return;
    }
    if (e.shiftKey) {
      e.preventDefault();
      const step = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      scrollEl.scrollLeft += step;
    }
  }, { passive: false });

  dialog.addEventListener('wheel', e => {
    if (!st.open || !e.ctrlKey) return;
    if (e.target.closest('[data-gs-scroll]')) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    applyZoom(st.zoom + delta);
  }, { passive: false });

  // Shift + Left-Click Drag to freely pan the score canvas
  let panState = null;
  let suppressNextClick = false;
  scrollEl.addEventListener('pointerdown', e => {
    if (!st.open || e.button !== 0 || !e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    panState = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startL: scrollEl.scrollLeft,
      startT: scrollEl.scrollTop,
      moved: false,
    };
    scrollEl.classList.add('is-panning');
    scrollEl.setPointerCapture(e.pointerId);
  }, { capture: true });
  scrollEl.addEventListener('pointermove', e => {
    if (!panState || e.pointerId !== panState.id) return;
    const dx = e.clientX - panState.startX, dy = e.clientY - panState.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) panState.moved = true;
    scrollEl.scrollLeft = panState.startL - dx;
    scrollEl.scrollTop = panState.startT - dy;
  });
  function endPan(e) {
    if (!panState || (e && e.pointerId !== panState.id)) return;
    if (panState.moved) suppressNextClick = true;
    panState = null;
    scrollEl.classList.remove('is-panning');
    setTimeout(() => { suppressNextClick = false; }, 60);
  }
  scrollEl.addEventListener('pointerup', endPan);
  scrollEl.addEventListener('pointercancel', endPan);
  scrollEl.addEventListener('click', e => {
    if (suppressNextClick) { e.preventDefault(); e.stopPropagation(); suppressNextClick = false; }
  }, { capture: true });

  document.addEventListener('keydown', e => {
    if (st.open && e.key === 'Shift') scrollEl.classList.add('shift-pan-ready');
  });
  document.addEventListener('keyup', e => {
    if (e.key === 'Shift') scrollEl.classList.remove('shift-pan-ready');
  });

  q('[data-gs-zoom-in]').onclick = () => applyZoom(st.zoom + 0.15);
  q('[data-gs-zoom-out]').onclick = () => applyZoom(st.zoom - 0.15);
  q('[data-gs-zoom-reset]').onclick = () => { st.baseWidth = Math.min(920, Math.max(360, scrollEl.clientWidth - 48)); applyZoom(1); };

  // Draggable vertical splitter between left score canvas and right panel (260px ~ 600px)
  const resizer = q('[data-gs-resizer]');
  const panelEl = q('[data-gs-panel]');
  let resizing = false;
  resizer.addEventListener('pointerdown', e => {
    e.preventDefault();
    resizing = true;
    resizer.classList.add('is-dragging');
    resizer.setPointerCapture(e.pointerId);
  });
  resizer.addEventListener('pointermove', e => {
    if (!resizing) return;
    const dlgRect = dialog.getBoundingClientRect();
    const maxW = Math.min(600, Math.max(260, Math.floor(dlgRect.width - 260)));
    const newW = Math.max(260, Math.min(maxW, Math.round(dlgRect.right - e.clientX)));
    st.panelWidth = newW;
    panelEl.style.width = newW + 'px';
  });
  resizer.addEventListener('pointerup', () => {
    if (!resizing) return;
    resizing = false;
    resizer.classList.remove('is-dragging');
  });

  const r4 = v => Math.round(v * 10000) / 10000;
  const r3 = v => Math.round(v * 1000) / 1000;
  const clamp = v => Math.max(0.002, Math.min(0.998, v));
  const setStatus = t => { q('[data-gs-status]').textContent = t; };
  function fmt(t) {
    if (!Number.isFinite(t) || t < 0) return '00:00.00';
    const m = Math.floor(t / 60), s = Math.floor(t % 60), c = Math.floor((t - Math.floor(t)) * 100);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
  }

  function sortedH(p) { return p ? p.hLines.slice().sort((a, b) => a.y - b.y) : []; }
  function sortedVB(p) { return p ? p.boundLines.slice().sort((a, b) => a.x - b.x) : []; }
  function bandAtY(p, y) {
    const hs = sortedH(p);
    for (let r = 0; r < hs.length - 1; r++) {
      if (y >= hs[r].y && y <= hs[r + 1].y) return { row: r, top: hs[r], bottom: hs[r + 1] };
    }
    return null;
  }

  function hideAllGhosts() {
    st.pages.forEach(p => {
      if (p.dom) p.dom.gh.style.display = p.dom.gvb.style.display = p.dom.gvs.style.display = 'none';
    });
  }

  function createPageCard(p) {
    const card = document.createElement('div');
    card.className = 'gs-page-card';
    card.dataset.pageIndex = String(p.pageIndex);

    const head = document.createElement('div');
    head.className = 'gs-page-head';
    const title = document.createElement('span');
    title.className = 'gs-page-title';
    title.textContent = `第 ${p.pageIndex + 1} 页 · ${p.name}`;
    const metaEl = document.createElement('span');
    metaEl.className = 'gs-page-meta';
    metaEl.textContent = '0 小节';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'gs-btn danger gs-page-clear';
    clearBtn.textContent = '清空本页线条';
    clearBtn.onclick = e => {
      e.stopPropagation();
      if (!window.confirm(`确认清空第 ${p.pageIndex + 1} 页的全部线条？（不影响其他页）`)) return;
      p.hLines = []; p.boundLines = []; p.vLines = [];
      if (st.selectedLine?.pageIndex === p.pageIndex) st.selectedLine = null;
      recomputeMeasures();
      setStatus(`已清空第 ${p.pageIndex + 1} 页线条`);
    };
    head.append(title, metaEl, clearBtn);

    const canvas = document.createElement('div');
    canvas.className = 'gs-score-canvas';
    canvas.style.width = Math.round(st.baseWidth * st.zoom) + 'px';

    const img = document.createElement('img');
    img.src = p.url;
    img.alt = p.name;
    img.addEventListener('load', () => {
      if (img.naturalWidth) p.naturalWidth = img.naturalWidth;
      if (img.naturalHeight) p.naturalHeight = img.naturalHeight;
    });

    const measuresEl = document.createElement('div');
    measuresEl.className = 'gs-layer gs-measures-layer';

    const sweepLayer = document.createElement('div');
    sweepLayer.className = 'gs-layer gs-sweep-layer';
    const sweepEl = document.createElement('div');
    sweepEl.className = 'gs-sweep-block';
    sweepEl.hidden = true;
    sweepLayer.append(sweepEl);

    const linesEl = document.createElement('div');
    linesEl.className = 'gs-layer gs-lines-layer';

    const ghostLayer = document.createElement('div');
    ghostLayer.className = 'gs-layer gs-ghost-layer';
    const gh = document.createElement('div'); gh.className = 'gs-ghost h';
    const gvb = document.createElement('div'); gvb.className = 'gs-ghost vb';
    const gvs = document.createElement('div'); gvs.className = 'gs-ghost vs';
    ghostLayer.append(gh, gvb, gvs);

    canvas.append(img, measuresEl, sweepLayer, linesEl, ghostLayer);
    card.append(head, canvas);

    canvas.addEventListener('pointermove', e => {
      if (st.step !== 1 || st.drawMode === 'select') { hideAllGhosts(); return; }
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = clamp((e.clientX - rect.left) / rect.width);
      const y = clamp((e.clientY - rect.top) / rect.height);
      hideAllGhosts();
      if (st.drawMode === 'h-line') {
        gh.style.top = (y * 100) + '%'; gh.style.display = 'block';
      } else if (st.drawMode === 'v-bound') {
        gvb.style.left = (x * 100) + '%'; gvb.style.display = 'block';
      } else if (st.drawMode === 'v-short') {
        const b = bandAtY(p, y);
        if (b) {
          gvs.style.left = (x * 100) + '%';
          gvs.style.top = (b.top.y * 100) + '%';
          gvs.style.height = ((b.bottom.y - b.top.y) * 100) + '%';
          gvs.style.display = 'block';
        }
      }
    });
    canvas.addEventListener('pointerleave', () => {
      gh.style.display = gvb.style.display = gvs.style.display = 'none';
    });
    canvas.addEventListener('click', e => {
      if (st.step !== 1) return;
      if (st.drawMode === 'select') { st.selectedLine = null; renderAll(); return; }
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = r4(clamp((e.clientX - rect.left) / rect.width));
      const y = r4(clamp((e.clientY - rect.top) / rect.height));
      if (st.drawMode === 'h-line') {
        const id = 'h-' + (st.nextLineId++);
        p.hLines.push({ id, y });
        st.selectedLine = { pageIndex: p.pageIndex, kind: 'h', id };
        recomputeMeasures();
        setStatus(`第 ${p.pageIndex + 1} 页已画横线（全曲共 ${st.measures.length} 小节）`);
      } else if (st.drawMode === 'v-bound') {
        const id = 'vb-' + (st.nextLineId++);
        p.boundLines.push({ id, x });
        st.selectedLine = { pageIndex: p.pageIndex, kind: 'vb', id };
        recomputeMeasures();
        setStatus(`第 ${p.pageIndex + 1} 页已画边界竖线（全曲共 ${st.measures.length} 小节）`);
      } else if (st.drawMode === 'v-short') {
        const b = bandAtY(p, y);
        if (!b) { setStatus(`请先在第 ${p.pageIndex + 1} 页画该行的上下两条横线，再画行内小节短竖线`); return; }
        const id = 'vs-' + (st.nextLineId++);
        p.vLines.push({ id, topId: b.top.id, bottomId: b.bottom.id, x });
        st.selectedLine = { pageIndex: p.pageIndex, kind: 'vs', id };
        recomputeMeasures();
        setStatus(`第 ${p.pageIndex + 1} 页第 ${b.row + 1} 行已添加短竖线（全曲共 ${st.measures.length} 小节）`);
      }
    });

    p.dom = { card, head, canvas, img, measuresEl, linesEl, sweepEl, gh, gvb, gvs, metaEl };
    return card;
  }

  function mountPageCards() {
    pagesStackEl.replaceChildren();
    st.pages.forEach(p => {
      pagesStackEl.append(createPageCard(p));
    });
  }

  function recomputeMeasures() {
    const list = [];
    let id = st.measureIdStart || 1;
    for (let pIdx = 0; pIdx < st.pages.length; pIdx++) {
      const p = st.pages[pIdx];
      const hs = sortedH(p), vbs = sortedVB(p);
      if (hs.length < 2) continue;
      let leftX = 0.02, rightX = 0.98;
      const inner = [];
      if (vbs.length >= 2) {
        leftX = vbs[0].x; rightX = vbs[vbs.length - 1].x;
        for (let i = 1; i < vbs.length - 1; i++) inner.push(vbs[i].x);
      } else if (vbs.length === 1) {
        if (vbs[0].x < 0.5) leftX = vbs[0].x; else rightX = vbs[0].x;
      }
      for (let r = 0; r < hs.length - 1; r++) {
        const top = hs[r], bot = hs[r + 1];
        if (bot.y - top.y < 0.005) continue;
        const shorts = p.vLines.filter(v => v.topId === top.id && v.bottomId === bot.id).map(v => v.x);
        const rawXs = [leftX, ...inner, ...shorts, rightX].filter(x => x >= leftX - 1e-6 && x <= rightX + 1e-6).sort((a, b) => a - b);
        const xs = [];
        for (const x of rawXs) if (!xs.length || x - xs[xs.length - 1] >= 0.008) xs.push(x);
        for (let c = 0; c < xs.length - 1; c++) {
          list.push({ id: id++, pageIndex: pIdx, row: r, col: c, x1: r4(xs[c]), y1: r4(top.y), x2: r4(xs[c + 1]), y2: r4(bot.y) });
        }
      }
    }
    st.measures = list;
    renderAll();
  }

  function renderAll() {
    st.previewNorm = null;
    st.lastPreviewKey = '';
    st.measureDomById.clear();
    const seqMap = new Map();
    st.timeline.forEach(item => {
      if (!seqMap.has(item.measureId)) seqMap.set(item.measureId, []);
      seqMap.get(item.measureId).push(item.seq);
    });

    let totalH = 0, totalVB = 0, totalVS = 0;
    st.pages.forEach(p => {
      if (!p.dom) return;
      totalH += p.hLines.length;
      totalVB += p.boundLines.length;
      totalVS += p.vLines.length;

      const { linesEl, measuresEl, metaEl } = p.dom;
      linesEl.replaceChildren();
      const hs = sortedH(p), hMap = new Map(hs.map(h => [h.id, h]));
      for (const h of hs) {
        const el = document.createElement('div');
        const isSel = st.selectedLine?.pageIndex === p.pageIndex && st.selectedLine.kind === 'h' && st.selectedLine.id === h.id;
        el.className = 'gs-line h-line' + (isSel ? ' is-selected' : '');
        el.style.top = (h.y * 100) + '%';
        bindLine(el, p.pageIndex, 'h', h.id);
        linesEl.append(el);
      }
      for (const vb of sortedVB(p)) {
        const el = document.createElement('div');
        const isSel = st.selectedLine?.pageIndex === p.pageIndex && st.selectedLine.kind === 'vb' && st.selectedLine.id === vb.id;
        el.className = 'gs-line v-bound' + (isSel ? ' is-selected' : '');
        el.style.left = (vb.x * 100) + '%';
        bindLine(el, p.pageIndex, 'vb', vb.id);
        linesEl.append(el);
      }
      for (const vs of p.vLines) {
        const t = hMap.get(vs.topId), b = hMap.get(vs.bottomId);
        if (!t || !b) continue;
        const y1 = Math.min(t.y, b.y), y2 = Math.max(t.y, b.y);
        const el = document.createElement('div');
        const isSel = st.selectedLine?.pageIndex === p.pageIndex && st.selectedLine.kind === 'vs' && st.selectedLine.id === vs.id;
        el.className = 'gs-line v-short' + (isSel ? ' is-selected' : '');
        el.style.left = (vs.x * 100) + '%';
        el.style.top = (y1 * 100) + '%';
        el.style.height = ((y2 - y1) * 100) + '%';
        bindLine(el, p.pageIndex, 'vs', vs.id);
        linesEl.append(el);
      }

      measuresEl.replaceChildren();
      const pMs = st.measures.filter(m => m.pageIndex === p.pageIndex);
      for (const m of pMs) {
        const box = document.createElement('div');
        const seqs = seqMap.get(m.id) || [];
        const isBatch = st.batchPending && st.batchPending.measureId === m.id;
        box.className = 'gs-measure'
          + (st.drawMode === 'select' ? ' allow-hover' : '')
          + (seqs.length ? ' is-timed' : '')
          + (isBatch ? ' is-batch-start' : '');
        box.style.left = (m.x1 * 100) + '%';
        box.style.top = (m.y1 * 100) + '%';
        box.style.width = ((m.x2 - m.x1) * 100) + '%';
        box.style.height = ((m.y2 - m.y1) * 100) + '%';
        const idEl = document.createElement('span');
        idEl.className = 'gs-mid';
        idEl.textContent = String(m.id);
        box.append(idEl);
        if (seqs.length) {
          const sw = document.createElement('div');
          sw.className = 'gs-mseqs';
          seqs.forEach(s => { const c = document.createElement('span'); c.className = 'gs-chip'; c.textContent = '#' + s; sw.append(c); });
          box.append(sw);
        }
        box.onclick = e => { if (st.step !== 2) return; e.stopPropagation(); onMeasureClick(m); };
        st.measureDomById.set(m.id, box);
        measuresEl.append(box);
      }
      metaEl.textContent = pMs.length
        ? `${pMs.length} 小节（${pMs[0].id}~${pMs[pMs.length - 1].id}）`
        : `${p.hLines.length} 横 / ${p.boundLines.length} 边界 / ${p.vLines.length} 短竖`;
    });

    q('[data-gs-linestats]').textContent = `总计 ${totalH} 横 / ${totalVB} 边界 / ${totalVS} 短竖`;
    q('[data-gs-mstats]').textContent = `${st.measures.length} 个小节`;
    q('[data-gs-delline]').disabled = !st.selectedLine;
    q('[data-gs-selinfo]').textContent = st.selectedLine
      ? (st.selectedLine.kind === 'h'
        ? `已选中第 ${st.selectedLine.pageIndex + 1} 页横线：W/S 上下微调，Delete 删除`
        : `已选中第 ${st.selectedLine.pageIndex + 1} 页竖线：A/D 左右微调，Delete 删除`)
      : (st.measures.length ? `已自动生成 ${st.measures.length} 个连续小节格子。` : '每页画好至少 2 条横线后自动生成全部小节格子。');
    renderTimelineList();
  }

  function bindLine(el, pageIndex, kind, id) {
    el.onclick = e => { if (st.step !== 1) return; e.stopPropagation(); st.selectedLine = { pageIndex, kind, id }; renderAll(); };
    el.oncontextmenu = e => { if (st.step !== 1) return; e.preventDefault(); e.stopPropagation(); deleteLine(pageIndex, kind, id); };
  }

  function deleteLine(pageIndex, kind, id) {
    const p = getPage(pageIndex);
    if (!p) return;
    if (kind === 'h') { p.hLines = p.hLines.filter(x => x.id !== id); p.vLines = p.vLines.filter(v => v.topId !== id && v.bottomId !== id); }
    else if (kind === 'vb') p.boundLines = p.boundLines.filter(x => x.id !== id);
    else if (kind === 'vs') p.vLines = p.vLines.filter(x => x.id !== id);
    if (st.selectedLine?.pageIndex === pageIndex && st.selectedLine?.kind === kind && st.selectedLine?.id === id) st.selectedLine = null;
    recomputeMeasures();
    setStatus(`已删除第 ${pageIndex + 1} 页线条`);
  }

  function nudgeLine(delta) {
    const sel = st.selectedLine;
    if (!sel) return;
    const p = getPage(sel.pageIndex);
    if (!p) return;
    if (sel.kind === 'h') { const h = p.hLines.find(x => x.id === sel.id); if (h) { h.y = r4(clamp(h.y + delta)); recomputeMeasures(); } }
    else if (sel.kind === 'vb') { const v = p.boundLines.find(x => x.id === sel.id); if (v) { v.x = r4(clamp(v.x + delta)); recomputeMeasures(); } }
    else if (sel.kind === 'vs') { const v = p.vLines.find(x => x.id === sel.id); if (v) { v.x = r4(clamp(v.x + delta)); recomputeMeasures(); } }
  }

  function updateBatchBanner() {
    const banner = q('[data-gs-batchbanner]');
    if (!banner) return;
    if (!st.batchMode) {
      banner.hidden = true;
      banner.className = 'gs-batch-banner';
      banner.textContent = '';
      return;
    }
    banner.hidden = false;
    if (st.batchPending) {
      banner.className = 'gs-batch-banner is-step2';
      banner.textContent = `【批量第 2 步】已锁定起点：第 ${st.batchPending.measureId} 小节 (${fmt(st.batchPending.startTime)})，请播放或拖动进度条到终点小节刚响起时再点击终点（按 Esc 取消）`;
      return;
    }
    if (st.batchNotice) {
      banner.className = 'gs-batch-banner ' + (st.batchNotice.kind === 'warn' ? 'is-warn' : 'is-ok');
      banner.textContent = st.batchNotice.text + ' · 继续点击下一个起点小节可开始新一轮批量标注';
      return;
    }
    banner.className = 'gs-batch-banner is-step1';
    banner.textContent = '【批量第 1 步】请在起点小节刚响起时点击它';
  }

  function pushUndo() { st.undoStack.push(JSON.parse(JSON.stringify(st.timeline))); if (st.undoStack.length > 60) st.undoStack.shift(); }
  function syncEnds() {
    st.timeline.forEach((it, i) => {
      it.seq = i + 1;
      if (i < st.timeline.length - 1) it.endTime = st.timeline[i + 1].startTime;
    });
  }

  function refreshTimingUI() {
    st.previewNorm = null;
    st.lastPreviewKey = '';
    if (st.measureDomById.size !== st.measures.length) {
      renderAll();
      return;
    }
    const seqMap = new Map();
    st.timeline.forEach(item => {
      if (!seqMap.has(item.measureId)) seqMap.set(item.measureId, []);
      seqMap.get(item.measureId).push(item.seq);
    });
    for (const m of st.measures) {
      const box = st.measureDomById.get(m.id);
      if (!box) continue;
      const seqs = seqMap.get(m.id) || [];
      const isBatch = !!(st.batchPending && st.batchPending.measureId === m.id);
      box.classList.toggle('is-timed', seqs.length > 0);
      box.classList.toggle('is-batch-start', isBatch);
      let sw = box.querySelector('.gs-mseqs');
      if (seqs.length) {
        const key = seqs.join(',');
        if (!sw) {
          sw = document.createElement('div');
          sw.className = 'gs-mseqs';
          box.append(sw);
        }
        if (sw.dataset.seqKey !== key) {
          sw.dataset.seqKey = key;
          sw.replaceChildren();
          seqs.forEach(s => { const c = document.createElement('span'); c.className = 'gs-chip'; c.textContent = '#' + s; sw.append(c); });
        }
      } else if (sw) {
        sw.remove();
      }
    }
    renderTimelineList();
  }

  function onMeasureClick(m) {
    const t = r3(audio.currentTime || 0);
    if (!st.batchMode) {
      pushUndo();
      st.timeline.push({ seq: st.timeline.length + 1, measureId: m.id, startTime: t, endTime: null });
      syncEnds();
      refreshTimingUI();
      setStatus(`已标注 #${st.timeline.length} → 第 ${m.id} 小节（${fmt(t)}）`);
      return;
    }

    // Two-step Batch Mode: NEVER reuse previous manual record as implicit start
    if (!st.batchPending) {
      st.batchNotice = null;
      st.batchPending = { measureId: m.id, startTime: t };
      refreshTimingUI();
      setStatus(`【批量第 2 步】已锁定起点：第 ${m.id} 小节 (${fmt(t)})，请到终点小节刚响起时点击终点`);
      return;
    }

    const S = st.batchPending.measureId;
    const T_start = st.batchPending.startTime;
    const E = m.id;
    const T_end = t;

    if (E <= S || T_end <= T_start) {
      window.alert('请先让音频播放或快进到终点小节再点击');
      return;
    }

    const step = (T_end - T_start) / (E - S);
    const span = st.measures.filter(x => x.id >= S && x.id <= E).sort((a, b) => a.id - b.id);
    if (!span.length) return;

    pushUndo();
    st.batchPending = null;

    if (st.timeline.length > 0) {
      st.timeline[st.timeline.length - 1].endTime = r3(T_start);
    }

    span.forEach(item => {
      const sTime = r3(T_start + (item.id - S) * step);
      const eTime = r3(T_start + (item.id - S + 1) * step);
      st.timeline.push({
        seq: st.timeline.length + 1,
        measureId: item.id,
        startTime: sTime,
        endTime: eTime,
      });
    });
    syncEnds();
    st.timeline[st.timeline.length - 1].endTime = r3(T_end + step);

    const N = span.length;
    if (step < 1.0) {
      const warnMsg = `⚠️ 已生成第 ${S}~${E} 小节（共 ${N} 格），平均每小节 ${step.toFixed(2)} 秒 —— 单小节过短，可能点早了，建议点撤销`;
      st.batchNotice = { kind: 'warn', text: warnMsg };
      setStatus(warnMsg);
    } else {
      const okMsg = `已生成第 ${S}~${E} 小节（共 ${N} 格），平均每小节 ${step.toFixed(2)} 秒`;
      st.batchNotice = { kind: 'ok', text: okMsg };
      setStatus(okMsg);
    }
    refreshTimingUI();
  }

  function scrollToMeasure(m, behavior) {
    if (!m) return;
    const p = getPage(m.pageIndex);
    if (!p?.dom?.canvas) return;
    const c = p.dom.canvas;
    const scrollRect = scrollEl.getBoundingClientRect();
    const cRect = c.getBoundingClientRect();
    const topInScroll = scrollEl.scrollTop + (cRect.top - scrollRect.top) + m.y1 * cRect.height;
    scrollEl.scrollTo({ top: Math.max(0, topInScroll - scrollEl.clientHeight * 0.28), behavior: behavior || 'smooth' });
  }

  function renderTimelineList() {
    updateBatchBanner();
    const list = q('[data-gs-tllist]');
    q('[data-gs-tlstats]').textContent = `${st.timeline.length} 条记录`;
    q('[data-gs-lastend]').disabled = !st.timeline.length;
    q('[data-gs-undo]').disabled = !st.undoStack.length;
    q('[data-gs-cleartl]').disabled = !st.timeline.length;
    list.replaceChildren();
    st.timeline.forEach((it, i) => {
      const hasEnd = Number.isFinite(it.endTime) && it.endTime >= it.startTime;
      const dur = hasEnd ? (it.endTime - it.startTime) : null;
      const isShort = dur !== null && dur < 1.0;

      const row = document.createElement('div');
      row.className = 'gs-tlrow' + (i === st.activeTlIdx ? ' is-active' : '') + (isShort ? ' is-short-warn' : '');

      const seqEl = document.createElement('span');
      seqEl.className = 'gs-tl-seq';
      seqEl.textContent = '#' + it.seq;

      const textEl = document.createElement('span');
      textEl.className = 'gs-tl-desc';
      const endStr = hasEnd ? fmt(it.endTime) : '待定';
      const durStr = dur !== null ? `(耗时 ${dur.toFixed(1)}s)` : '(待定)';
      textEl.textContent = `第${it.measureId}小节 | ${fmt(it.startTime)} → ${endStr} ${durStr}`;
      textEl.title = '点击可跳转到该小节起点试听并滚动到对应页；双击可微调时间数值';
      textEl.onclick = () => {
        const targetM = st.measures.find(x => x.id === it.measureId);
        if (targetM) scrollToMeasure(targetM, 'smooth');
        if (Number.isFinite(audio.duration)) {
          seekBoth(it.startTime);
        }
      };
      textEl.ondblclick = () => {
        const input = window.prompt(`修改 #${it.seq}（第${it.measureId}小节）的起点时间（秒）：`, String(it.startTime));
        if (input === null) return;
        const v = Number(input.trim());
        if (Number.isFinite(v) && v >= 0) {
          pushUndo();
          it.startTime = r3(v);
          syncEnds();
          renderAll();
        }
      };

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'gs-del';
      del.textContent = '×';
      del.title = '删除此条';
      del.onclick = () => { pushUndo(); st.timeline.splice(i, 1); syncEnds(); refreshTimingUI(); };

      row.append(seqEl, textEl, del);
      list.append(row);
    });
  }

  function hideAllSweeps() {
    if (st.activePreviewSweepEl) {
      st.activePreviewSweepEl.hidden = true;
      st.activePreviewSweepEl = null;
    }
    st.pages.forEach(p => { if (p.dom?.sweepEl) p.dom.sweepEl.hidden = true; });
    st.lastPreviewKey = '';
  }

  function getPreviewNorm() {
    if (!st.previewNorm) {
      st.previewNorm = GridSweepEngine.normalize(buildPayload());
    }
    return st.previewNorm;
  }

  function renderPreview(t) {
    if (st.step !== 3 || !st.timeline.length) {
      if (st.lastPreviewKey !== '') hideAllSweeps();
      return;
    }
    const norm = getPreviewNorm();
    const cur = GridSweepEngine.stateAt(norm, t, audio.duration);
    if (!cur) {
      if (st.lastPreviewKey !== 'none') {
        hideAllSweeps();
        st.lastPreviewKey = 'none';
        if (gsNowEl) gsNowEl.textContent = '当前播放小节：—';
      }
      return;
    }
    const pIdx = Number.isInteger(cur.pageIndex) ? cur.pageIndex : 0;
    const isHighlight = st.cursorMode === 'highlight';
    const previewKey = `${cur.index}:${pIdx}:${isHighlight ? 'h' : 's'}`;
    if (previewKey !== st.lastPreviewKey || !st.activePreviewSweepEl || !st.activePreviewSweepEl.isConnected) {
      const targetSweep = st.pages[pIdx]?.dom?.sweepEl || null;
      if (st.activePreviewSweepEl && st.activePreviewSweepEl !== targetSweep) {
        st.activePreviewSweepEl.hidden = true;
      }
      if (!targetSweep) return;
      targetSweep.classList.toggle('is-highlight-mode', isHighlight);
      targetSweep.style.left = (cur.x1 * 100) + '%';
      targetSweep.style.top = (cur.y1 * 100) + '%';
      targetSweep.style.height = ((cur.y2 - cur.y1) * 100) + '%';
      targetSweep.style.width = ((isHighlight ? (cur.x2 - cur.x1) : cur.width) * 100) + '%';
      targetSweep.hidden = false;
      st.activePreviewSweepEl = targetSweep;
      st.lastPreviewKey = previewKey;
    } else if (!isHighlight) {
      st.activePreviewSweepEl.style.width = (cur.width * 100) + '%';
    }
    if (cur.index !== st.activeTlIdx) {
      st.activeTlIdx = cur.index;
      if (gsNowEl) gsNowEl.textContent = `当前播放：#${cur.seq} · 第 ${pIdx + 1} 页小节 ${cur.measureId}（第 ${cur.row + 1} 行，${fmt(cur.startTime)}—${fmt(cur.endTime)}）`;
    }
    const rowKey = `${pIdx}:${cur.row}`;
    if (rowKey !== st.lastScrolledKey) {
      st.lastScrolledKey = rowKey;
      scrollToMeasure({ pageIndex: pIdx, y1: cur.y1 }, 'smooth');
    }
  }

  function raf(now) {
    if (!st.open) {
      st.rafId = 0;
      return;
    }
    if (audio.src && Number.isFinite(audio.duration) && audio.duration > 0) {
      if (!st.scrubbing) {
        const t = audio.currentTime || 0;
        if (st.playing && t >= audio.duration - 0.02) {
          pauseBoth();
        } else {
          const clockInterval = st.step === 3 ? 66 : 100;
          if (st.playing && (!st.lastClockAt || now - st.lastClockAt >= clockInterval)) {
            st.lastClockAt = now;
            gsSeekEl.value = t;
            const txt = `${fmt(t)} / ${fmt(audio.duration)}`;
            if (txt !== st.lastClockText) {
              st.lastClockText = txt;
              if (gsClockEl) gsClockEl.textContent = txt;
            }
          }
          if (st.step === 3) renderPreview(t);
        }
      }
    }
    st.rafId = requestAnimationFrame(raf);
  }
  function startRaf() {
    if (!st.rafId) st.rafId = requestAnimationFrame(raf);
  }
  function stopRaf() {
    if (st.rafId) {
      cancelAnimationFrame(st.rafId);
      st.rafId = 0;
    }
  }

  function switchStep(n) {
    st.step = n;
    dialog.dataset.step = String(n);
    dialog.querySelectorAll('[data-gs-step]').forEach(b => b.classList.toggle('active', Number(b.dataset.gsStep) === n));
    dialog.querySelectorAll('[data-gs-pane]').forEach(p => { p.hidden = Number(p.dataset.gsPane) !== n; });
    if (n !== 1) { hideAllGhosts(); st.selectedLine = null; }
    if (n !== 2) st.batchPending = null;
    if (n === 3) { st.lastScrolledKey = ''; st.activeTlIdx = -1; renderPreview(audio.currentTime || 0); }
    else hideAllSweeps();
    renderAll();
  }
  dialog.querySelectorAll('[data-gs-step]').forEach(b => { b.onclick = () => switchStep(Number(b.dataset.gsStep)); });
  dialog.querySelectorAll('[data-gs-draw]').forEach(b => {
    b.onclick = () => {
      st.drawMode = b.dataset.gsDraw;
      dialog.querySelectorAll('[data-gs-draw]').forEach(x => x.classList.remove('active-h', 'active-vb', 'active-vs', 'active-sel'));
      b.classList.add({ 'h-line': 'active-h', 'v-bound': 'active-vb', 'v-short': 'active-vs', 'select': 'active-sel' }[st.drawMode]);
      renderAll();
    };
  });

  q('[data-gs-delline]').onclick = () => {
    if (st.selectedLine) deleteLine(st.selectedLine.pageIndex, st.selectedLine.kind, st.selectedLine.id);
  };
  q('[data-gs-cleargrid]').onclick = () => {
    if (!window.confirm('确认清空全部谱页的所有线条？')) return;
    st.pages.forEach(p => { p.hLines = []; p.boundLines = []; p.vLines = []; });
    st.selectedLine = null;
    recomputeMeasures();
    setStatus('已清空全部线条');
  };
  q('[data-gs-batch]').onchange = e => {
    st.batchMode = e.target.checked;
    st.batchPending = null;
    st.batchNotice = null;
    q('[data-gs-markhint]').innerHTML = st.batchMode
      ? '批量模式开启：严格按上方提示<strong>先点起点 → 播放到终点刚响起时再点终点</strong>（支持跨页连续标注），不会自动拿上一条手动记录当起点。'
      : '当前为<strong>手动逐格标注</strong>：播放音频时点击对应小节即记录起点（支持跨页、反复多次点击）。';
    renderAll();
  };
  q('[data-gs-lastend]').onclick = () => {
    if (!st.timeline.length) return;
    const last = st.timeline[st.timeline.length - 1], t = r3(audio.currentTime || 0);
    if (t <= last.startTime) { setStatus('结束时间必须大于最后一条起点时间'); return; }
    pushUndo(); last.endTime = t; refreshTimingUI(); setStatus(`已记录末尾结束时间：${fmt(t)}`);
  };
  q('[data-gs-undo]').onclick = () => {
    if (!st.undoStack.length) return;
    st.timeline = st.undoStack.pop();
    st.batchPending = null;
    st.batchNotice = null;
    refreshTimingUI();
    setStatus('已撤销上一步标注');
  };
  q('[data-gs-cleartl]').onclick = () => {
    if (!window.confirm('确认清空全部时间标注？')) return;
    pushUndo(); st.timeline = []; st.batchPending = null; st.batchNotice = null; refreshTimingUI();
  };
  q('[data-gs-fromstart]').onclick = () => {
    const firstT = st.timeline.length ? Math.max(0, st.timeline[0].startTime - 0.5) : 0;
    st.lastScrolledKey = '';
    gsSeek(firstT, true);
  };

  audio.preservesPitch = true;
  audioVoc.preservesPitch = true;
  const gsSync = new DualTrackSeek([audio, audioVoc], { hardThresholdSec: 0.25, hardCooldownMs: 5000 });

  function clampVocalOffsetMs(ms) {
    const n = Number(ms);
    return Number.isFinite(n) ? Math.max(-500, Math.min(500, Math.round(n))) : 0;
  }

  function setVocalOffsetMs(ms, liveSnap) {
    st.vocalOffsetMs = clampVocalOffsetMs(ms);
    gsSync.setVocalOffsetMs(st.vocalOffsetMs);
    const valEl = q('[data-gs-offset-val]');
    const resetBtn = q('[data-gs-offset-reset]');
    if (valEl) valEl.textContent = (st.vocalOffsetMs > 0 ? '+' : '') + st.vocalOffsetMs + 'ms';
    if (resetBtn) resetBtn.disabled = st.vocalOffsetMs === 0;
    if (liveSnap) {
      gsSync.snapSlaveNow();
      setStatus(st.vocalOffsetMs === 0
        ? '人声微调已归零 (0ms)'
        : `人声微调：${st.vocalOffsetMs > 0 ? '+' : ''}${st.vocalOffsetMs}ms（${st.vocalOffsetMs > 0 ? '导唱提前' : '导唱延后'}，实时生效）`);
    }
  }

  q('[data-gs-offset-dec]')?.addEventListener('click', e => {
    setVocalOffsetMs(st.vocalOffsetMs - (e.shiftKey ? 50 : 10), true);
  });
  q('[data-gs-offset-inc]')?.addEventListener('click', e => {
    setVocalOffsetMs(st.vocalOffsetMs + (e.shiftKey ? 50 : 10), true);
  });
  q('[data-gs-offset-reset]')?.addEventListener('click', () => {
    setVocalOffsetMs(0, true);
  });

  function applyTrackMode(mode) {
    let accVol = 1.0, vocVol = 0.85, accMuted = false, vocMuted = false;
    if (mode === 'vocals') {
      accMuted = true; accVol = 0; vocMuted = false; vocVol = 1.0;
    } else if (mode === 'accompaniment') {
      accMuted = false; accVol = 1.0; vocMuted = true; vocVol = 0;
    } else {
      // 'reference': 合成原唱合轨（伴奏 + 导唱双轨即时合声，经过防削波限幅器输出）
      accMuted = false; accVol = 0.9; vocMuted = false; vocVol = 0.8;
    }
    audio.muted = accMuted;
    audioVoc.muted = vocMuted;
    if (gsGains && gsAudioCtx) {
      audio.volume = 1.0;
      audioVoc.volume = 1.0;
      gsGains[0].gain.setTargetAtTime(accVol, gsAudioCtx.currentTime, 0.015);
      gsGains[1].gain.setTargetAtTime(vocVol, gsAudioCtx.currentTime, 0.015);
    } else {
      audio.volume = accMuted ? 0 : accVol;
      audioVoc.volume = vocMuted ? 0 : vocVol;
    }
  }

  const isSingleTrackChorus = () => !!(st.song?.isChorus && st.song?.choralMode !== 'full_split');

  function setGsPlayBtn(isPlaying) {
    st.playing = !!isPlaying;
    q('[data-gs-play]').textContent = st.playing ? 'Ⅱ 暂停 (Space)' : '▶ 播放 (Space)';
    if (st.playing) gsSync.startDriftMonitor(1000);
    else gsSync.stopDriftMonitor();
  }

  function pauseBoth() {
    st.seekEpoch++;
    gsSync.stopDriftMonitor();
    gsSync.cancel();
    audio.pause();
    audioVoc.pause();
    setGsPlayBtn(false);
  }

  async function gsSeek(targetTime, resume) {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return false;
    const epoch = ++st.seekEpoch;
    const t = Math.max(0, Math.min(audio.duration, Number.isFinite(targetTime) ? targetTime : 0));
    audio.pause();
    audioVoc.pause();
    setGsPlayBtn(false);
    q('[data-gs-seek]').value = t;
    q('[data-gs-clock]').textContent = `${fmt(t)} / ${fmt(audio.duration)}`;
    if (st.step === 3) renderPreview(t);
    try {
      const done = await gsSync.seek(t, !!resume);
      if (done && epoch === st.seekEpoch) {
        setGsPlayBtn(!!resume);
        const cur = audio.currentTime || t;
        q('[data-gs-seek]').value = cur;
        q('[data-gs-clock]').textContent = `${fmt(cur)} / ${fmt(audio.duration)}`;
        if (st.step === 3) renderPreview(cur);
        return true;
      }
      return false;
    } catch (err) {
      if (epoch === st.seekEpoch) {
        pauseBoth();
        setStatus('双轨同步缓冲中：' + (err?.message || '请稍后重试'));
      }
      return false;
    }
  }

  function playBoth() {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    ensureGsAudioCtx();
    applyTrackMode(q('[data-gs-track]')?.value || 'reference');
    const rate = Number(dialog.querySelector('[data-gs-speed].speed-on')?.dataset.gsSpeed) || 1;
    audio.preservesPitch = true; audio.playbackRate = rate;
    audioVoc.preservesPitch = true; audioVoc.playbackRate = rate;
    const cur = audio.currentTime || 0;
    const target = cur >= audio.duration - 0.05 ? 0 : cur;
    gsSeek(target, true);
  }

  function seekBoth(targetTime) {
    gsSeek(targetTime, st.playing);
  }

  function enableAudioControls() {
    const dur = audio.duration || 0;
    if (!Number.isFinite(dur) || dur <= 0) return;
    q('[data-gs-seek]').max = dur;
    q('[data-gs-seek]').disabled = q('[data-gs-play]').disabled = q('[data-gs-back]').disabled = q('[data-gs-fwd]').disabled = false;
    q('[data-gs-clock]').textContent = `${fmt(audio.currentTime || 0)} / ${fmt(dur)}`;
  }

  audio.onloadedmetadata = enableAudioControls;
  audioVoc.onerror = () => {
    if (isSingleTrackChorus()) return;
    audioVoc.dataset.inactive = '1';
    audioVoc.removeAttribute('src');
    const offsetWrap = q('[data-gs-offset-wrap]');
    if (offsetWrap) offsetWrap.hidden = true;
    const trackSel = q('[data-gs-track]');
    if (trackSel) trackSel.hidden = true;
    audio.muted = false;
    audio.volume = 1.0;
    enableAudioControls();
  };
  audio.onended = () => {
    pauseBoth();
  };

  const togglePlay = () => {
    if (gsSync.busy) { pauseBoth(); return; }
    if (st.playing || !audio.paused) pauseBoth();
    else playBoth();
  };
  const jump = d => { if (!Number.isFinite(audio.duration)) return; gsSeek((audio.currentTime || 0) + d, st.playing); };
  q('[data-gs-play]').onclick = togglePlay;
  q('[data-gs-back]').onclick = () => jump(-2);
  q('[data-gs-fwd]').onclick = () => jump(3);

  const gsSeekEl = q('[data-gs-seek]');
  function beginGsScrub() {
    if (st.scrubbing) return;
    st.scrubbing = true;
    st.scrubResume = st.playing || !audio.paused;
    pauseBoth();
    st.scrubTime = audio.currentTime || 0;
  }
  function previewGsScrub(t) {
    const dur = audio.duration || 0;
    st.scrubTime = Math.max(0, Math.min(dur, t));
    q('[data-gs-clock]').textContent = `${fmt(st.scrubTime)} / ${fmt(dur)}`;
    if (st.step === 3) renderPreview(st.scrubTime);
  }
  function endGsScrub() {
    if (!st.scrubbing) return;
    const t = st.scrubTime ?? Number(gsSeekEl.value) ?? 0;
    const resume = st.scrubResume;
    st.scrubbing = false;
    st.scrubTime = null;
    gsSeek(t, resume);
  }
  gsSeekEl.onpointerdown = beginGsScrub;
  gsSeekEl.oninput = e => { if (!st.scrubbing) beginGsScrub(); previewGsScrub(Number(e.target.value)); };
  gsSeekEl.onchange = endGsScrub;
  gsSeekEl.onpointerup = endGsScrub;
  gsSeekEl.onpointercancel = endGsScrub;
  gsSeekEl.onkeyup = endGsScrub;

  dialog.querySelectorAll('[data-gs-speed]').forEach(b => {
    b.onclick = () => {
      const rate = Number(b.dataset.gsSpeed);
      dialog.querySelectorAll('[data-gs-speed]').forEach(x => x.classList.toggle('speed-on', x === b));
      gsSync.setPlaybackRate(rate, st.playing).catch(() => {});
    };
  });
  q('[data-gs-track]').onchange = e => {
    applyTrackMode(e.target.value);
    if (!gsSync.busy) gsSync.snapSlaveNow();
  };

  function setStudioCursorMode(mode) {
    st.cursorMode = mode === 'highlight' ? 'highlight' : 'sweep';
    st.lastPreviewKey = '';
    dialog.querySelectorAll('[data-gs-cm]').forEach(b => {
      b.classList.toggle('is-active', b.dataset.gsCm === st.cursorMode);
    });
    if (st.step === 3) renderPreview(audio.currentTime || 0);
  }
  dialog.querySelectorAll('[data-gs-cm]').forEach(b => {
    b.onclick = () => setStudioCursorMode(b.dataset.gsCm);
  });

  function buildPayload() {
    return {
      version: 2,
      coordinateMode: 'per_page_normalized_0_1',
      cursorMode: st.cursorMode,
      vocalOffsetMs: st.vocalOffsetMs || 0,
      savedAt: Date.now(),
      images: st.pages.map(p => p.name),
      pages: st.pages.map((p, idx) => ({
        pageIndex: idx,
        name: p.name,
        naturalWidth: p.naturalWidth || 0,
        naturalHeight: p.naturalHeight || 0,
        hLines: sortedH(p),
        boundLines: sortedVB(p),
        vLines: p.vLines.slice(),
      })),
      measures: st.measures,
      timeline: st.timeline,
    };
  }

  function applyLoadedGridData(data) {
    let maxId = st.nextLineId;
    const trackId = raw => {
      const m = String(raw || '').match(/(\d+)$/);
      if (m) maxId = Math.max(maxId, Number(m[1]) + 1);
    };
    st.pages.forEach(p => { p.hLines = []; p.boundLines = []; p.vLines = []; });

    if (Array.isArray(data.pages) && data.pages.length) {
      data.pages.forEach((pg, idx) => {
        const target = st.pages[idx];
        if (!target) return;
        target.hLines = (pg.hLines || []).map(h => { const id = h.id || ('h-' + maxId++); trackId(id); return { id, y: Number(h.y) }; });
        const rawBounds = Array.isArray(pg.boundLines) ? pg.boundLines : (pg.vBounds || []);
        target.boundLines = rawBounds.map(v => { const id = v.id || ('vb-' + maxId++); trackId(id); return { id, x: Number(v.x) }; });
        const rawShorts = Array.isArray(pg.vLines) ? pg.vLines : (pg.vShorts || []);
        target.vLines = rawShorts.map(v => { const id = v.id || ('vs-' + maxId++); trackId(id); return { id, topId: v.topId, bottomId: v.bottomId, x: Number(v.x) }; });
      });
      st.nextLineId = maxId;
      recomputeMeasures();
      if (!st.measures.length && Array.isArray(data.measures) && data.measures.length) {
        st.measures = data.measures.map((m, i) => ({
          id: Number(m.id) || (i + 1),
          pageIndex: Number.isInteger(Number(m.pageIndex)) ? Number(m.pageIndex) : 0,
          row: Number(m.row) || 0, col: Number(m.col) || 0,
          x1: Number(m.x1), y1: Number(m.y1), x2: Number(m.x2), y2: Number(m.y2),
        }));
      }
    } else if (data.grid && Array.isArray(data.grid.hLines)) {
      const p0 = st.pages[0];
      if (p0) {
        p0.hLines = data.grid.hLines.map(h => { const id = h.id || ('h-' + maxId++); trackId(id); return { id, y: Number(h.y) }; });
        p0.boundLines = (data.grid.vBounds || []).map(v => { const id = v.id || ('vb-' + maxId++); trackId(id); return { id, x: Number(v.x) }; });
        p0.vLines = (data.grid.vShorts || []).map(v => { const id = v.id || ('vs-' + maxId++); trackId(id); return { id, topId: v.topId, bottomId: v.bottomId, x: Number(v.x) }; });
      }
      st.nextLineId = maxId;
      recomputeMeasures();
    } else if (Array.isArray(data.measures)) {
      st.measures = data.measures.map((m, i) => ({
        id: Number(m.id) || (i + 1),
        pageIndex: Number.isInteger(Number(m.pageIndex)) ? Number(m.pageIndex) : 0,
        row: Number(m.row) || 0, col: Number(m.col) || 0,
        x1: Number(m.x1), y1: Number(m.y1), x2: Number(m.x2), y2: Number(m.y2),
      }));
    }
    st.timeline = Array.isArray(data.timeline) ? data.timeline.map((t, i) => ({
      seq: i + 1,
      measureId: Number(t.measureId),
      startTime: Number(t.startTime),
      endTime: t.endTime == null ? null : Number(t.endTime),
    })) : [];
    syncEnds();
    setStudioCursorMode(data.cursorMode === 'highlight' ? 'highlight' : 'sweep');
    setVocalOffsetMs(data.vocalOffsetMs || 0, false);
  }

  async function importJsonFile(file) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      applyLoadedGridData(data);
      st.undoStack = [];
      renderAll();
      setStatus(`已导入 JSON（${st.measures.length} 小节 / ${st.timeline.length} 条时间）`);
    } catch (e) { setStatus('导入 JSON 失败：' + e.message); }
  }
  q('[data-gs-import]').onchange = e => { importJsonFile(e.target.files?.[0]); e.target.value = ''; };
  q('[data-gs-import3]').onchange = e => { importJsonFile(e.target.files?.[0]); e.target.value = ''; };
  q('[data-gs-export]').onclick = () => {
    const blob = new Blob([JSON.stringify(buildPayload(), null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (st.song?.title || 'song') + '-grid-timeline.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  q('[data-gs-apply]').onclick = async () => {
    if (!st.song) return;
    if (!st.measures.length || !st.timeline.length) {
      setStatus('请先完成步骤 1 切分小节并至少标注 1 条时间记录');
      return;
    }
    const btn = q('[data-gs-apply]');
    btn.disabled = true; btn.textContent = '正在同步应用…';
    const payload = buildPayload();
    const isChorus = !!st.song.isChorus;
    const apiId = isChorus ? ('chorus:' + st.song.id) : st.song.id;
    const lsKey = (isChorus ? 'tj_chorus_grid_' : LS_PREFIX) + st.song.id;
    try {
      // 1. Write to localStorage immediately so main player works offline / instantly
      try {
        localStorage.setItem(lsKey, JSON.stringify(payload));
      } catch {}

      // 2. Persist to local server if available
      let serverSaved = false;
      try {
        const r = await fetch('/api/admin/grid-timeline', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: apiId, ...payload }),
        });
        if (r.ok) serverSaved = true;
      } catch {}

      // 3. Immediately hot-apply to the main/chorus player UI
      if (isChorus && typeof window.tjApplyChorusGridTimeline === 'function') {
        window.tjApplyChorusGridTimeline(st.song.id, payload);
      } else if (typeof window.tjApplyGridTimeline === 'function') {
        await window.tjApplyGridTimeline(st.song.id, payload);
      } else {
        if (typeof songGridCache !== 'undefined') songGridCache.clear();
        if (typeof refreshLibrary === 'function') await refreshLibrary();
        if (typeof selectedSong !== 'undefined' && selectedSong && selectedSong.id === st.song.id && typeof loadSong === 'function') {
          await loadSong(selectedSong);
        }
      }

      if (typeof status === 'function') {
        status(serverSaved ? '已同步应用到当前播放器并保存至磁盘' : '已同步应用到当前播放器（本地缓存）');
      }
      setStatus(serverSaved ? '已同步应用到当前播放器并写回 grid-timeline.json' : '已同步应用到当前播放器（本地缓存）');
      closeStudio();
    } catch (e) {
      setStatus('同步失败：' + e.message);
    } finally {
      btn.disabled = false; btn.textContent = '同步应用到当前播放器';
    }
  };

  function revokeGsOwnedBlobs() {
    while (st.ownedBlobs.length) {
      try { URL.revokeObjectURL(st.ownedBlobs.pop()); } catch {}
    }
  }
  async function resolveGsAudioBlob(url) {
    if (!url) return '';
    if (typeof window.tjGetPreloadedBlob === 'function') {
      const hit = window.tjGetPreloadedBlob(url);
      if (hit) return hit;
    }
    if (typeof window.tjPreloadAudioBlob === 'function') {
      const pre = await window.tjPreloadAudioBlob(url);
      if (pre) return pre;
    }
    try {
      if (new URL(url, location.href).origin === location.origin) {
        const r = await fetch(url);
        if (r.ok) {
          const obj = URL.createObjectURL(await r.blob());
          st.ownedBlobs.push(obj);
          return obj;
        }
      }
    } catch {}
    return url;
  }

  function isSrcStillValid(el, originUrl) {
    const cur = el.getAttribute('src') || '';
    if (!cur) return false;
    if (!cur.startsWith('blob:')) return true;
    if (st.ownedBlobs.includes(cur)) return true;
    return typeof window.tjGetPreloadedBlob === 'function' && window.tjGetPreloadedBlob(originUrl) === cur;
  }

  function closeStudio() {
    pauseBoth();
    st.open = false;
    stopRaf();
    dialog.close();
  }
  q('[data-gs-close]').onclick = closeStudio;
  dialog.addEventListener('close', () => { pauseBoth(); st.open = false; stopRaf(); });

  dialog.addEventListener('cancel', e => {
    if (st.step === 2 && st.batchMode && st.batchPending) {
      e.preventDefault();
      st.batchPending = null;
      renderAll();
      setStatus('已取消当前批量起点，回到【批量第 1 步】');
    }
  });

  document.addEventListener('keydown', e => {
    if (!st.open) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '_' || e.key === '0')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === '0') {
        st.baseWidth = Math.min(920, Math.max(240, scrollEl.clientWidth - 48));
        applyZoom(1);
      } else {
        applyZoom(st.zoom + (e.key === '-' || e.key === '_' ? -0.15 : 0.15));
      }
      return;
    }
    if (e.code === 'Escape' && st.step === 2 && st.batchMode && st.batchPending) {
      e.preventDefault();
      e.stopPropagation();
      st.batchPending = null;
      renderAll();
      setStatus('已取消当前批量起点，回到【批量第 1 步】');
      return;
    }
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
    if (e.code === 'F4') { e.preventDefault(); jump(-2); return; }
    if (e.code === 'F5') { e.preventDefault(); jump(3); return; }
    if (st.step === 1 && st.selectedLine) {
      const step = e.shiftKey ? 0.005 : 0.0015;
      const k = e.key.toLowerCase();
      if (st.selectedLine.kind === 'h' && (k === 'w' || k === 's')) { e.preventDefault(); nudgeLine(k === 'w' ? -step : step); }
      else if ((st.selectedLine.kind === 'vb' || st.selectedLine.kind === 'vs') && (k === 'a' || k === 'd')) { e.preventDefault(); nudgeLine(k === 'a' ? -step : step); }
      else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); deleteLine(st.selectedLine.pageIndex, st.selectedLine.kind, st.selectedLine.id); }
    }
  });

  window.openGridStudio = async function (song) {
    if (!song || typeof ownerAccess === 'undefined' || !ownerAccess) return;
    if (typeof pause === 'function') pause();
    st.song = song;
    st.base = song.base || `library/${song.id}/`;
    q('[data-gs-title]').textContent = '制作跟谱 · ' + song.title;
    st.pages = []; st.measures = []; st.timeline = []; st.undoStack = [];
    st.selectedLine = null; st.batchPending = null; st.batchNotice = null; st.batchMode = false; q('[data-gs-batch]').checked = false;
    st.lastScrolledKey = '';
    st.measureIdStart = 1;

    const isChorus = !!song.isChorus;
    const isSingleChorus = isChorus && song.choralMode !== 'full_split';
    const revSuffix = song.mediaRevision ? '?v=' + encodeURIComponent(song.mediaRevision) : '';
    const trackSel = q('[data-gs-track]');
    const offsetWrap = q('[data-gs-offset-wrap]');
    st.scrubbing = false;
    st.scrubTime = null;
    setVocalOffsetMs(0, false);

    const loadSeq = ++st.audioLoadSeq;
    if (isSingleChorus) {
      // 多声部合唱曲单轨试听：优先总伴奏/合奏轨，兜底首个已上传声部
      const fallbackPartSrc = Array.isArray(song.parts) ? (song.parts.find(p => p?.audioUrl)?.audioUrl || '') : '';
      const rawAudioSrc = song.studioAudioSrc || song.accompanimentUrl || fallbackPartSrc || song.tracks?.[0]?.src || '';
      const chorusAudioUrl = rawAudioSrc ? (st.base + rawAudioSrc) : '';
      if (trackSel) trackSel.hidden = true;
      if (offsetWrap) offsetWrap.hidden = true;
      audio.muted = false;
      audio.volume = 1.0;
      audioVoc.pause();
      audioVoc.dataset.inactive = '1';
      audioVoc.removeAttribute('src');
      audioVoc.muted = true;
      if (!chorusAudioUrl) {
        pauseBoth();
        revokeGsOwnedBlobs();
        st.loadedAccOrigin = '';
        st.loadedVocOrigin = '';
        audio.removeAttribute('src');
        q('[data-gs-seek]').disabled = q('[data-gs-play]').disabled = q('[data-gs-back]').disabled = q('[data-gs-fwd]').disabled = true;
      } else if (st.loadedAccOrigin === chorusAudioUrl && isSrcStillValid(audio, chorusAudioUrl) && audio.readyState >= 1) {
        pauseBoth();
        gsSeek(0, false);
        enableAudioControls();
      } else {
        pauseBoth();
        revokeGsOwnedBlobs();
        st.loadedAccOrigin = chorusAudioUrl;
        st.loadedVocOrigin = '';
        q('[data-gs-seek]').disabled = q('[data-gs-play]').disabled = q('[data-gs-back]').disabled = q('[data-gs-fwd]').disabled = true;
        resolveGsAudioBlob(chorusAudioUrl).then(resolved => {
          if (loadSeq !== st.audioLoadSeq) return;
          audio.src = resolved || chorusAudioUrl;
          audio.load();
        });
      }
    } else {
      if (trackSel) trackSel.hidden = false;
      if (offsetWrap) offsetWrap.hidden = false;
      delete audioVoc.dataset.inactive;
      const accUrl = st.base + (song.accompanimentUrl || 'accompaniment.m4a') + revSuffix;
      const vocUrl = st.base + (song.vocalsUrl || 'vocals.m4a') + revSuffix;
      q('[data-gs-track]').value = 'reference';
      applyTrackMode('reference');
      const sameTrack = st.loadedAccOrigin === accUrl && st.loadedVocOrigin === vocUrl && isSrcStillValid(audio, accUrl) && isSrcStillValid(audioVoc, vocUrl);
      if (sameTrack && audio.readyState >= 1) {
        pauseBoth();
        gsSeek(0, false);
        enableAudioControls();
      } else {
        pauseBoth();
        revokeGsOwnedBlobs();
        st.loadedAccOrigin = accUrl;
        st.loadedVocOrigin = vocUrl;
        q('[data-gs-seek]').disabled = q('[data-gs-play]').disabled = q('[data-gs-back]').disabled = q('[data-gs-fwd]').disabled = true;
        Promise.all([resolveGsAudioBlob(accUrl), resolveGsAudioBlob(vocUrl)]).then(([accResolved, vocResolved]) => {
          if (loadSeq !== st.audioLoadSeq) return;
          audio.src = accResolved || accUrl;
          audioVoc.src = vocResolved || vocUrl;
          audio.load();
          audioVoc.load();
        });
      }
    }

    let existing = null, smap = null, localDraft = null;
    const lsKey = (isChorus ? 'tj_chorus_grid_' : LS_PREFIX) + song.id;
    try { const rawLs = localStorage.getItem(lsKey); if (rawLs) localDraft = JSON.parse(rawLs); } catch {}
    try { const r = await fetch(st.base + 'grid-timeline.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) existing = await r.json(); } catch {}
    if (!isChorus) {
      try { const r = await fetch(st.base + 'score-map.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) smap = await r.json(); } catch {}
    }
    if (localDraft && (!existing || (Number(localDraft.savedAt) || 0) >= (Number(existing.savedAt) || 0))) {
      existing = localDraft;
    }
    if (existing?.measures?.length && Number.isInteger(Number(existing.measures[0].id))) {
      st.measureIdStart = Number(existing.measures[0].id);
    }

    const pageNames = (isChorus && Array.isArray(song.pages) && song.pages.length ? song.pages : null)
      || (existing?.images?.length ? existing.images : null)
      || (smap?.pages?.length ? smap.pages : null)
      || (song.id === 'builtin' ? ['score-1.jpg', 'score-2.jpg'] : ['page-1.jpg']);
    st.pages = pageNames.map((name, idx) => ({
      pageIndex: idx,
      name: String(name),
      url: st.base + name + revSuffix,
      naturalWidth: 0,
      naturalHeight: 0,
      hLines: [],
      boundLines: [],
      vLines: [],
      dom: null,
    }));

    st.zoom = 1;
    st.baseWidth = Math.min(920, Math.max(360, scrollEl.clientWidth - 48));
    mountPageCards();

    if (existing) {
      applyLoadedGridData(existing);
      setStatus(`已载入现有网格跟谱（共 ${st.pages.length} 页 / ${st.measures.length} 小节 / ${st.timeline.length} 条时间）`);
    } else {
      setStudioCursorMode('sweep');
      setStatus(`已载入 ${st.pages.length} 页原谱与合成合轨，上下滚动即可对每页独立画线`);
    }

    st.open = true;
    panelEl.style.width = st.panelWidth + 'px';
    dialog.showModal();
    startRaf();
    requestAnimationFrame(() => {
      st.baseWidth = Math.min(920, Math.max(360, scrollEl.clientWidth - 48));
      applyZoom(1);
    });
    switchStep(1);
  };
})();
