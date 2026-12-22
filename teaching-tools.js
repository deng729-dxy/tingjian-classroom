'use strict';
// 听见课堂 · 教学增强工具（A-B句段循环、教师板书批注、单曲直达二维码、当前行放大跟随）
(function () {
  const PUBLIC_BASE = 'https://deng729-dxy.github.io/tingjian-classroom/';

  // ---------- 1. Minimal Standard QR Code Generator (Byte Mode, ECC-L, Version 1-6) ----------
  const QR = (function () {
    const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
    for (let i = 0, x = 1; i < 255; i++) {
      EXP[i] = x; LOG[x] = i;
      x <<= 1; if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
    const mul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;
    function rsPoly(ecLen) {
      let p = [1];
      for (let i = 0; i < ecLen; i++) {
        const next = new Array(p.length + 1).fill(0);
        for (let j = 0; j < p.length; j++) {
          next[j] ^= p[j];
          next[j + 1] ^= mul(p[j], EXP[i]);
        }
        p = next;
      }
      return p;
    }
    function rsEncode(data, ecLen) {
      const poly = rsPoly(ecLen);
      const out = new Uint8Array(data.length + ecLen);
      out.set(data);
      for (let i = 0; i < data.length; i++) {
        const coef = out[i];
        if (coef !== 0) {
          for (let j = 1; j < poly.length; j++) out[i + j] ^= mul(poly[j], coef);
        }
      }
      return out.slice(data.length);
    }
    // Version specs for ECC-L: [ver, size, dataCodewords, ecCodewords, blocks, alignPositions]
    const SPECS = [
      [1, 21, 19, 7, 1, []],
      [2, 25, 34, 10, 1, [6, 18]],
      [3, 29, 55, 15, 1, [6, 22]],
      [4, 33, 80, 20, 1, [6, 26]],
      [5, 37, 108, 26, 1, [6, 30]],
      [6, 41, 136, 18, 2, [6, 34]],
      [7, 45, 156, 20, 2, [6, 22, 38]]
    ];
    function encode(text) {
      const bytes = Array.from(new TextEncoder().encode(text));
      const spec = SPECS.find(s => s[2] - 2 >= bytes.length) || SPECS[SPECS.length - 1];
      const [ver, size, totalData, ecPerBlock, blocks, aligns] = spec;
      const bits = [];
      const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
      push(0b0100, 4);
      push(bytes.length, 8);
      for (const b of bytes) push(b, 8);
      push(0, Math.min(4, totalData * 8 - bits.length));
      while (bits.length % 8) bits.push(0);
      const data = [];
      for (let i = 0; i < bits.length; i += 8) {
        let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
        data.push(v);
      }
      for (let pad = 0; data.length < totalData; pad++) data.push(pad % 2 ? 0x11 : 0xec);
      const blockSize = Math.floor(totalData / blocks);
      const dBlocks = [], eBlocks = [];
      for (let b = 0; b < blocks; b++) {
        const chunk = data.slice(b * blockSize, (b + 1) * blockSize);
        dBlocks.push(chunk);
        eBlocks.push(Array.from(rsEncode(chunk, ecPerBlock)));
      }
      const codewords = [];
      for (let i = 0; i < blockSize; i++) for (let b = 0; b < blocks; b++) codewords.push(dBlocks[b][i]);
      for (let i = 0; i < ecPerBlock; i++) for (let b = 0; b < blocks; b++) codewords.push(eBlocks[b][i]);

      const grid = Array.from({ length: size }, () => new Int8Array(size)); // 0 empty, 1 dark, -1 light
      const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
      const set = (r, c, dark) => {
        if (r < 0 || c < 0 || r >= size || c >= size) return;
        grid[r][c] = dark ? 1 : -1; isFunc[r][c] = 1;
      };
      const finder = (r0, c0) => {
        for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
          const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          const dark = inBox && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          set(r0 + r, c0 + c, dark);
        }
      };
      finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
      for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
      for (const r of aligns) for (const c of aligns) {
        if (isFunc[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
          set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
      set(4 * ver + 9, 8, true);
      // Reserve format info areas
      for (let i = 0; i < 9; i++) { if (!isFunc[8][i]) isFunc[8][i] = 1; if (!isFunc[i][8]) isFunc[i][8] = 1; }
      for (let i = 0; i < 8; i++) { isFunc[8][size - 1 - i] = 1; isFunc[size - 1 - i][8] = 1; }
      if (ver >= 7) {
        let rem = ver;
        for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
        const vBits = (ver << 12) | rem;
        for (let i = 0; i < 18; i++) {
          const bit = ((vBits >> i) & 1) === 1;
          const a = size - 11 + (i % 3), b = Math.floor(i / 3);
          set(a, b, bit); set(b, a, bit);
        }
      }
      // Place data bits with mask 0 ((r + c) % 2 === 0)
      let bitIdx = 0;
      const totalBits = codewords.length * 8;
      for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let vert = 0; vert < size; vert++) {
          const r = ((right + 1) & 2) ? vert : size - 1 - vert;
          for (let j = 0; j < 2; j++) {
            const c = right - j;
            if (isFunc[r][c]) continue;
            let bit = 0;
            if (bitIdx < totalBits) bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
            if ((r + c) % 2 === 0) bit ^= 1;
            grid[r][c] = bit ? 1 : -1;
          }
        }
      }
      // Write format info for ECC-L (01) + Mask 0 (000) -> 01000 -> BCH = 0x77c4
      const fmt = 0x77c4;
      for (let i = 0; i <= 5; i++) set(8, i, ((fmt >> (14 - i)) & 1) === 1);
      set(8, 7, ((fmt >> 8) & 1) === 1); set(8, 8, ((fmt >> 7) & 1) === 1); set(7, 8, ((fmt >> 6) & 1) === 1);
      for (let i = 9; i < 15; i++) set(14 - i, 8, ((fmt >> (14 - i)) & 1) === 1);
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, ((fmt >> i) & 1) === 1);
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, ((fmt >> i) & 1) === 1);
      return grid;
    }
    function drawToCanvas(canvas, text, scale = 6) {
      const grid = encode(text);
      const pad = 4, n = grid.length;
      canvas.width = canvas.height = (n + pad * 2) * scale;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#133830';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (grid[r][c] === 1) ctx.fillRect((c + pad) * scale, (r + pad) * scale, scale, scale);
        }
      }
    }
    return { drawToCanvas };
  })();

  // ---------- 2. A-B Phrase Loop ----------
  const abBtn = document.getElementById('abLoopBtn');
  let abState = 'off'; // 'off' | 'pickA' | 'pickB' | 'active'
  let loopA = null, loopB = null, lastLoopJump = 0;

  function clearABMarkers() {
    document.querySelectorAll('.ab-marker').forEach(el => el.remove());
  }
  function paintABMarker(note, letter) {
    const page = document.querySelector(`[data-page="${note.page}"]`);
    if (!page) return;
    const pin = document.createElement('div');
    pin.className = 'ab-marker' + (letter === 'B' ? ' is-b' : '');
    pin.dataset.letter = letter;
    pin.style.left = (note.x * 100) + '%';
    pin.style.top = (Math.max(0, (note.followY ?? note.y) - 0.006) * 100) + '%';
    pin.style.height = (((note.followH ?? note.h) + 0.012) * 100) + '%';
    page.append(pin);
  }
  function resetABLoop(silent) {
    abState = 'off'; loopA = null; loopB = null;
    clearABMarkers();
    if (abBtn) {
      abBtn.setAttribute('aria-pressed', 'false');
      abBtn.textContent = 'A-B 循环';
      abBtn.classList.remove('is-picking', 'is-active');
    }
    if (!silent && typeof status === 'function') status('');
  }
  if (abBtn) {
    abBtn.onclick = () => {
      if (abState !== 'off') { resetABLoop(false); return; }
      if (!events || !events.length) {
        if (typeof status === 'function') status('当前曲目暂无可选音符');
        return;
      }
      abState = 'pickA';
      abBtn.setAttribute('aria-pressed', 'true');
      abBtn.classList.add('is-picking');
      abBtn.textContent = '点选起点 A';
      if (typeof status === 'function') status('请在简谱上点击循环起点音符 A');
    };
  }
  window.tjResetABLoop = () => resetABLoop(true);
  window.tjHandleNoteClick = function (note) {
    if (abState === 'pickA') {
      loopA = note;
      clearABMarkers();
      paintABMarker(loopA, 'A');
      abState = 'pickB';
      if (abBtn) abBtn.textContent = '点选终点 B';
      if (typeof status === 'function') status(`已设起点 A（${clock(loopA.start)}），请点击终点音符 B`);
      return true;
    }
    if (abState === 'pickB') {
      if (note.end <= loopA.start + 0.15) {
        const tmp = loopA; loopA = note; loopB = tmp;
      } else {
        loopB = note;
      }
      clearABMarkers();
      paintABMarker(loopA, 'A');
      paintABMarker(loopB, 'B');
      abState = 'active';
      if (abBtn) {
        abBtn.classList.remove('is-picking');
        abBtn.classList.add('is-active');
        abBtn.textContent = `取消循环 ${clock(loopA.start)}-${clock(loopB.end)}`;
      }
      if (typeof status === 'function') status(`已开启 A-B 循环（${clock(loopA.start)} — ${clock(loopB.end)}）`);
      if (typeof seek === 'function' && duration) {
        seekResume = true;
        seek(loopA.start);
      }
      return true;
    }
    return false;
  };
  window.tjCheckABLoop = function (t) {
    if (abState !== 'active' || !loopA || !loopB || !playing || seekController.busy) return;
    const now = Date.now();
    if (t >= loopB.end - 0.04 && now - lastLoopJump > 350) {
      lastLoopJump = now;
      seekResume = true;
      seek(loopA.start);
    }
  };

  // ---------- 3. Zoom-Follow Mode ("当前行放大跟随") ----------
  const zoomBtn = document.getElementById('zoomFollowBtn');
  let zoomFollow = false;
  if (zoomBtn) {
    zoomBtn.onclick = () => {
      zoomFollow = !zoomFollow;
      document.body.classList.toggle('zoom-follow-mode', zoomFollow);
      zoomBtn.setAttribute('aria-pressed', String(zoomFollow));
      zoomBtn.classList.toggle('is-active', zoomFollow);
      if (zoomFollow && typeof renderFollow === 'function') {
        lastFollowLine = '';
        renderFollow(audios[0].currentTime || 0);
      }
    };
  }
  window.tjIsZoomFollow = () => zoomFollow;

  // ---------- 4. Single-Song Share Dialog + Offline QR Code ----------
  const shareBtn = document.getElementById('shareSongBtn');
  const shareDialog = document.createElement('dialog');
  shareDialog.className = 'import-dialog share-dialog';
  shareDialog.innerHTML = `
    <button class="close-dialog" type="button" aria-label="关闭">×</button>
    <h2>分享这首歌给学生</h2>
    <p class="share-song-name"></p>
    <div class="qr-box"><canvas id="shareQrCanvas"></canvas></div>
    <p class="share-tip">学生微信扫一扫，或点击链接即可直接进入这首歌练唱（只读模式，不可修改）</p>
    <div class="share-link-row">
      <input id="shareLinkInput" type="text" readonly>
      <button id="copyShareLink" type="button">复制链接</button>
    </div>
  `;
  document.body.append(shareDialog);
  shareDialog.querySelector('.close-dialog').onclick = () => shareDialog.close();
  shareDialog.querySelector('#copyShareLink').onclick = async () => {
    const input = shareDialog.querySelector('#shareLinkInput');
    try {
      await navigator.clipboard.writeText(input.value);
      shareDialog.querySelector('#copyShareLink').textContent = '已复制 ✓';
    } catch {
      input.select(); document.execCommand('copy');
      shareDialog.querySelector('#copyShareLink').textContent = '已复制 ✓';
    }
    setTimeout(() => { shareDialog.querySelector('#copyShareLink').textContent = '复制链接'; }, 1800);
  };
  if (shareBtn) {
    shareBtn.onclick = () => {
      const song = typeof selectedSong !== 'undefined' && selectedSong ? selectedSong : null;
      const isPublic = !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(location.hostname);
      const base = isPublic ? (location.origin + location.pathname) : PUBLIC_BASE;
      const url = song && song.id && song.id !== 'builtin' ? `${base}?song=${encodeURIComponent(song.id)}` : base;
      shareDialog.querySelector('.share-song-name').textContent = song ? `当前曲目：${song.title}` : '听见声乐课堂';
      shareDialog.querySelector('#shareLinkInput').value = url;
      QR.drawToCanvas(shareDialog.querySelector('#shareQrCanvas'), url, 6);
      shareDialog.showModal();
    };
  }

  // ---------- 5. Teacher Score Annotations ("V" Breath Mark & Singing Tips) ----------
  let currentAnnotations = [];
  let annotateMode = false;
  let annotateKind = 'breath'; // 'breath' | 'note'
  const annotateBtn = document.createElement('button');
  annotateBtn.id = 'annotateBtn';
  annotateBtn.type = 'button';
  annotateBtn.className = 'btn-secondary teacher-only';
  annotateBtn.textContent = '板书批注';
  annotateBtn.hidden = true;
  document.querySelector('.header-actions')?.prepend(annotateBtn);

  const annBar = document.createElement('div');
  annBar.className = 'annotation-toolbar teacher-only';
  annBar.hidden = true;
  annBar.innerHTML = `
    <strong>板书批注模式：</strong>
    <button type="button" data-ann-kind="breath" aria-pressed="true">放 V 换气记号</button>
    <button type="button" data-ann-kind="note" aria-pressed="false">放文字提示</button>
    <span class="ann-hint">点击谱面任意位置添加 · 拖动已有批注可调整位置 · 点击已有批注可删除（自动同步学生端）</span>
    <button type="button" data-ann-done>完成</button>
  `;
  document.getElementById('scores')?.before(annBar);

  const canEdit = () => window.IS_TEACHER_MODE === true && typeof ownerAccess !== 'undefined' && ownerAccess;

  function setAnnotateMode(on) {
    if (on && window.IS_TEACHER_MODE !== true) on = false;
    annotateMode = !!on;
    document.body.classList.toggle('annotating-score', annotateMode);
    annBar.hidden = !annotateMode;
    annotateBtn.classList.toggle('is-active', annotateMode);
    annotateBtn.setAttribute('aria-pressed', String(annotateMode));
  }
  annotateBtn.onclick = () => { if (canEdit()) setAnnotateMode(!annotateMode); };
  annBar.querySelector('[data-ann-done]').onclick = () => setAnnotateMode(false);
  annBar.querySelectorAll('[data-ann-kind]').forEach(btn => {
    btn.onclick = () => {
      if (!canEdit()) return;
      annotateKind = btn.dataset.annKind;
      annBar.querySelectorAll('[data-ann-kind]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    };
  });

  async function saveAnnotations() {
    if (!canEdit() || !selectedSong) return;
    try {
      const r = await fetch('/api/admin/annotations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selectedSong.id, items: currentAnnotations })
      });
      if (!r.ok) throw Error((await r.json()).error || '保存失败');
      if (typeof status === 'function') status('板书批注已保存，正在自动同步学生端');
    } catch (e) {
      if (typeof status === 'function') status('批注保存失败：' + e.message);
    }
  }

  let suppressNextScoreClick = false;
  let activeDragCleanup = null;

  function findPageAtPoint(clientX, clientY, fallbackPageEl) {
    const pages = document.querySelectorAll('#scores .page');
    for (const pg of pages) {
      const r = pg.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return pg;
      }
    }
    return fallbackPageEl;
  }

  function calcMarkPercent(pageEl, centerX, centerY) {
    const target = pageEl.querySelector('img') || pageEl;
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0.01, Math.min(0.99, (centerX - rect.left) / rect.width)),
      y: Math.max(0.01, Math.min(0.99, (centerY - rect.top) / rect.height))
    };
  }

  function updateAnnotationScale() {
    const scoresEl = document.getElementById('scores');
    let firstScale = null;
    document.querySelectorAll('#scores .page').forEach(pageEl => {
      const img = pageEl.querySelector('img');
      if (img && !img.dataset.annoScaleBound) {
        img.dataset.annoScaleBound = '1';
        img.addEventListener('load', updateAnnotationScale, { passive: true });
      }
      const target = img || pageEl;
      const pageWidth = target.getBoundingClientRect().width || pageEl.clientWidth;
      if (pageWidth > 0) {
        const scale = Math.min(1, pageWidth / 900);
        pageEl.style.setProperty('--anno-scale', scale.toFixed(4));
        if (firstScale === null) firstScale = scale;
      }
    });
    if (scoresEl && firstScale !== null) {
      scoresEl.style.setProperty('--anno-scale', firstScale.toFixed(4));
    }
  }

  function renderAnnotations() {
    if (activeDragCleanup) activeDragCleanup();
    document.querySelectorAll('.annotation-layer').forEach(el => el.remove());
    document.querySelectorAll('#scores .page').forEach(pageEl => {
      const pageNum = Number(pageEl.dataset.page);
      if (!pageNum) return;
      const layer = document.createElement('div');
      layer.className = 'annotation-layer';
      currentAnnotations.filter(a => a.page === pageNum).forEach(item => {
        const mark = document.createElement('button');
        mark.type = 'button';
        mark.className = item.kind === 'breath' ? 'ann-mark ann-breath' : 'ann-mark ann-note';
        mark.style.left = (item.x * 100) + '%';
        mark.style.top = (item.y * 100) + '%';
        mark.textContent = item.kind === 'breath' ? 'V' : item.text;
        mark.title = item.kind === 'breath' ? '换气记号' : item.text;
        let justDragged = false;
        mark.addEventListener('pointerdown', e => {
          if (!annotateMode || !canEdit()) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          if (activeDragCleanup) activeDragCleanup();

          const pointerId = e.pointerId;
          const startClientX = e.clientX;
          const startClientY = e.clientY;
          const mRect = mark.getBoundingClientRect();
          const grabOffsetX = e.clientX - (mRect.left + mRect.width / 2);
          const grabOffsetY = e.clientY - (mRect.top + mRect.height / 2);
          let moved = false;

          const onMove = ev => {
            if (ev.pointerId !== pointerId) return;
            const dx = ev.clientX - startClientX;
            const dy = ev.clientY - startClientY;
            if (!moved && Math.hypot(dx, dy) > 3) {
              moved = true;
              mark.classList.add('is-dragging');
            }
            if (!moved) return;
            ev.preventDefault();
            const targetPage = findPageAtPoint(ev.clientX, ev.clientY, pageEl);
            if (targetPage !== mark.closest('.page')) {
              const targetLayer = targetPage.querySelector('.annotation-layer');
              if (targetLayer) targetLayer.append(mark);
            }
            const pos = calcMarkPercent(targetPage, ev.clientX - grabOffsetX, ev.clientY - grabOffsetY);
            if (pos) {
              mark.style.left = (pos.x * 100) + '%';
              mark.style.top = (pos.y * 100) + '%';
            }
          };

          const cleanup = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
            mark.classList.remove('is-dragging');
            if (activeDragCleanup === cleanup) activeDragCleanup = null;
          };

          const onUp = ev => {
            if (ev.pointerId !== pointerId) return;
            ev.stopPropagation();
            cleanup();
            if (!moved) return;
            justDragged = true;
            suppressNextScoreClick = true;
            setTimeout(() => { suppressNextScoreClick = false; }, 100);
            const targetPage = findPageAtPoint(ev.clientX, ev.clientY, pageEl);
            const targetPageNum = Number(targetPage.dataset.page) || pageNum;
            const pos = calcMarkPercent(targetPage, ev.clientX - grabOffsetX, ev.clientY - grabOffsetY);
            if (pos) {
              item.page = targetPageNum;
              item.x = pos.x;
              item.y = pos.y;
            }
            renderAnnotations();
            saveAnnotations();
          };

          const onCancel = ev => {
            if (ev.pointerId !== pointerId) return;
            cleanup();
            if (moved) renderAnnotations();
          };

          activeDragCleanup = cleanup;
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onCancel);
        });
        mark.addEventListener('contextmenu', e => {
          if (window.IS_TEACHER_MODE !== true) { e.preventDefault(); e.stopPropagation(); }
        });
        mark.onclick = e => {
          e.stopPropagation();
          if (justDragged) { justDragged = false; return; }
          if (!annotateMode || !canEdit()) return;
          currentAnnotations = currentAnnotations.filter(a => a.id !== item.id);
          renderAnnotations();
          saveAnnotations();
        };
        layer.append(mark);
      });
      pageEl.append(layer);
    });
    updateAnnotationScale();
  }

  window.addEventListener('resize', updateAnnotationScale, { passive: true });
  window.addEventListener('tj-layout-change', updateAnnotationScale);

  document.getElementById('scores')?.addEventListener('click', e => {
    if (suppressNextScoreClick) { suppressNextScoreClick = false; return; }
    if (!annotateMode || !canEdit()) return;
    const pageEl = e.target.closest('.page');
    if (!pageEl) return;
    const pageNum = Number(pageEl.dataset.page);
    if (!pageNum) return;
    const rect = (pageEl.querySelector('img') || pageEl).getBoundingClientRect();
    const x = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.01, Math.min(0.99, (e.clientY - rect.top) / rect.height));
    let text = 'V';
    if (annotateKind === 'note') {
      const input = window.prompt('输入简短演唱提示（最多20字，如：这里吸气 / 轻声收尾）', '');
      if (!input || !input.trim()) return;
      text = input.trim().slice(0, 20);
    }
    currentAnnotations.push({ id: 'ann-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), page: pageNum, x, y, kind: annotateKind, text });
    renderAnnotations();
    saveAnnotations();
  });

  window.tjSyncTeacherTools = function (isOwner) {
    if (window.IS_TEACHER_MODE !== true) isOwner = false;
    annotateBtn.hidden = !isOwner;
    routeCardBtn.hidden = true;
    if (!isOwner) setAnnotateMode(false);
  };

  // ---------- 6. Teacher "5-Second Lyric Route Confirmation Card" ----------
  let activeScoreMap = null;
  const routeCardBtn = document.createElement('button');
  routeCardBtn.id = 'routeCardBtn';
  routeCardBtn.type = 'button';
  routeCardBtn.className = 'btn-secondary teacher-only';
  routeCardBtn.textContent = '歌词路线';
  routeCardBtn.hidden = true;
  document.querySelector('.header-actions')?.prepend(routeCardBtn);

  const routeDialog = document.createElement('dialog');
  routeDialog.className = 'import-dialog route-card-dialog';
  routeDialog.innerHTML = `
    <button class="close-dialog" type="button" aria-label="关闭">×</button>
    <h2>歌词演唱路线确认卡</h2>
    <p class="route-card-tip">按演唱顺序列出每一行中文歌词。若反复跳错行或漏了某段，可直接调整行号/顺序后点击「按此路线重算扫色」。</p>
    <div class="route-plan-list"></div>
    <div class="route-card-footer">
      <button type="button" data-route-add>＋ 插入一行</button>
      <button type="button" data-route-auto>恢复全自动识别</button>
      <button type="button" data-route-apply class="route-apply-btn">按此路线重算扫色</button>
    </div>
  `;
  document.body.append(routeDialog);
  routeDialog.querySelector('.close-dialog').onclick = () => routeDialog.close();

  function inferCatalogAndPlan(map) {
    if (!map) return { catalog: [], plan: [] };
    let catalog = Array.isArray(map.staffCatalog) && map.staffCatalog.length ? map.staffCatalog.slice() : [];
    if (!catalog.length && Array.isArray(map.regions)) {
      const seen = new Map();
      for (const r of map.regions) {
        if (r.holding) continue;
        const key = `${r.page}:${r.row}`;
        if (!seen.has(key)) seen.set(key, { page: r.page, row: r.row, y: r.y, count: 0 });
        seen.get(key).count++;
      }
      const ocr = Array.isArray(map.ocrRows) ? map.ocrRows : [];
      catalog = [...seen.values()].sort((a, b) => a.page - b.page || a.row - b.row).map(st => {
        const lyrics = ocr
          .filter(o => o.page === st.page && o.y > st.y + 0.005 && o.y < st.y + 0.09)
          .sort((a, b) => a.x - b.x)
          .map(o => (o.text || '').replace(/[^\u4e00-\u9fff]/g, ''))
          .filter(Boolean)
          .join('');
        return { page: st.page, row: st.row, lyric: lyrics || '（伴奏 / 音符行）', noteCount: st.count, hasLyric: !!lyrics };
      });
    }
    let plan = Array.isArray(map.routePlan) && map.routePlan.length ? map.routePlan.map(x => ({ ...x })) : [];
    if (!plan.length && Array.isArray(map.regions)) {
      const lmap = new Map(catalog.map(c => [`${c.page}:${c.row}`, c.lyric]));
      for (const r of map.regions) {
        if (r.holding) {
          if ((r.text || '').includes('省略间奏') && r.end - r.start >= 3) {
            plan.push({ kind: 'interlude', page: r.page, row: r.row, start: r.start, end: r.end, lyric: `省略间奏 · 停留等待（${Math.round(r.end - r.start)}秒）` });
          }
          continue;
        }
        const last = plan[plan.length - 1];
        if (last && last.kind === 'staff' && last.page === r.page && last.row === r.row && r.start - last.end < 5) {
          last.end = r.end;
        } else {
          plan.push({ kind: 'staff', page: r.page, row: r.row, start: r.start, end: r.end, lyric: lmap.get(`${r.page}:${r.row}`) || '（伴奏 / 音符行）' });
        }
      }
    }
    return { catalog, plan };
  }

  let draftCatalog = [], draftPlan = [];
  function renderRoutePlanEditor() {
    const list = routeDialog.querySelector('.route-plan-list');
    list.replaceChildren();
    if (!draftPlan.length) {
      const p = document.createElement('p');
      p.textContent = '当前曲目暂无可编辑的歌词路线。';
      list.append(p);
      return;
    }
    draftPlan.forEach((step, idx) => {
      const item = document.createElement('div');
      item.className = 'route-step-row' + (step.kind === 'interlude' ? ' is-interlude' : '');
      if (step.kind === 'interlude') {
        const badge = document.createElement('span');
        badge.className = 'route-interlude-text';
        badge.textContent = `── ${step.lyric || '省略间奏 · 停留等待'} ──`;
        item.append(badge);
      } else {
        const num = document.createElement('span');
        num.className = 'route-step-num';
        num.textContent = `#${idx + 1}`;
        const timeTag = document.createElement('button');
        timeTag.type = 'button';
        timeTag.className = 'route-time-btn';
        timeTag.textContent = Number.isFinite(step.start) ? `▶ ${clock(step.start)}` : '待对齐';
        timeTag.disabled = !Number.isFinite(step.start);
        timeTag.onclick = () => { if (Number.isFinite(step.start) && typeof seek === 'function') seek(step.start); };
        const sel = document.createElement('select');
        sel.className = 'route-staff-select';
        draftCatalog.forEach(c => {
          const shortLyric = (c.lyric || '').slice(0, 18);
          const opt = new Option(`第${c.page}页第${c.row + 1}行 · ${shortLyric}`, `${c.page}:${c.row}`);
          sel.add(opt);
        });
        sel.value = `${step.page}:${step.row}`;
        sel.onchange = () => {
          const [pg, rw] = sel.value.split(':').map(Number);
          const found = draftCatalog.find(c => c.page === pg && c.row === rw);
          step.page = pg; step.row = rw;
          if (found) step.lyric = found.lyric;
        };
        const ops = document.createElement('span');
        ops.className = 'route-step-ops';
        const up = document.createElement('button'); up.type = 'button'; up.textContent = '↑'; up.disabled = idx === 0;
        up.onclick = () => { [draftPlan[idx - 1], draftPlan[idx]] = [draftPlan[idx], draftPlan[idx - 1]]; renderRoutePlanEditor(); };
        const dn = document.createElement('button'); dn.type = 'button'; dn.textContent = '↓'; dn.disabled = idx === draftPlan.length - 1;
        dn.onclick = () => { [draftPlan[idx + 1], draftPlan[idx]] = [draftPlan[idx], draftPlan[idx + 1]]; renderRoutePlanEditor(); };
        const del = document.createElement('button'); del.type = 'button'; del.textContent = '×'; del.title = '删除此行';
        del.onclick = () => { draftPlan.splice(idx, 1); renderRoutePlanEditor(); };
        ops.append(up, dn, del);
        item.append(num, timeTag, sel, ops);
      }
      list.append(item);
    });
  }

  routeDialog.querySelector('[data-route-add]').onclick = () => {
    const first = draftCatalog[0];
    if (!first) return;
    draftPlan.push({ kind: 'staff', page: first.page, row: first.row, lyric: first.lyric });
    renderRoutePlanEditor();
  };

  async function submitRoutePlan(customPlan) {
    if (!selectedSong || selectedSong.id === 'builtin') return;
    const applyBtn = routeDialog.querySelector('[data-route-apply]');
    applyBtn.disabled = true;
    try {
      const r = await fetch('/api/admin/realign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selectedSong.id, customRoutePlan: customPlan })
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || '重算失败');
      routeDialog.close();
      if (typeof status === 'function') status(customPlan ? '已按你确认的歌词路线开始重新生成精准扫色…' : '已恢复全自动歌词识别并开始重新对齐…');
      if (typeof refreshLibrary === 'function') await refreshLibrary();
    } catch (e) {
      if (typeof status === 'function') status(e.message);
    } finally {
      applyBtn.disabled = false;
    }
  }

  routeDialog.querySelector('[data-route-apply]').onclick = () => {
    const staffOnly = draftPlan.filter(s => s.kind === 'staff').map(s => ({ kind: 'staff', page: s.page, row: s.row }));
    submitRoutePlan(staffOnly);
  };
  routeDialog.querySelector('[data-route-auto]').onclick = () => submitRoutePlan(null);

  routeCardBtn.onclick = () => {
    if (!activeScoreMap || !selectedSong || selectedSong.id === 'builtin') {
      if (typeof status === 'function') status('请先选择一首已导入曲目');
      return;
    }
    const { catalog, plan } = inferCatalogAndPlan(activeScoreMap);
    draftCatalog = catalog;
    draftPlan = plan;
    renderRoutePlanEditor();
    routeDialog.showModal();
  };

  window.tjSetScoreMap = function (map) {
    activeScoreMap = map || null;
  };

  window.tjLoadAnnotations = async function (song) {
    currentAnnotations = [];
    setAnnotateMode(false);
    if (!song) return;
    const base = song.base || `library/${song.id}/`;
    try {
      const r = await fetch(base + 'annotations.json?v=' + Date.now(), { cache: 'no-cache' });
      if (r.ok) {
        const data = await r.json();
        if (Array.isArray(data?.items)) currentAnnotations = data.items;
      }
    } catch {}
    renderAnnotations();
  };

  // ---------- 6. 高清动态简谱 MP4 视频导出（OfflineAudioContext + 1920x1080 Canvas + WebCodecs/mp4-muxer） ----------
  const exportBtn = document.getElementById('exportVideoBtn');
  if (exportBtn) {
    const evDialog = document.createElement('dialog');
    evDialog.className = 'export-video-dialog';
    evDialog.innerHTML = `
      <div class="ev-head">
        <h2>导出高清动态简谱视频 (MP4)</h2>
        <button type="button" class="ev-close" data-ev-close>关闭</button>
      </div>
      <div class="ev-group" data-ev-solo-group>
        <p class="ev-group-title">音轨选择</p>
        <label class="ev-radio" data-ev-opt="original">
          <input type="radio" name="evTrack" value="original" checked>
          <span>原唱（伴奏 + 人声）</span>
        </label>
        <label class="ev-radio" data-ev-opt="accompaniment">
          <input type="radio" name="evTrack" value="accompaniment">
          <span>纯伴奏（仅伴奏轨）</span>
        </label>
        <label class="ev-radio" data-ev-opt="vocals">
          <input type="radio" name="evTrack" value="vocals">
          <span>纯人声（仅导唱轨）</span>
        </label>
        <p class="ev-note" data-ev-tracknote>正在检测当前曲目可用音轨…</p>
      </div>
      <div class="ev-group" data-ev-chorus-group hidden>
        <p class="ev-group-title">合唱声部选择（默认跟随底部控制台）</p>
        <div class="ev-chorus-quick" data-ev-chorus-quick></div>
        <div class="ev-chorus-checks" data-ev-chorus-checks></div>
        <p class="ev-note" data-ev-chorus-note>请选择要混音导出的声部…</p>
      </div>
      <div class="ev-group">
        <p class="ev-group-title">指示样式</p>
        <label class="ev-radio">
          <input type="radio" name="evCursorMode" value="sweep" checked>
          <span>移动扫色（小节内从左向右推进）</span>
        </label>
        <label class="ev-radio">
          <input type="radio" name="evCursorMode" value="highlight">
          <span>小节点亮（整小节高亮 + 清晰边框，跳格切换）</span>
        </label>
      </div>
      <div class="ev-group">
        <p class="ev-group-title">板书批注（可多选）</p>
        <label class="ev-radio">
          <input type="checkbox" name="evIncludeBreath" checked>
          <span data-ev-breath-label>包含换气口（红色 V 记号）</span>
        </label>
        <label class="ev-radio">
          <input type="checkbox" name="evIncludeNotes" checked>
          <span data-ev-notes-label>包含文字提示（演唱提示胶囊）</span>
        </label>
      </div>
      <div class="ev-group" data-ev-wm-group>
        <p class="ev-group-title">水印设置</p>
        <label class="ev-radio" data-ev-wm-on>
          <input type="radio" name="evWatermark" value="on" checked>
          <span>有水印（视频正中央显示：小邓老师动态简谱）</span>
        </label>
        <label class="ev-radio" data-ev-wm-off>
          <input type="radio" name="evWatermark" value="off">
          <span>无水印</span>
        </label>
        <p class="ev-wm-readonly" data-ev-wm-readonly hidden style="margin:4px 0 0;font-size:13px;color:#5f746b;">水印：已默认添加「小邓老师动态简谱」</p>
      </div>
      <div class="ev-progress-wrap" data-ev-progwrap hidden>
        <p class="ev-progress-text" data-ev-progtext>准备中…</p>
        <div class="ev-progress-bar"><div class="ev-progress-fill" data-ev-progfill></div></div>
      </div>
      <div class="ev-actions">
        <button type="button" class="ev-btn-primary" data-ev-start>选择保存位置并开始生成</button>
        <button type="button" class="ev-btn-cancel" data-ev-cancel>取消</button>
      </div>
    `;
    document.body.append(evDialog);

    const eq = sel => evDialog.querySelector(sel);
    const startBtn = eq('[data-ev-start]');
    const cancelBtn = eq('[data-ev-cancel]');
    const closeBtn = eq('[data-ev-close]');
    const progWrap = eq('[data-ev-progwrap]');
    const progText = eq('[data-ev-progtext]');
    const progFill = eq('[data-ev-progfill]');
    const trackNote = eq('[data-ev-tracknote]');
    const soloGroup = eq('[data-ev-solo-group]');
    const chorusGroup = eq('[data-ev-chorus-group]');
    const chorusQuickEl = eq('[data-ev-chorus-quick]');
    const chorusChecksEl = eq('[data-ev-chorus-checks]');
    const chorusNoteEl = eq('[data-ev-chorus-note]');

    let exporting = false;
    let exportCancelled = false;
    let availTracks = { accUrl: '', vocUrl: '', hasAcc: false, hasVoc: false };
    let chorusExportCtx = null;
    const isMultiPartChorus = () => !!(chorusExportCtx && chorusExportCtx.isChorus && chorusExportCtx.choralMode === 'multi_part');

    function setProgress(pct, text) {
      progWrap.hidden = false;
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      progFill.style.width = clamped + '%';
      progText.textContent = text;
    }

    function getSongTitleForFile() {
      const raw = (chorusExportCtx && chorusExportCtx.title)
        || (typeof selectedSong !== 'undefined' && selectedSong?.title)
        || document.querySelector('.song-heading h1')?.textContent
        || '动态简谱';
      return String(raw).replace(/（合唱）$/, '').trim().replace(/[\\/:*?"<>|]+/g, '_') || '动态简谱';
    }

    function cleanChorusPartName(label) {
      const stripped = String(label || '')
        .replace(/\s*[（(][^）)]*[）)]\s*/g, '')
        .replace(/[\\/:*?"<>|\s]+/g, '')
        .trim();
      return stripped || String(label || '声部').replace(/[\\/:*?"<>|\s]+/g, '');
    }

    function getSelectedChorusTracks() {
      if (!isMultiPartChorus() || !chorusChecksEl) return [];
      const checkedIds = new Set(
        Array.from(chorusChecksEl.querySelectorAll('input[type="checkbox"]:checked'))
          .map(i => i.value)
      );
      return (chorusExportCtx.tracks || []).filter(tr => checkedIds.has(tr.id));
    }

    function getChorusPartTag(allTracks, selectedTracks) {
      if (!selectedTracks.length) return '未选声部';
      if (allTracks.length > 1 && selectedTracks.length === allTracks.length) return '合奏';
      if (selectedTracks.length === 1) {
        if (selectedTracks[0].isAccompaniment) return '纯伴奏';
        return `${cleanChorusPartName(selectedTracks[0].label)}独奏`;
      }
      return selectedTracks.map(tr => tr.isAccompaniment ? '伴奏' : cleanChorusPartName(tr.label)).join('+');
    }

    function syncChorusExportSelectionUI() {
      if (!isMultiPartChorus()) return;
      const allTracks = chorusExportCtx.tracks || [];
      const selected = getSelectedChorusTracks();
      const allOn = allTracks.length > 0 && selected.length === allTracks.length;
      const soloId = selected.length === 1 && !selected[0].isAccompaniment ? selected[0].id : null;

      chorusQuickEl?.querySelectorAll('button[data-ev-cq]').forEach(btn => {
        const q = btn.dataset.evCq;
        btn.classList.toggle('is-active', q === '__all__' ? allOn : soloId === q);
      });
      chorusChecksEl?.querySelectorAll('input[type="checkbox"]').forEach(cb => {
        cb.closest('label')?.classList.toggle('is-checked', cb.checked);
      });

      if (!selected.length) {
        chorusNoteEl.className = 'ev-note is-warn';
        chorusNoteEl.textContent = '请至少勾选 1 个声部或伴奏后再导出。';
        startBtn.disabled = true;
      } else {
        const tag = getChorusPartTag(allTracks, selected);
        chorusNoteEl.className = 'ev-note';
        chorusNoteEl.textContent = `已选 ${selected.length} 轨（自动防爆音均衡混音）· 导出标识：${getSongTitleForFile()}_${tag}.mp4`;
        startBtn.disabled = false;
      }
    }

    function setupChorusTrackPicker() {
      chorusQuickEl.replaceChildren();
      chorusChecksEl.replaceChildren();
      const allTracks = chorusExportCtx?.tracks || [];
      if (!allTracks.length) {
        chorusNoteEl.className = 'ev-note is-warn';
        chorusNoteEl.textContent = '当前合唱曲目暂无可导出的声部音频。';
        startBtn.disabled = true;
        return;
      }
      const initSet = new Set(
        Array.isArray(chorusExportCtx.enabledIds) && chorusExportCtx.enabledIds.length
          ? chorusExportCtx.enabledIds
          : allTracks.map(tr => tr.id)
      );

      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'ev-ch-btn';
      allBtn.dataset.evCq = '__all__';
      allBtn.textContent = '全部合奏';
      allBtn.onclick = () => {
        chorusChecksEl.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = true; });
        syncChorusExportSelectionUI();
      };
      chorusQuickEl.append(allBtn);

      allTracks.forEach(tr => {
        if (!tr.isAccompaniment) {
          const soloBtn = document.createElement('button');
          soloBtn.type = 'button';
          soloBtn.className = 'ev-ch-btn';
          soloBtn.dataset.evCq = tr.id;
          soloBtn.textContent = `${cleanChorusPartName(tr.label)}独奏`;
          soloBtn.onclick = () => {
            chorusChecksEl.querySelectorAll('input[type="checkbox"]').forEach(cb => {
              cb.checked = cb.value === tr.id;
            });
            syncChorusExportSelectionUI();
          };
          chorusQuickEl.append(soloBtn);
        }

        const lbl = document.createElement('label');
        lbl.className = 'ev-ch-check' + (tr.isAccompaniment ? ' is-acc' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.name = 'evChorusPart';
        cb.value = tr.id;
        cb.checked = initSet.has(tr.id);
        cb.onchange = syncChorusExportSelectionUI;
        const sp = document.createElement('span');
        sp.textContent = tr.isAccompaniment ? `🎹 ${tr.label}` : tr.label;
        lbl.append(cb, sp);
        chorusChecksEl.append(lbl);
      });

      syncChorusExportSelectionUI();
    }

    function getTrackUrls() {
      const a0 = typeof audios !== 'undefined' && audios[0];
      const a1 = typeof audios !== 'undefined' && audios[1];
      let accUrl = (a0 && (a0.currentSrc || a0.src || a0.dataset?.pendingSrc)) || '';
      let vocUrl = (a1 && (a1.currentSrc || a1.src || a1.dataset?.pendingSrc)) || '';
      if (!accUrl || !vocUrl) {
        const song = typeof selectedSong !== 'undefined' ? selectedSong : null;
        const base = song ? (song.base || `library/${song.id}/`) : 'assets/';
        const mk = typeof window.tjMediaUrl === 'function' && song
          ? p => window.tjMediaUrl(p, song)
          : p => p;
        if (!accUrl) accUrl = mk(base + 'accompaniment.m4a');
        if (!vocUrl) vocUrl = mk(base + 'vocals.m4a');
      }
      return { accUrl, vocUrl };
    }

    async function probeUrl(url) {
      if (!url) return false;
      try {
        const r = await fetch(url, { method: 'HEAD' });
        if (r.ok) return true;
        if (r.status === 405) {
          const r2 = await fetch(url, { headers: { Range: 'bytes=0-1' } });
          return r2.ok || r2.status === 206;
        }
        return false;
      } catch {
        return false;
      }
    }

    function setRadioEnabled(val, enabled) {
      const lbl = eq(`[data-ev-opt="${val}"]`);
      const inp = lbl?.querySelector('input');
      if (!lbl || !inp) return;
      inp.disabled = !enabled;
      lbl.classList.toggle('is-disabled', !enabled);
    }

    async function detectTracks() {
      trackNote.className = 'ev-note';
      trackNote.textContent = '正在检测当前曲目可用音轨…';
      startBtn.disabled = true;
      const { accUrl, vocUrl } = getTrackUrls();
      const [hasAcc, hasVoc] = await Promise.all([probeUrl(accUrl), probeUrl(vocUrl)]);
      availTracks = { accUrl, vocUrl, hasAcc, hasVoc };

      setRadioEnabled('original', hasAcc && hasVoc);
      setRadioEnabled('accompaniment', hasAcc);
      setRadioEnabled('vocals', hasVoc);

      if (hasAcc && hasVoc) {
        eq('input[name="evTrack"][value="original"]').checked = true;
        trackNote.textContent = '伴奏与导唱音轨均已就绪，默认导出原唱合轨（1080p 30fps MP4）。';
        startBtn.disabled = false;
      } else if (hasAcc) {
        eq('input[name="evTrack"][value="accompaniment"]').checked = true;
        trackNote.className = 'ev-note is-warn';
        trackNote.textContent = '当前曲目缺少导唱音轨，已自动切换为纯伴奏。';
        startBtn.disabled = false;
      } else if (hasVoc) {
        eq('input[name="evTrack"][value="vocals"]').checked = true;
        trackNote.className = 'ev-note is-warn';
        trackNote.textContent = '当前曲目缺少伴奏音轨，已自动切换为纯人声。';
        startBtn.disabled = false;
      } else {
        trackNote.className = 'ev-note is-warn';
        trackNote.textContent = '未检测到可用音轨，请先确认歌曲已加载完成。';
        startBtn.disabled = true;
      }
    }

    function loadMp4Muxer() {
      if (window.Mp4Muxer) return Promise.resolve(window.Mp4Muxer);
      const cdns = [
        'https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.min.js',
        'https://unpkg.com/mp4-muxer@5.1.3/build/mp4-muxer.min.js',
      ];
      return new Promise(resolve => {
        let idx = 0;
        const tryNext = () => {
          if (idx >= cdns.length) { resolve(null); return; }
          const s = document.createElement('script');
          s.src = cdns[idx++];
          s.async = true;
          s.onload = () => resolve(window.Mp4Muxer || null);
          s.onerror = () => { s.remove(); tryNext(); };
          document.head.append(s);
        };
        tryNext();
      });
    }

    function loadCorsImage(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => {
          const fallback = new Image();
          fallback.onload = () => resolve(fallback);
          fallback.onerror = () => reject(new Error('谱面图片加载失败'));
          fallback.src = src;
        };
        img.src = src;
      });
    }

    async function collectScoreImages() {
      const domImgs = Array.from(document.querySelectorAll('#scores .page img'));
      if (!domImgs.length) throw new Error('当前页面没有已加载的简谱图片');
      const loaded = [];
      for (const el of domImgs) {
        const src = el.currentSrc || el.src;
        if (!src) continue;
        loaded.push(await loadCorsImage(src));
      }
      if (!loaded.length) throw new Error('未找到可渲染的谱面图片');
      return loaded;
    }

    async function buildMixedAudio(trackMode) {
      const SR = 48000;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const tmpCtx = new AudioCtx({ sampleRate: SR });
      try {
        const fetchDecode = async url => {
          const r = await fetch(url, { mode: 'cors' });
          if (!r.ok) throw new Error('音轨下载失败 (' + r.status + ')');
          const ab = await r.arrayBuffer();
          return await tmpCtx.decodeAudioData(ab);
        };
        let accBuf = null, vocBuf = null;
        if (trackMode === 'original') {
          setProgress(5, '正在解码伴奏与人声音轨…');
          [accBuf, vocBuf] = await Promise.all([fetchDecode(availTracks.accUrl), fetchDecode(availTracks.vocUrl)]);
        } else if (trackMode === 'accompaniment') {
          setProgress(5, '正在解码纯伴奏音轨…');
          accBuf = await fetchDecode(availTracks.accUrl);
        } else {
          setProgress(5, '正在解码纯人声音轨…');
          vocBuf = await fetchDecode(availTracks.vocUrl);
        }
        if (exportCancelled) throw new Error('CANCELLED');

        const totalSec = Math.max(accBuf?.duration || 0, vocBuf?.duration || 0);
        if (!totalSec || !Number.isFinite(totalSec)) throw new Error('音轨时长无效');

        setProgress(12, '正在离线混音…');
        const frameCount = Math.ceil(totalSec * SR);
        const off = new OfflineAudioContext(2, frameCount, SR);

        if (accBuf) {
          const s = off.createBufferSource();
          const g = off.createGain();
          g.gain.value = trackMode === 'original' ? 0.92 : 1.0;
          s.buffer = accBuf;
          s.connect(g).connect(off.destination);
          s.start(0);
        }
        if (vocBuf) {
          const s = off.createBufferSource();
          const g = off.createGain();
          g.gain.value = trackMode === 'original' ? 0.85 : 1.0;
          s.buffer = vocBuf;
          s.connect(g).connect(off.destination);
          s.start(0);
        }
        const rendered = await off.startRendering();
        // Soft limiter to prevent clipping when mixing
        for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
          const data = rendered.getChannelData(ch);
          for (let i = 0; i < data.length; i++) {
            if (data[i] > 0.98) data[i] = 0.98;
            else if (data[i] < -0.98) data[i] = -0.98;
          }
        }
        return rendered;
      } finally {
        tmpCtx.close().catch(() => {});
      }
    }

    // 合唱多声部离线混音（与控制台相同的 1/sqrt(N) 均衡 + DynamicsCompressorNode 防爆音）
    async function buildChorusMixedAudio(selectedTracks) {
      const SR = 48000;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const tmpCtx = new AudioCtx({ sampleRate: SR });
      try {
        const decoded = [];
        for (let i = 0; i < selectedTracks.length; i++) {
          if (exportCancelled) throw new Error('CANCELLED');
          const tr = selectedTracks[i];
          setProgress(4 + Math.round((i / selectedTracks.length) * 8), `正在解码「${tr.label}」(${i + 1}/${selectedTracks.length})…`);
          const r = await fetch(tr.url, { mode: 'cors' });
          if (!r.ok) throw new Error(`声部「${tr.label}」下载失败 (${r.status})`);
          const ab = await r.arrayBuffer();
          const buf = await tmpCtx.decodeAudioData(ab);
          decoded.push({ tr, buf });
        }
        if (exportCancelled) throw new Error('CANCELLED');

        const totalSec = decoded.reduce((m, item) => Math.max(m, item.buf.duration || 0), 0);
        if (!totalSec || !Number.isFinite(totalSec)) throw new Error('所选声部音轨时长无效');

        setProgress(13, `正在离线均衡混音（${decoded.length} 轨防爆音处理）…`);
        const frameCount = Math.ceil(totalSec * SR);
        const off = new OfflineAudioContext(2, frameCount, SR);

        const compressor = off.createDynamicsCompressor();
        compressor.threshold.value = -10;
        compressor.knee.value = 16;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.14;

        const masterGain = off.createGain();
        masterGain.gain.value = 0.92;
        compressor.connect(masterGain);
        masterGain.connect(off.destination);

        const activeCount = decoded.length;
        const hasVocal = decoded.some(d => !d.tr.isAccompaniment);
        const baseGain = activeCount <= 1 ? 0.95 : Math.min(0.82, 0.96 / Math.sqrt(activeCount));

        for (const { tr, buf } of decoded) {
          const s = off.createBufferSource();
          const g = off.createGain();
          g.gain.value = (tr.isAccompaniment && hasVocal && activeCount > 1) ? baseGain * 0.85 : baseGain;
          s.buffer = buf;
          s.connect(g).connect(compressor);
          s.start(0);
        }

        const rendered = await off.startRendering();
        for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
          const data = rendered.getChannelData(ch);
          for (let i = 0; i < data.length; i++) {
            if (data[i] > 0.98) data[i] = 0.98;
            else if (data[i] < -0.98) data[i] = -0.98;
          }
        }
        return rendered;
      } finally {
        tmpCtx.close().catch(() => {});
      }
    }

    function syncWatermarkUI() {
      const isTeacher = window.IS_TEACHER_MODE === true;
      const wmOn = eq('[data-ev-wm-on]');
      const wmOff = eq('[data-ev-wm-off]');
      const wmReadonly = eq('[data-ev-wm-readonly]');
      if (wmOn) { wmOn.hidden = !isTeacher; wmOn.style.display = isTeacher ? '' : 'none'; }
      if (wmOff) { wmOff.hidden = !isTeacher; wmOff.style.display = isTeacher ? '' : 'none'; }
      if (wmReadonly) { wmReadonly.hidden = isTeacher; wmReadonly.style.display = isTeacher ? 'none' : 'block'; }
      if (!isTeacher) {
        const onRadio = eq('input[name="evWatermark"][value="on"]');
        if (onRadio) onRadio.checked = true;
      }
    }
    syncWatermarkUI();

    function createScoreRenderer(imgs, totalDuration, withWatermark, cursorMode, annOpts, overrideGrid) {
      const useWatermark = window.IS_TEACHER_MODE === true ? !!withWatermark : true;
      const gridToUse = overrideGrid || (typeof activeGrid !== 'undefined' ? activeGrid : null);
      const W = 1920, H = 1080;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx2d = canvas.getContext('2d', { alpha: false });

      const scoreW = 1600;
      const leftPad = Math.round((W - scoreW) / 2);
      const topPad = 44;
      const isStitchedV1 = !!(gridToUse && !gridToUse.perPage);
      const pageGap = isStitchedV1 ? 0 : 24;

      let cursorY = topPad;
      const layout = imgs.map((img, idx) => {
        const ratio = (img.naturalHeight || img.height || 1000) / (img.naturalWidth || img.width || 1000);
        const h = Math.round(scoreW * ratio);
        const item = { pageIndex: idx, img, left: leftPad, top: cursorY, width: scoreW, height: h };
        cursorY += h + pageGap;
        return item;
      });
      const stitchedTotalH = layout.reduce((s, p) => s + p.height, 0);
      const totalCanvasH = cursorY + 120;
      const maxScrollY = Math.max(0, totalCanvasH - H);

      let currentScrollY = 0;
      let targetScrollY = 0;
      let lastRowKey = '';

      function getSweepBoxAt(t) {
        if (gridToUse && typeof GridSweepEngine !== 'undefined') {
          const cur = GridSweepEngine.stateAt(gridToUse, t, totalDuration);
          if (!cur) return null;
          if (gridToUse.perPage) {
            const pg = layout[cur.pageIndex] || layout[0];
            if (!pg) return null;
            return {
              rowKey: `g:${cur.pageIndex}:${cur.row}`,
              x: pg.left + cur.x1 * pg.width,
              y: pg.top + cur.y1 * pg.height,
              w: cur.width * pg.width,
              fullW: (cur.x2 - cur.x1) * pg.width,
              h: (cur.y2 - cur.y1) * pg.height,
              edgeX: pg.left + cur.x * pg.width,
            };
          } else {
            return {
              rowKey: `g:0:${cur.row}`,
              x: leftPad + cur.x1 * scoreW,
              y: topPad + cur.y1 * stitchedTotalH,
              w: cur.width * scoreW,
              fullW: (cur.x2 - cur.x1) * scoreW,
              h: (cur.y2 - cur.y1) * stitchedTotalH,
              edgeX: leftPad + cur.x * scoreW,
            };
          }
        }
        // Fallback for non-grid timeline / legacy events
        let here = null;
        if (typeof activeTimeline !== 'undefined' && activeTimeline && typeof TimelineEngine !== 'undefined') {
          here = TimelineEngine.positionAt(activeTimeline, t);
        } else if (typeof events !== 'undefined' && events.length && typeof scorePositionAt === 'function') {
          here = scorePositionAt(events, t);
        }
        if (!here) return null;
        const pg = layout[(here.page || 1) - 1] || layout[0];
        if (!pg) return null;
        const boxH = Math.max(36, (here.height || 0.06) * pg.height);
        return {
          rowKey: `f:${pg.pageIndex}:${Math.round((here.y || 0) * 50)}`,
          x: pg.left + (here.x || 0) * pg.width,
          y: pg.top + (here.y || 0) * pg.height,
          w: 6,
          h: boxH,
          edgeX: pg.left + (here.x || 0) * pg.width,
        };
      }

      function drawFrame(t, frameIndex) {
        const box = getSweepBoxAt(t);
        if (box && box.rowKey !== lastRowKey) {
          lastRowKey = box.rowKey;
          targetScrollY = Math.max(0, Math.min(maxScrollY, box.y - H * 0.30));
          if (frameIndex === 0) currentScrollY = targetScrollY;
        }
        // Smooth vertical scroll easing
        currentScrollY += (targetScrollY - currentScrollY) * 0.16;
        if (Math.abs(targetScrollY - currentScrollY) < 0.5) currentScrollY = targetScrollY;

        // 1. White canvas background
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(0, 0, W, H);

        // 2. Draw visible score pages
        for (const pg of layout) {
          const drawY = pg.top - currentScrollY;
          if (drawY + pg.height < -10 || drawY > H + 10) continue;
          ctx2d.drawImage(pg.img, pg.left, drawY, pg.width, pg.height);
        }

        // 3. Draw sweep or measure highlight using shared renderer
        if (box) {
          const sy = box.y - currentScrollY;
          if (sy + box.h >= -10 && sy <= H + 10) {
            const drawBox = { x: box.x, y: sy, w: box.w, fullW: box.fullW || box.w, h: box.h, edgeX: box.edgeX };
            if (typeof GridSweepEngine !== 'undefined' && typeof GridSweepEngine.drawIndicator === 'function') {
              GridSweepEngine.drawIndicator(ctx2d, drawBox, cursorMode);
            } else {
              ctx2d.save();
              if (box.w > 2) {
                const grad = ctx2d.createLinearGradient(box.x, sy, box.x + box.w, sy);
                grad.addColorStop(0, 'rgba(244, 114, 182, 0.22)');
                grad.addColorStop(1, 'rgba(236, 72, 153, 0.36)');
                ctx2d.fillStyle = grad;
                ctx2d.fillRect(box.x, sy, box.w, box.h);
              }
              ctx2d.fillStyle = '#ec4899';
              ctx2d.fillRect(box.edgeX - 1.5, sy, 3.5, box.h);
              ctx2d.restore();
            }
          }
        }

        // 4. Draw selected teacher annotations (breath marks & singing notes)
        if (annOpts && (annOpts.includeBreath || annOpts.includeNotes) && Array.isArray(currentAnnotations) && currentAnnotations.length) {
          for (const pg of layout) {
            const drawY = pg.top - currentScrollY;
            if (drawY + pg.height < -40 || drawY > H + 40) continue;
            const pageNum = pg.pageIndex + 1;
            for (const ann of currentAnnotations) {
              if (ann.page !== pageNum) continue;
              if (ann.kind === 'breath' && !annOpts.includeBreath) continue;
              if (ann.kind === 'note' && !annOpts.includeNotes) continue;
              const ax = pg.left + ann.x * pg.width;
              const ay = drawY + ann.y * pg.height;
              if (ay < -40 || ay > H + 40) continue;
              ctx2d.save();
              if (ann.kind === 'breath') {
                ctx2d.font = '800 36px "Times New Roman", Georgia, serif';
                ctx2d.textAlign = 'center';
                ctx2d.textBaseline = 'middle';
                ctx2d.lineWidth = 5;
                ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.92)';
                ctx2d.strokeText('V', ax, ay);
                ctx2d.fillStyle = '#dc2626';
                ctx2d.fillText('V', ax, ay);
              } else if (ann.kind === 'note' && ann.text) {
                ctx2d.font = '600 20px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
                ctx2d.textAlign = 'center';
                ctx2d.textBaseline = 'middle';
                const padX = 14;
                const boxH = 34;
                const tw = ctx2d.measureText(ann.text).width;
                const boxW = tw + padX * 2;
                const rx = ax - boxW / 2;
                const ry = ay - boxH / 2;
                ctx2d.beginPath();
                if (typeof ctx2d.roundRect === 'function') ctx2d.roundRect(rx, ry, boxW, boxH, boxH / 2);
                else ctx2d.rect(rx, ry, boxW, boxH);
                ctx2d.fillStyle = 'rgba(29, 78, 216, 0.92)';
                ctx2d.fill();
                ctx2d.fillStyle = '#ffffff';
                ctx2d.fillText(ann.text, ax, ay + 1);
              }
              ctx2d.restore();
            }
          }
        }

        // 5. Center non-occluding watermark (multiply + 0.14 alpha keeps black notes & pink sweep crisp)
        if (useWatermark) {
          ctx2d.save();
          ctx2d.globalCompositeOperation = 'multiply';
          ctx2d.globalAlpha = 0.14;
          ctx2d.fillStyle = '#334155';
          ctx2d.font = '700 84px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
          ctx2d.textAlign = 'center';
          ctx2d.textBaseline = 'middle';
          ctx2d.fillText('小邓老师动态简谱', W / 2, H / 2);
          ctx2d.restore();
        }
      }

      return { canvas, drawFrame, width: W, height: H };
    }

    async function pickSupportedAvcCodec(width, height, fps) {
      const candidates = ['avc1.640028', 'avc1.4d002a', 'avc1.420028', 'avc1.42001f'];
      for (const codec of candidates) {
        try {
          const res = await VideoEncoder.isConfigSupported({
            codec,
            width,
            height,
            bitrate: 4_500_000,
            framerate: fps,
          });
          if (res?.supported) return codec;
        } catch {}
      }
      return null;
    }

    async function encodeWithWebCodecs(audioBuffer, renderer, Mp4Muxer) {
      const FPS = 30;
      const SR = audioBuffer.sampleRate;
      const CH = audioBuffer.numberOfChannels;
      const totalDuration = audioBuffer.duration;
      const totalFrames = Math.ceil(totalDuration * FPS);

      const avcCodec = await pickSupportedAvcCodec(renderer.width, renderer.height, FPS);
      if (!avcCodec) throw new Error('NO_AVC_SUPPORT');

      const muxer = new Mp4Muxer.Muxer({
        target: new Mp4Muxer.ArrayBufferTarget(),
        video: { codec: 'avc', width: renderer.width, height: renderer.height },
        audio: { codec: 'aac', numberOfChannels: CH, sampleRate: SR },
        fastStart: 'in-memory',
      });

      let encError = null;
      const videoEncoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: e => { encError = e; },
      });
      videoEncoder.configure({
        codec: avcCodec,
        width: renderer.width,
        height: renderer.height,
        bitrate: 4_500_000,
        framerate: FPS,
      });

      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: e => { encError = e; },
      });
      audioEncoder.configure({
        codec: 'mp4a.40.2',
        numberOfChannels: CH,
        sampleRate: SR,
        bitrate: 128_000,
      });

      try {
        // 1. Encode full offline audio buffer in 4096-sample chunks
        setProgress(16, '正在编码音频轨…');
        const chunkLen = 4096;
        const ch0 = audioBuffer.getChannelData(0);
        const ch1 = CH > 1 ? audioBuffer.getChannelData(1) : ch0;
        for (let offset = 0; offset < audioBuffer.length; offset += chunkLen) {
          if (exportCancelled) throw new Error('CANCELLED');
          if (encError) throw encError;
          const n = Math.min(chunkLen, audioBuffer.length - offset);
          const planar = new Float32Array(n * CH);
          planar.set(ch0.subarray(offset, offset + n), 0);
          if (CH > 1) planar.set(ch1.subarray(offset, offset + n), n);
          const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate: SR,
            numberOfFrames: n,
            numberOfChannels: CH,
            timestamp: Math.round((offset / SR) * 1_000_000),
            data: planar,
          });
          audioEncoder.encode(audioData);
          audioData.close();
          if (audioEncoder.encodeQueueSize > 20) {
            await new Promise(r => setTimeout(r, 0));
          }
        }
        await audioEncoder.flush();

        // 2. Render & encode video frames at 30fps
        const frameDurUs = Math.round(1_000_000 / FPS);
        for (let f = 0; f < totalFrames; f++) {
          if (exportCancelled) throw new Error('CANCELLED');
          if (encError) throw encError;
          const t = f / FPS;
          renderer.drawFrame(t, f);
          const vf = new VideoFrame(renderer.canvas, {
            timestamp: Math.round(t * 1_000_000),
            duration: frameDurUs,
          });
          videoEncoder.encode(vf, { keyFrame: f % (FPS * 2) === 0 });
          vf.close();

          if (f % 15 === 0 || f === totalFrames - 1) {
            const pct = 20 + Math.round((f / totalFrames) * 76);
            setProgress(pct, `正在合成视频：${pct}%`);
            await new Promise(r => setTimeout(r, 0));
          }
          while (videoEncoder.encodeQueueSize > 8) {
            if (exportCancelled) throw new Error('CANCELLED');
            await new Promise(r => setTimeout(r, 4));
          }
        }
        setProgress(97, '正在封装 MP4 文件…');
        await videoEncoder.flush();
        muxer.finalize();
        return new Blob([muxer.target.buffer], { type: 'video/mp4' });
      } finally {
        try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch {}
        try { if (audioEncoder.state !== 'closed') audioEncoder.close(); } catch {}
      }
    }

    async function encodeWithMediaRecorder(audioBuffer, renderer) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const playCtx = new AudioCtx({ sampleRate: audioBuffer.sampleRate });
      const dest = playCtx.createMediaStreamDestination();
      const src = playCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(dest);

      const stream = new MediaStream([
        ...renderer.canvas.captureStream(30).getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);
      const mime = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
        .find(m => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_500_000 } : { videoBitsPerSecond: 4_500_000 });
      const chunks = [];
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };

      const donePromise = new Promise((resolve, reject) => {
        rec.onstop = () => resolve(new Blob(chunks, { type: mime || 'video/mp4' }));
        rec.onerror = e => reject(e.error || new Error('录制失败'));
      });

      const totalSec = audioBuffer.duration;
      const startTs = performance.now();
      let frameIdx = 0;
      rec.start(250);
      src.start(0);

      await new Promise((resolve, reject) => {
        const tick = () => {
          if (exportCancelled) {
            try { src.stop(); } catch {}
            try { rec.stop(); } catch {}
            playCtx.close().catch(() => {});
            reject(new Error('CANCELLED'));
            return;
          }
          const elapsed = (performance.now() - startTs) / 1000;
          renderer.drawFrame(Math.min(elapsed, totalSec), frameIdx++);
          const pct = 20 + Math.min(76, Math.round((elapsed / totalSec) * 76));
          setProgress(pct, `正在合成视频（兼容模式）：${pct}%`);
          if (elapsed >= totalSec) {
            try { src.stop(); } catch {}
            try { rec.stop(); } catch {}
            playCtx.close().catch(() => {});
            resolve();
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      return await donePromise;
    }

    async function saveBlob(blob, fileHandle, filename) {
      if (fileHandle) {
        const writable = await fileHandle.createWritable();
        try {
          await writable.write(blob);
          await writable.close();
          return;
        } catch (e) {
          try { await writable.abort(); } catch {}
          throw e;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    startBtn.onclick = async () => {
      if (exporting) return;
      const chorusMulti = isMultiPartChorus();
      if (chorusExportCtx && chorusExportCtx.isChorus && window.IS_TEACHER_MODE !== true) return;

      const selectedChorusTracks = chorusMulti ? getSelectedChorusTracks() : [];
      if (chorusMulti && !selectedChorusTracks.length) return;

      const trackMode = eq('input[name="evTrack"]:checked')?.value || 'original';
      const cursorMode = eq('input[name="evCursorMode"]:checked')?.value || 'sweep';
      const includeBreath = !!eq('input[name="evIncludeBreath"]')?.checked;
      const includeNotes = !!eq('input[name="evIncludeNotes"]')?.checked;
      const selectedWatermark = (eq('input[name="evWatermark"]:checked')?.value || 'on') === 'on';
      const useWatermark = window.IS_TEACHER_MODE === true ? selectedWatermark : true;

      let baseFilename = '';
      if (chorusMulti) {
        const partTag = getChorusPartTag(chorusExportCtx.tracks || [], selectedChorusTracks);
        baseFilename = `${getSongTitleForFile()}_${partTag}`;
      } else {
        const trackLabel = { original: '原唱', accompaniment: '纯伴奏', vocals: '纯人声' }[trackMode] || '原唱';
        const cursorLabel = cursorMode === 'highlight' ? '小节点亮' : '移动扫色';
        const wmLabel = useWatermark ? '有水印' : '无水印';
        baseFilename = `${getSongTitleForFile()}-动态简谱-${trackLabel}-${cursorLabel}-${wmLabel}`;
      }
      const filename = `${baseFilename}.mp4`;

      // Call native showSaveFilePicker synchronously inside user gesture
      let fileHandle = null;
      if (typeof window.showSaveFilePicker === 'function') {
        try {
          fileHandle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: 'MP4 视频', accept: { 'video/mp4': ['.mp4'] } }],
          });
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      exporting = true;
      exportCancelled = false;
      startBtn.disabled = true;
      closeBtn.disabled = true;
      evDialog.querySelectorAll('input[type="radio"], input[type="checkbox"], .ev-ch-btn').forEach(i => { i.disabled = true; });
      if (typeof pause === 'function') pause();
      if (chorusMulti && typeof chorusExportCtx.pauseChorus === 'function') chorusExportCtx.pauseChorus();

      try {
        setProgress(2, '正在加载谱面与合成引擎…');
        const [imgs, muxerLib] = await Promise.all([collectScoreImages(), loadMp4Muxer()]);
        if (exportCancelled) throw new Error('CANCELLED');

        const audioBuffer = chorusMulti
          ? await buildChorusMixedAudio(selectedChorusTracks)
          : await buildMixedAudio(trackMode);
        if (exportCancelled) throw new Error('CANCELLED');

        const overrideGrid = chorusMulti ? chorusExportCtx.grid : null;
        const renderer = createScoreRenderer(imgs, audioBuffer.duration, useWatermark, cursorMode, { includeBreath, includeNotes }, overrideGrid);
        let blob = null;
        if (typeof VideoEncoder === 'function' && typeof AudioEncoder === 'function' && muxerLib) {
          try {
            blob = await encodeWithWebCodecs(audioBuffer, renderer, muxerLib);
          } catch (e) {
            if (e && e.message === 'CANCELLED') throw e;
            setProgress(20, '当前设备不支持硬件 MP4 编码，切换兼容模式合成…');
            blob = await encodeWithMediaRecorder(audioBuffer, renderer);
          }
        } else {
          blob = await encodeWithMediaRecorder(audioBuffer, renderer);
        }

        if (exportCancelled) throw new Error('CANCELLED');
        const outName = (!fileHandle && blob && /webm/i.test(blob.type || ''))
          ? `${baseFilename}.webm`
          : filename;
        setProgress(99, '正在写入本地文件…');
        await saveBlob(blob, fileHandle, outName);
        setProgress(100, `导出完成！文件：${outName}`);
        if (typeof status === 'function') status(`高清视频导出完成：${outName}`);
      } catch (e) {
        if (e && e.message === 'CANCELLED') {
          setProgress(0, '已取消导出');
        } else {
          setProgress(0, '导出失败：' + (e?.message || String(e)));
        }
      } finally {
        exporting = false;
        closeBtn.disabled = false;
        evDialog.querySelectorAll('input[type="radio"], input[type="checkbox"], .ev-ch-btn').forEach(i => { i.disabled = false; });
        if (chorusMulti) syncChorusExportSelectionUI();
        else detectTracks().catch(() => {});
      }
    };

    cancelBtn.onclick = () => {
      if (exporting) {
        exportCancelled = true;
        progText.textContent = '正在取消…';
      } else {
        evDialog.close();
      }
    };
    closeBtn.onclick = () => { if (!exporting) evDialog.close(); };
    evDialog.addEventListener('cancel', e => {
      if (exporting) { e.preventDefault(); exportCancelled = true; }
    });

    exportBtn.onclick = () => {
      chorusExportCtx = typeof window.tjGetChorusExportContext === 'function' ? window.tjGetChorusExportContext() : null;
      if (chorusExportCtx && chorusExportCtx.isChorus && window.IS_TEACHER_MODE !== true) return;

      syncWatermarkUI();
      progWrap.hidden = true;
      progFill.style.width = '0%';
      const curMode = typeof window.tjGetGridCursorMode === 'function' ? window.tjGetGridCursorMode() : 'highlight';
      const cmRadio = eq(`input[name="evCursorMode"][value="${curMode === 'highlight' ? 'highlight' : 'sweep'}"]`);
      if (cmRadio) cmRadio.checked = true;
      const breathCount = currentAnnotations.filter(a => a.kind === 'breath').length;
      const noteCount = currentAnnotations.filter(a => a.kind === 'note').length;
      const bLbl = eq('[data-ev-breath-label]');
      const nLbl = eq('[data-ev-notes-label]');
      if (bLbl) bLbl.textContent = `包含换气口（红色 V 记号 · 当前 ${breathCount} 处）`;
      if (nLbl) nLbl.textContent = `包含文字提示（演唱提示胶囊 · 当前 ${noteCount} 条）`;
      const bCb = eq('input[name="evIncludeBreath"]');
      const nCb = eq('input[name="evIncludeNotes"]');
      if (bCb) bCb.checked = breathCount > 0;
      if (nCb) nCb.checked = noteCount > 0;

      const chorusMulti = isMultiPartChorus();
      if (soloGroup) soloGroup.hidden = chorusMulti;
      if (chorusGroup) chorusGroup.hidden = !chorusMulti;

      evDialog.showModal();
      if (chorusMulti) setupChorusTrackPicker();
      else detectTracks();
    };
  }
})();
