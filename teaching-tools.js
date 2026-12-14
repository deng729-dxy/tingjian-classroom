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
    <span class="ann-hint">点击谱面任意位置添加 · 点击已有批注可删除（自动同步学生端）</span>
    <button type="button" data-ann-done>完成</button>
  `;
  document.getElementById('scores')?.before(annBar);

  function setAnnotateMode(on) {
    annotateMode = !!on;
    document.body.classList.toggle('annotating-score', annotateMode);
    annBar.hidden = !annotateMode;
    annotateBtn.classList.toggle('is-active', annotateMode);
    annotateBtn.setAttribute('aria-pressed', String(annotateMode));
  }
  annotateBtn.onclick = () => { if (typeof ownerAccess !== 'undefined' && ownerAccess) setAnnotateMode(!annotateMode); };
  annBar.querySelector('[data-ann-done]').onclick = () => setAnnotateMode(false);
  annBar.querySelectorAll('[data-ann-kind]').forEach(btn => {
    btn.onclick = () => {
      annotateKind = btn.dataset.annKind;
      annBar.querySelectorAll('[data-ann-kind]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    };
  });

  async function saveAnnotations() {
    if (!selectedSong || typeof ownerAccess === 'undefined' || !ownerAccess) return;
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

  function renderAnnotations() {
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
        mark.onclick = e => {
          e.stopPropagation();
          if (!annotateMode || typeof ownerAccess === 'undefined' || !ownerAccess) return;
          currentAnnotations = currentAnnotations.filter(a => a.id !== item.id);
          renderAnnotations();
          saveAnnotations();
        };
        layer.append(mark);
      });
      pageEl.append(layer);
    });
  }

  document.getElementById('scores')?.addEventListener('click', e => {
    if (!annotateMode || typeof ownerAccess === 'undefined' || !ownerAccess) return;
    const pageEl = e.target.closest('.page');
    if (!pageEl) return;
    const pageNum = Number(pageEl.dataset.page);
    if (!pageNum) return;
    const rect = pageEl.getBoundingClientRect();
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
    annotateBtn.hidden = !isOwner;
    if (!isOwner) setAnnotateMode(false);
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
})();
