// 听见声乐课堂 · 内置教师端「制作跟谱」工作台（网格切小节 + 批量标时间 + 粉色扫色预览 + 一键保存同步）
(function () {
  'use strict';

  const dialog = document.createElement('dialog');
  dialog.className = 'grid-studio-dialog';
  dialog.innerHTML = `
    <div class="gs-root">
      <div class="gs-main">
        <div class="gs-stage-col">
          <div class="gs-page-tabs" data-gs-pagetabs></div>
          <div class="gs-canvas-scroll" data-gs-scroll>
            <div class="gs-score-canvas" data-gs-canvas>
              <div class="gs-stitched-images"><img data-gs-pageimg alt="简谱页"></div>
              <div class="gs-layer gs-measures-layer" data-gs-measures></div>
              <div class="gs-layer gs-sweep-layer"><div class="gs-sweep-block" data-gs-sweep hidden></div></div>
              <div class="gs-layer gs-lines-layer" data-gs-lines></div>
              <div class="gs-layer gs-ghost-layer">
                <div class="gs-ghost h" data-gs-gh></div>
                <div class="gs-ghost vb" data-gs-gvb></div>
                <div class="gs-ghost vs" data-gs-gvs></div>
              </div>
            </div>
          </div>
        </div>

        <div class="gs-resizer" data-gs-resizer title="按住左右拖动调节操作台宽度（260px ~ 600px）"></div>

        <div class="gs-panel" data-gs-panel>
          <div class="gs-panel-head">
            <div>
              <h2 data-gs-title>制作跟谱</h2>
              <p>网格切小节 · 批量标时间 · 粉色扫色</p>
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
                <p class="gs-hint">• 点击线条选中：<kbd>W</kbd>/<kbd>S</kbd> 调横线，<kbd>A</kbd>/<kbd>D</kbd> 调竖线（配 <kbd>Shift</kbd> 大步微调）。<br>• 按 <kbd>Delete</kbd> 或<strong>右键线条</strong>直接删除。<br>• <kbd>Ctrl</kbd>+滚轮缩放谱面，<kbd>Shift</kbd>+滚轮/左键拖动平移谱面。</p>
              </div>

              <div class="gs-card">
                <h3>小节网格 <small data-gs-mstats>0 个小节</small></h3>
                <div class="gs-btn-row">
                  <button type="button" class="gs-btn danger" data-gs-delline disabled>删除选中线</button>
                  <button type="button" class="gs-btn danger" data-gs-cleargrid>清空本页线条</button>
                </div>
                <p class="gs-hint" data-gs-selinfo>画好至少 2 条横线后自动生成全部小节格子。</p>
              </div>

              <div class="gs-card">
                <h3>导入已有方案 <small>兼容 studio.html</small></h3>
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
                <p class="gs-hint" data-gs-markhint>当前为<strong>手动逐格标注</strong>：播放音频时点击对应小节即记录起点（同一小节可重复点击以支持反复/跳房子）。</p>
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
                <h3>粉色扫色预览</h3>
                <p class="gs-hint" style="margin-top:0">辅助网格已隐藏。按 <kbd>Space</kbd> 或下方按钮播放，验证扫色与自动滚屏效果。</p>
                <button type="button" class="gs-btn pink" data-gs-fromstart style="width:100%;margin-top:8px">从头预览播放</button>
                <p class="gs-hint" data-gs-now>当前播放小节：—</p>
              </div>

              <div class="gs-card">
                <h3>保存并发布</h3>
                <button type="button" class="gs-btn primary" data-gs-save style="width:100%;padding:10px">保存并同步公开课堂</button>
                <div class="gs-grid-2" style="margin-top:8px">
                  <button type="button" class="gs-btn" data-gs-export>导出 JSON 备份</button>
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
          <option value="vocals">听导唱</option>
          <option value="reference">听原唱合轨</option>
          <option value="accompaniment">听纯伴奏</option>
        </select>
      </footer>
    </div>
    <audio preload="auto" data-gs-audio hidden></audio>
  `;
  document.body.append(dialog);

  const q = sel => dialog.querySelector(sel);
  const audio = q('[data-gs-audio]');
  const scrollEl = q('[data-gs-scroll]');
  const canvasEl = q('[data-gs-canvas]');
  const pageTabsEl = q('[data-gs-pagetabs]');
  const pageImgEl = q('[data-gs-pageimg]');
  const measuresEl = q('[data-gs-measures]');
  const linesEl = q('[data-gs-lines]');
  const sweepEl = q('[data-gs-sweep]');
  const gh = q('[data-gs-gh]'), gvb = q('[data-gs-gvb]'), gvs = q('[data-gs-gvs]');

  const st = {
    open: false,
    song: null,
    base: '',
    pages: [], // [{ pageIndex, name, url, naturalWidth, naturalHeight, hLines, boundLines, vLines, zoom, scrollLeft, scrollTop }]
    currentPageIndex: 0,
    step: 1,
    drawMode: 'h-line',
    selectedLine: null,
    measures: [],
    timeline: [],
    undoStack: [],
    batchMode: false,
    batchPending: null,
    batchNotice: null, // { kind: 'ok' | 'warn', text: string }
    nextLineId: 1,
    playing: false,
    lastScrolledKey: '',
    activeTlIdx: -1,
    zoom: 1,
    baseWidth: 880,
    panelWidth: 350,
  };

  function getCurPage() {
    return st.pages[st.currentPageIndex] || null;
  }

  function createPageObj(idx, name, url) {
    return {
      pageIndex: idx,
      name: String(name || ('page-' + (idx + 1) + '.jpg')),
      url: url || '',
      naturalWidth: 0,
      naturalHeight: 0,
      hLines: [],
      boundLines: [],
      vLines: [],
      zoom: 1,
      scrollLeft: 0,
      scrollTop: 0,
    };
  }

  pageImgEl.addEventListener('load', () => {
    const p = getCurPage();
    if (p) {
      if (pageImgEl.naturalWidth) p.naturalWidth = pageImgEl.naturalWidth;
      if (pageImgEl.naturalHeight) p.naturalHeight = pageImgEl.naturalHeight;
    }
  });

  function renderPageTabs() {
    if (!pageTabsEl) return;
    pageTabsEl.replaceChildren();
    if (!st.pages.length) return;
    st.pages.forEach((p, idx) => {
      const pMs = st.measures.filter(m => m.pageIndex === idx);
      const rangeText = pMs.length ? ` (${pMs[0].id}-${pMs[pMs.length - 1].id})` : '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gs-page-tab' + (idx === st.currentPageIndex ? ' active' : '');
      btn.textContent = `第 ${idx + 1} 页${rangeText}`;
      btn.title = p.name;
      btn.onclick = () => switchPage(idx);
      pageTabsEl.append(btn);
    });
    const info = document.createElement('span');
    info.className = 'gs-page-info';
    info.textContent = `第 ${st.currentPageIndex + 1} / ${st.pages.length} 页 · 共 ${st.measures.length} 小节`;
    pageTabsEl.append(info);
  }

  function switchPage(targetIndex, opts) {
    if (!st.pages.length) return;
    const nextIdx = Math.max(0, Math.min(st.pages.length - 1, targetIndex));
    const prev = getCurPage();
    if (prev && prev.pageIndex !== nextIdx) {
      prev.zoom = st.zoom;
      prev.scrollLeft = scrollEl.scrollLeft;
      prev.scrollTop = scrollEl.scrollTop;
    }
    st.currentPageIndex = nextIdx;
    st.selectedLine = null;
    hideGhosts();

    const cur = getCurPage();
    if (cur) {
      if (pageImgEl.getAttribute('src') !== cur.url) {
        pageImgEl.src = cur.url;
      }
      pageImgEl.alt = cur.name;
      applyZoom(cur.zoom || 1);
      if (!(opts && opts.skipScrollRestore)) {
        const sL = cur.scrollLeft || 0, sT = cur.scrollTop || 0;
        scrollEl.scrollLeft = sL;
        scrollEl.scrollTop = sT;
        requestAnimationFrame(() => {
          if (st.currentPageIndex === nextIdx) {
            scrollEl.scrollLeft = sL;
            scrollEl.scrollTop = sT;
          }
        });
      }
    }
    renderPageTabs();
    renderAll();
  }

  function applyZoom(newZoom, pivotClientX, pivotClientY) {
    const oldZoom = st.zoom;
    st.zoom = Math.max(0.5, Math.min(3.0, Math.round(newZoom * 20) / 20));
    const cur = getCurPage();
    if (cur) cur.zoom = st.zoom;
    const avail = Math.max(360, scrollEl.clientWidth - 48);
    if (!st.baseWidth || oldZoom === 1) st.baseWidth = Math.min(920, avail);
    const targetW = Math.round(st.baseWidth * st.zoom);

    // Keep mouse focal point steady when zooming with Ctrl+Wheel
    let relX = 0.5, relY = 0.5, rectBefore = null;
    if (Number.isFinite(pivotClientX) && Number.isFinite(pivotClientY)) {
      rectBefore = canvasEl.getBoundingClientRect();
      if (rectBefore.width > 0 && rectBefore.height > 0) {
        relX = (pivotClientX - rectBefore.left) / rectBefore.width;
        relY = (pivotClientY - rectBefore.top) / rectBefore.height;
      }
    }
    canvasEl.style.width = targetW + 'px';
    const zBtn = q('[data-gs-zoom-reset]');
    if (zBtn) zBtn.textContent = Math.round(st.zoom * 100) + '%';

    if (rectBefore) {
      const rectAfter = canvasEl.getBoundingClientRect();
      scrollEl.scrollLeft += (rectAfter.left + relX * rectAfter.width) - pivotClientX;
      scrollEl.scrollTop += (rectAfter.top + relY * rectAfter.height) - pivotClientY;
    }
  }

  // Ctrl+Wheel zooms ONLY score canvas (50%~300%); Shift+Wheel scrolls horizontally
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

  // Prevent Ctrl+Wheel on right panel from zooming the whole browser page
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

  function sortedH(p) { const pg = p || getCurPage(); return pg ? pg.hLines.slice().sort((a, b) => a.y - b.y) : []; }
  function sortedVB(p) { const pg = p || getCurPage(); return pg ? pg.boundLines.slice().sort((a, b) => a.x - b.x) : []; }
  function bandAtY(y, p) {
    const hs = sortedH(p);
    for (let r = 0; r < hs.length - 1; r++) {
      if (y >= hs[r].y && y <= hs[r + 1].y) return { row: r, top: hs[r], bottom: hs[r + 1] };
    }
    return null;
  }

  function recomputeMeasures() {
    const list = [];
    let id = 1;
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
    renderPageTabs();
    renderAll();
  }

  function renderAll() {
    const curPage = getCurPage();
    linesEl.replaceChildren();
    if (curPage) {
      const hs = sortedH(curPage), hMap = new Map(hs.map(h => [h.id, h]));
      for (const h of hs) {
        const el = document.createElement('div');
        el.className = 'gs-line h-line' + (st.selectedLine?.kind === 'h' && st.selectedLine.id === h.id ? ' is-selected' : '');
        el.style.top = (h.y * 100) + '%';
        bindLine(el, 'h', h.id);
        linesEl.append(el);
      }
      for (const vb of sortedVB(curPage)) {
        const el = document.createElement('div');
        el.className = 'gs-line v-bound' + (st.selectedLine?.kind === 'vb' && st.selectedLine.id === vb.id ? ' is-selected' : '');
        el.style.left = (vb.x * 100) + '%';
        bindLine(el, 'vb', vb.id);
        linesEl.append(el);
      }
      for (const vs of curPage.vLines) {
        const t = hMap.get(vs.topId), b = hMap.get(vs.bottomId);
        if (!t || !b) continue;
        const y1 = Math.min(t.y, b.y), y2 = Math.max(t.y, b.y);
        const el = document.createElement('div');
        el.className = 'gs-line v-short' + (st.selectedLine?.kind === 'vs' && st.selectedLine.id === vs.id ? ' is-selected' : '');
        el.style.left = (vs.x * 100) + '%';
        el.style.top = (y1 * 100) + '%';
        el.style.height = ((y2 - y1) * 100) + '%';
        bindLine(el, 'vs', vs.id);
        linesEl.append(el);
      }
    }

    measuresEl.replaceChildren();
    const seqMap = new Map();
    st.timeline.forEach(item => {
      if (!seqMap.has(item.measureId)) seqMap.set(item.measureId, []);
      seqMap.get(item.measureId).push(item.seq);
    });
    const pageMeasures = st.measures.filter(m => m.pageIndex === st.currentPageIndex);
    for (const m of pageMeasures) {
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
      measuresEl.append(box);
    }

    const hCnt = curPage ? curPage.hLines.length : 0;
    const vbCnt = curPage ? curPage.boundLines.length : 0;
    const vsCnt = curPage ? curPage.vLines.length : 0;
    q('[data-gs-linestats]').textContent = `本页 ${hCnt} 横 / ${vbCnt} 边界 / ${vsCnt} 短竖`;
    q('[data-gs-mstats]').textContent = `全曲 ${st.measures.length} 小节（本页 ${pageMeasures.length}）`;
    q('[data-gs-delline]').disabled = !st.selectedLine;
    q('[data-gs-selinfo]').textContent = st.selectedLine
      ? (st.selectedLine.kind === 'h' ? '已选中横线：W/S 上下微调，Delete 删除' : '已选中竖线：A/D 左右微调，Delete 删除')
      : (pageMeasures.length ? `第 ${st.currentPageIndex + 1} 页已生成 ${pageMeasures.length} 个小节（全局 ${pageMeasures[0].id}~${pageMeasures[pageMeasures.length - 1].id}）。` : `第 ${st.currentPageIndex + 1} 页画好至少 2 条横线后自动生成本页小节格子。`);
    renderTimelineList();
  }

  function bindLine(el, kind, id) {
    el.onclick = e => { if (st.step !== 1) return; e.stopPropagation(); st.selectedLine = { kind, id }; renderAll(); };
    el.oncontextmenu = e => { if (st.step !== 1) return; e.preventDefault(); e.stopPropagation(); deleteLine(kind, id); };
  }
  function deleteLine(kind, id) {
    const p = getCurPage();
    if (!p) return;
    if (kind === 'h') { p.hLines = p.hLines.filter(x => x.id !== id); p.vLines = p.vLines.filter(v => v.topId !== id && v.bottomId !== id); }
    else if (kind === 'vb') p.boundLines = p.boundLines.filter(x => x.id !== id);
    else if (kind === 'vs') p.vLines = p.vLines.filter(x => x.id !== id);
    if (st.selectedLine?.kind === kind && st.selectedLine?.id === id) st.selectedLine = null;
    recomputeMeasures();
    setStatus(`已删除第 ${st.currentPageIndex + 1} 页线条`);
  }
  function nudgeLine(delta) {
    const sel = st.selectedLine, p = getCurPage();
    if (!sel || !p) return;
    if (sel.kind === 'h') { const h = p.hLines.find(x => x.id === sel.id); if (h) { h.y = r4(clamp(h.y + delta)); recomputeMeasures(); } }
    else if (sel.kind === 'vb') { const v = p.boundLines.find(x => x.id === sel.id); if (v) { v.x = r4(clamp(v.x + delta)); recomputeMeasures(); } }
    else if (sel.kind === 'vs') { const v = p.vLines.find(x => x.id === sel.id); if (v) { v.x = r4(clamp(v.x + delta)); recomputeMeasures(); } }
  }

  function hideGhosts() { gh.style.display = gvb.style.display = gvs.style.display = 'none'; }
  canvasEl.addEventListener('pointermove', e => {
    if (st.step !== 1 || st.drawMode === 'select' || !getCurPage()) { hideGhosts(); return; }
    const rect = canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = clamp((e.clientX - rect.left) / rect.width), y = clamp((e.clientY - rect.top) / rect.height);
    hideGhosts();
    if (st.drawMode === 'h-line') { gh.style.top = (y * 100) + '%'; gh.style.display = 'block'; }
    else if (st.drawMode === 'v-bound') { gvb.style.left = (x * 100) + '%'; gvb.style.display = 'block'; }
    else if (st.drawMode === 'v-short') {
      const b = bandAtY(y);
      if (b) { gvs.style.left = (x * 100) + '%'; gvs.style.top = (b.top.y * 100) + '%'; gvs.style.height = ((b.bottom.y - b.top.y) * 100) + '%'; gvs.style.display = 'block'; }
    }
  });
  canvasEl.addEventListener('pointerleave', hideGhosts);
  canvasEl.addEventListener('click', e => {
    if (st.step !== 1) return;
    const p = getCurPage();
    if (!p) return;
    if (st.drawMode === 'select') { st.selectedLine = null; renderAll(); return; }
    const rect = canvasEl.getBoundingClientRect();
    const x = r4(clamp((e.clientX - rect.left) / rect.width)), y = r4(clamp((e.clientY - rect.top) / rect.height));
    if (st.drawMode === 'h-line') {
      const id = 'h-' + (st.nextLineId++); p.hLines.push({ id, y }); st.selectedLine = { kind: 'h', id }; recomputeMeasures();
      setStatus(`第 ${st.currentPageIndex + 1} 页已画横线（全曲共 ${st.measures.length} 小节）`);
    } else if (st.drawMode === 'v-bound') {
      const id = 'vb-' + (st.nextLineId++); p.boundLines.push({ id, x }); st.selectedLine = { kind: 'vb', id }; recomputeMeasures();
      setStatus(`第 ${st.currentPageIndex + 1} 页已画边界竖线（全曲共 ${st.measures.length} 小节）`);
    } else if (st.drawMode === 'v-short') {
      const b = bandAtY(y, p);
      if (!b) { setStatus('请先画该行的上下两条横线，再画行内小节短竖线'); return; }
      const id = 'vs-' + (st.nextLineId++); p.vLines.push({ id, topId: b.top.id, bottomId: b.bottom.id, x }); st.selectedLine = { kind: 'vs', id }; recomputeMeasures();
      setStatus(`第 ${st.currentPageIndex + 1} 页第 ${b.row + 1} 行已添加短竖线（全曲共 ${st.measures.length} 小节）`);
    }
  });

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
  function onMeasureClick(m) {
    const t = r3(audio.currentTime || 0);
    if (!st.batchMode) {
      pushUndo();
      st.timeline.push({ seq: st.timeline.length + 1, measureId: m.id, startTime: t, endTime: null });
      syncEnds();
      renderAll();
      setStatus(`已标注 #${st.timeline.length} → 第 ${m.id} 小节（${fmt(t)}）`);
      return;
    }

    // Two-step Batch Mode: NEVER reuse previous manual record as implicit start
    if (!st.batchPending) {
      st.batchNotice = null;
      st.batchPending = { measureId: m.id, startTime: t };
      renderAll();
      setStatus(`【批量第 2 步】已锁定起点：第 ${m.id} 小节 (${fmt(t)})，请到终点小节刚响起时点击终点`);
      return;
    }

    const S = st.batchPending.measureId;
    const T_start = st.batchPending.startTime;
    const E = m.id;
    const T_end = t;

    // Strict validation: E > S and T_end > T_start (keep S locked so user doesn't lose start point!)
    if (E <= S || T_end <= T_start) {
      window.alert('请先让音频播放或快进到终点小节再点击');
      return;
    }

    const step = (T_end - T_start) / (E - S);
    const span = st.measures.filter(x => x.id >= S && x.id <= E).sort((a, b) => a.id - b.id);
    if (!span.length) return;

    pushUndo();
    st.batchPending = null;

    // Seamlessly stitch previous manual record's endTime to T_start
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
    // Endpoint measure E gets provisional endTime = T_end + step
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
    renderAll();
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
      textEl.title = '点击可跳转到该小节起点试听；双击可微调时间数值';
      textEl.onclick = () => {
        const targetM = st.measures.find(x => x.id === it.measureId);
        if (targetM && targetM.pageIndex !== st.currentPageIndex) {
          switchPage(targetM.pageIndex);
        }
        if (Number.isFinite(audio.duration)) {
          audio.currentTime = Math.min(audio.duration, Math.max(0, it.startTime));
          q('[data-gs-seek]').value = audio.currentTime;
          q('[data-gs-clock]').textContent = `${fmt(audio.currentTime)} / ${fmt(audio.duration)}`;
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
      del.onclick = () => { pushUndo(); st.timeline.splice(i, 1); syncEnds(); renderAll(); };

      row.append(seqEl, textEl, del);
      list.append(row);
    });
  }

  function renderPreview(t) {
    if (st.step !== 3 || !st.timeline.length) { sweepEl.hidden = true; return; }
    const norm = GridSweepEngine.normalize({ version: 2, coordinateMode: 'per_page_normalized_0_1', pages: st.pages, measures: st.measures, timeline: st.timeline });
    const cur = GridSweepEngine.stateAt(norm, t, audio.duration);
    if (!cur) { sweepEl.hidden = true; q('[data-gs-now]').textContent = '当前播放小节：—'; return; }
    const targetPage = Number.isInteger(cur.pageIndex) ? cur.pageIndex : 0;
    if (targetPage !== st.currentPageIndex && targetPage >= 0 && targetPage < st.pages.length) {
      st.lastScrolledKey = '';
      switchPage(targetPage, { skipScrollRestore: true });
    }
    sweepEl.style.left = (cur.x1 * 100) + '%';
    sweepEl.style.top = (cur.y1 * 100) + '%';
    sweepEl.style.height = ((cur.y2 - cur.y1) * 100) + '%';
    sweepEl.style.width = (cur.width * 100) + '%';
    sweepEl.hidden = false;
    if (cur.index !== st.activeTlIdx) {
      st.activeTlIdx = cur.index;
      q('[data-gs-now]').textContent = `当前播放：#${cur.seq} · 第 ${targetPage + 1} 页小节 ${cur.measureId}（第 ${cur.row + 1} 行，${fmt(cur.startTime)}—${fmt(cur.endTime)}）`;
    }
    const rowKey = `${targetPage}:${cur.row}`;
    if (rowKey !== st.lastScrolledKey) {
      st.lastScrolledKey = rowKey;
      const h = canvasEl.clientHeight;
      if (h > 0) scrollEl.scrollTo({ top: Math.max(0, canvasEl.offsetTop + cur.y1 * h - scrollEl.clientHeight * 0.30), behavior: 'smooth' });
    }
  }

  function raf() {
    if (st.open && audio.src && Number.isFinite(audio.duration) && audio.duration > 0) {
      const t = audio.currentTime || 0;
      if (st.playing) { q('[data-gs-seek]').value = t; q('[data-gs-clock]').textContent = `${fmt(t)} / ${fmt(audio.duration)}`; }
      if (st.step === 3) {
        renderPreview(t);
      } else if (st.step === 2 && st.playing && !st.batchPending && st.timeline.length && st.pages.length > 1) {
        const norm = GridSweepEngine.normalize({ version: 2, coordinateMode: 'per_page_normalized_0_1', pages: st.pages, measures: st.measures, timeline: st.timeline });
        const cur = GridSweepEngine.stateAt(norm, t, audio.duration);
        if (cur && Number.isInteger(cur.pageIndex) && cur.pageIndex !== st.currentPageIndex && cur.pageIndex >= 0 && cur.pageIndex < st.pages.length) {
          switchPage(cur.pageIndex, { skipScrollRestore: true });
        }
      }
    }
    requestAnimationFrame(raf);
  }
  requestAnimationFrame(raf);

  function switchStep(n) {
    st.step = n;
    dialog.dataset.step = String(n);
    dialog.querySelectorAll('[data-gs-step]').forEach(b => b.classList.toggle('active', Number(b.dataset.gsStep) === n));
    dialog.querySelectorAll('[data-gs-pane]').forEach(p => { p.hidden = Number(p.dataset.gsPane) !== n; });
    if (n !== 1) { hideGhosts(); st.selectedLine = null; }
    if (n !== 2) st.batchPending = null;
    if (n === 3) { st.lastScrolledKey = ''; st.activeTlIdx = -1; renderPreview(audio.currentTime || 0); }
    else sweepEl.hidden = true;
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

  q('[data-gs-delline]').onclick = () => { if (st.selectedLine) deleteLine(st.selectedLine.kind, st.selectedLine.id); };
  q('[data-gs-cleargrid]').onclick = () => {
    const p = getCurPage();
    if (!p) return;
    if (!window.confirm(`确认清空第 ${st.currentPageIndex + 1} 页的全部线条？（不会影响其他页）`)) return;
    p.hLines = []; p.boundLines = []; p.vLines = []; st.selectedLine = null; recomputeMeasures();
    setStatus(`已清空第 ${st.currentPageIndex + 1} 页线条`);
  };
  q('[data-gs-batch]').onchange = e => {
    st.batchMode = e.target.checked;
    st.batchPending = null;
    st.batchNotice = null;
    q('[data-gs-markhint]').innerHTML = st.batchMode
      ? '批量模式开启：严格按上方提示<strong>先点起点 → 播放到终点刚响起时再点终点</strong>，不会自动拿上一条手动记录当起点。'
      : '当前为<strong>手动逐格标注</strong>：播放音频时点击对应小节即记录起点（支持反复多次点击）。';
    renderAll();
  };
  q('[data-gs-lastend]').onclick = () => {
    if (!st.timeline.length) return;
    const last = st.timeline[st.timeline.length - 1], t = r3(audio.currentTime || 0);
    if (t <= last.startTime) { setStatus('结束时间必须大于最后一条起点时间'); return; }
    pushUndo(); last.endTime = t; renderAll(); setStatus(`已记录末尾结束时间：${fmt(t)}`);
  };
  q('[data-gs-undo]').onclick = () => {
    if (!st.undoStack.length) return;
    st.timeline = st.undoStack.pop();
    st.batchPending = null;
    st.batchNotice = null;
    renderAll();
    setStatus('已撤销上一步标注');
  };
  q('[data-gs-cleartl]').onclick = () => {
    if (!window.confirm('确认清空全部时间标注？')) return;
    pushUndo(); st.timeline = []; st.batchPending = null; st.batchNotice = null; renderAll();
  };
  q('[data-gs-fromstart]').onclick = () => {
    const firstT = st.timeline.length ? Math.max(0, st.timeline[0].startTime - 0.5) : 0;
    if (st.timeline.length) {
      const firstM = st.measures.find(x => x.id === st.timeline[0].measureId);
      if (firstM && firstM.pageIndex !== st.currentPageIndex) switchPage(firstM.pageIndex, { skipScrollRestore: true });
    }
    audio.currentTime = firstT; st.lastScrolledKey = ''; audio.play().catch(() => {});
  };

  audio.preservesPitch = true;
  audio.onloadedmetadata = () => {
    q('[data-gs-seek]').max = audio.duration || 1;
    q('[data-gs-seek]').disabled = q('[data-gs-play]').disabled = q('[data-gs-back]').disabled = q('[data-gs-fwd]').disabled = false;
    q('[data-gs-clock]').textContent = `${fmt(0)} / ${fmt(audio.duration)}`;
  };
  audio.onplay = () => { st.playing = true; q('[data-gs-play]').textContent = 'Ⅱ 暂停 (Space)'; };
  audio.onpause = audio.onended = () => { st.playing = false; q('[data-gs-play]').textContent = '▶ 播放 (Space)'; };
  const togglePlay = () => { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); };
  const jump = d => { if (!Number.isFinite(audio.duration)) return; audio.currentTime = Math.max(0, Math.min(audio.duration, (audio.currentTime || 0) + d)); q('[data-gs-seek]').value = audio.currentTime; q('[data-gs-clock]').textContent = `${fmt(audio.currentTime)} / ${fmt(audio.duration)}`; if (st.step === 3) renderPreview(audio.currentTime); };
  q('[data-gs-play]').onclick = togglePlay;
  q('[data-gs-back]').onclick = () => jump(-2);
  q('[data-gs-fwd]').onclick = () => jump(3);
  q('[data-gs-seek]').oninput = e => { audio.currentTime = Number(e.target.value); q('[data-gs-clock]').textContent = `${fmt(audio.currentTime)} / ${fmt(audio.duration || 0)}`; if (st.step === 3) renderPreview(audio.currentTime); };
  dialog.querySelectorAll('[data-gs-speed]').forEach(b => {
    b.onclick = () => {
      const rate = Number(b.dataset.gsSpeed);
      audio.preservesPitch = true; audio.playbackRate = rate;
      dialog.querySelectorAll('[data-gs-speed]').forEach(x => x.classList.toggle('speed-on', x === b));
    };
  });
  q('[data-gs-track]').onchange = e => {
    const t = audio.currentTime || 0, wasPlaying = !audio.paused;
    const map = { vocals: 'vocals.m4a', accompaniment: 'accompaniment.m4a', reference: st.song?.id === 'builtin' ? 'mv-reference.m4a' : 'reference.m4a' };
    audio.src = st.base + (map[e.target.value] || 'vocals.m4a');
    audio.load();
    audio.addEventListener('loadedmetadata', () => { audio.currentTime = Math.min(t, audio.duration || t); if (wasPlaying) audio.play().catch(() => {}); }, { once: true });
  };

  function buildPayload() {
    return {
      version: 2,
      coordinateMode: 'per_page_normalized_0_1',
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
  }

  async function importJsonFile(file) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      applyLoadedGridData(data);
      st.undoStack = [];
      renderPageTabs();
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

  q('[data-gs-save]').onclick = async () => {
    if (!st.song) return;
    if (!st.measures.length || !st.timeline.length) { setStatus('请先完成步骤 1 切分小节并至少标注 1 条时间记录'); return; }
    const btn = q('[data-gs-save]');
    btn.disabled = true; btn.textContent = '正在保存并同步…';
    try {
      const payload = { id: st.song.id, ...buildPayload() };
      const r = await fetch('/api/admin/grid-timeline', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || '保存失败');
      setStatus(`保存成功（${data.measureCount} 小节），正在自动同步公开课堂！`);
      if (typeof status === 'function') status('网格跟谱已保存，正在自动同步学生端');
      if (typeof songGridCache !== 'undefined') songGridCache.clear();
      if (typeof refreshLibrary === 'function') await refreshLibrary();
      if (typeof selectedSong !== 'undefined' && selectedSong && selectedSong.id === st.song.id && typeof loadSong === 'function') {
        const updatedSong = (typeof librarySongs !== 'undefined' && librarySongs.find(s => s.id === st.song.id)) || { ...st.song, gridTimelineRevision: data.revision };
        await loadSong(updatedSong);
      }
      closeStudio();
    } catch (e) {
      setStatus('保存失败：' + e.message);
    } finally {
      btn.disabled = false; btn.textContent = '保存并同步公开课堂';
    }
  };

  function closeStudio() {
    audio.pause();
    st.open = false;
    dialog.close();
  }
  q('[data-gs-close]').onclick = closeStudio;
  dialog.addEventListener('close', () => { audio.pause(); st.open = false; });

  // Intercept dialog native 'cancel' (Esc key) when batchPending is active so Esc cancels batch step 2 instead of closing dialog!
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
      else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); deleteLine(st.selectedLine.kind, st.selectedLine.id); }
    }
  });

  window.openGridStudio = async function (song) {
    if (!song || typeof ownerAccess === 'undefined' || !ownerAccess) return;
    if (typeof pause === 'function') pause();
    st.song = song;
    st.base = song.base || `library/${song.id}/`;
    q('[data-gs-title]').textContent = '制作跟谱 · ' + song.title;
    st.pages = []; st.currentPageIndex = 0; st.measures = []; st.timeline = []; st.undoStack = [];
    st.selectedLine = null; st.batchPending = null; st.batchNotice = null; st.batchMode = false; q('[data-gs-batch]').checked = false;
    st.lastScrolledKey = '';

    // Fetch existing grid-timeline.json and score-map.json for page list
    let existing = null, smap = null;
    try { const r = await fetch(st.base + 'grid-timeline.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) existing = await r.json(); } catch {}
    try { const r = await fetch(st.base + 'score-map.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) smap = await r.json(); } catch {}
    const pageNames = (existing?.images?.length ? existing.images : null)
      || (smap?.pages?.length ? smap.pages : null)
      || (song.id === 'builtin' ? ['score-1.jpg', 'score-2.jpg'] : ['page-1.jpg']);
    const revSuffix = song.mediaRevision ? '?v=' + encodeURIComponent(song.mediaRevision) : '';
    st.pages = pageNames.map((name, idx) => createPageObj(idx, name, st.base + name + revSuffix));

    q('[data-gs-track]').value = 'vocals';
    audio.src = st.base + 'vocals.m4a' + revSuffix;
    audio.load();

    if (existing) {
      applyLoadedGridData(existing);
      setStatus(`已载入现有网格跟谱（共 ${st.pages.length} 页 / ${st.measures.length} 小节 / ${st.timeline.length} 条时间）`);
    } else {
      setStatus(`已载入 ${st.pages.length} 页原谱与导唱，可切换顶部页码独立画线切分小节`);
    }

    st.open = true;
    st.zoom = 1;
    panelEl.style.width = st.panelWidth + 'px';
    dialog.showModal();
    switchPage(0);
    requestAnimationFrame(() => {
      st.baseWidth = Math.min(920, Math.max(360, scrollEl.clientWidth - 48));
      applyZoom(1);
    });
    switchStep(1);
  };
})();
