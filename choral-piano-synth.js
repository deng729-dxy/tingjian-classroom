// 听见声乐课堂 · 合唱专栏「通用 AI 逐页识谱」与「纯本地简谱钢琴合成器」
(function (global) {
  'use strict';

  const AI_CFG_KEY = 'tj_chorus_ai_vision_cfg_v1';

  const AI_PRESETS = {
    gemini: {
      id: 'gemini',
      label: 'Google Gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-2.5-flash',
      hint: '默认使用 Gemini 官方 OpenAI 兼容视觉端点；若填写原生端点 https://generativelanguage.googleapis.com/v1beta 也可自动识别。',
    },
    openai_compat: {
      id: 'openai_compat',
      label: '国内通用（OpenAI 兼容格式）',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen-vl-max',
      hint: '适配通义千问 Qwen-VL、智谱 GLM-4V、豆包等任意支持 OpenAI Chat Completions 视觉格式的接口。',
    },
  };

  // 12 个常用调号（1=C 到 1=B，含常见升降调）
  const KEY_OPTIONS = [
    { value: '1=C', label: '1=C', semitone: 0 },
    { value: '1=bD', label: '1=bD (#C)', semitone: 1 },
    { value: '1=D', label: '1=D', semitone: 2 },
    { value: '1=bE', label: '1=bE (#D)', semitone: 3 },
    { value: '1=E', label: '1=E', semitone: 4 },
    { value: '1=F', label: '1=F', semitone: 5 },
    { value: '1=#F', label: '1=#F (bG)', semitone: 6 },
    { value: '1=G', label: '1=G', semitone: 7 },
    { value: '1=bA', label: '1=bA (#G)', semitone: 8 },
    { value: '1=A', label: '1=A', semitone: 9 },
    { value: '1=bB', label: '1=bB (#A)', semitone: 10 },
    { value: '1=B', label: '1=B', semitone: 11 },
  ];

  const KEY_SEMITONE_MAP = {
    '1=C': 0, 'C': 0,
    '1=#C': 1, '1=bD': 1, '#C': 1, 'bD': 1,
    '1=D': 2, 'D': 2,
    '1=#D': 3, '1=bE': 3, '#D': 3, 'bE': 3,
    '1=E': 4, 'E': 4,
    '1=F': 5, 'F': 5,
    '1=#F': 6, '1=bG': 6, '#F': 6, 'bG': 6,
    '1=G': 7, 'G': 7,
    '1=#G': 8, '1=bA': 8, '#G': 8, 'bA': 8,
    '1=A': 9, 'A': 9,
    '1=#A': 10, '1=bB': 10, '#A': 10, 'bB': 10,
    '1=B': 11, 'B': 11,
  };

  const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]; // 1..7

  // =========================================================================
  // 1. 通用 AI 视觉配置（仅保存在浏览器 localStorage，绝不写入代码或上传仓库）
  // =========================================================================
  function getAiConfig() {
    const def = {
      preset: 'gemini',
      baseUrl: AI_PRESETS.gemini.baseUrl,
      apiKey: '',
      model: AI_PRESETS.gemini.model,
    };
    try {
      const raw = global.localStorage?.getItem(AI_CFG_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      return {
        preset: parsed.preset === 'openai_compat' ? 'openai_compat' : 'gemini',
        baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : def.baseUrl,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
        model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : def.model,
      };
    } catch {
      return def;
    }
  }

  function saveAiConfig(cfg) {
    const clean = {
      preset: cfg?.preset === 'openai_compat' ? 'openai_compat' : 'gemini',
      baseUrl: String(cfg?.baseUrl || '').trim(),
      apiKey: String(cfg?.apiKey || '').trim(),
      model: String(cfg?.model || '').trim(),
    };
    try {
      global.localStorage?.setItem(AI_CFG_KEY, JSON.stringify(clean));
    } catch {}
    return clean;
  }

  function clearAiKey() {
    const cur = getAiConfig();
    cur.apiKey = '';
    return saveAiConfig(cur);
  }

  // =========================================================================
  // 2. 简谱图片压缩 & 通用 AI 视觉逐页识谱
  // =========================================================================
  function fileToCompressedDataUrl(file, maxDim = 2048, quality = 0.88) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取简谱图片失败'));
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        const img = new Image();
        img.onerror = () => resolve(rawUrl);
        img.onload = () => {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) return resolve(rawUrl);
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const tw = Math.max(1, Math.round(w * scale));
          const th = Math.max(1, Math.round(h * scale));
          try {
            const canvas = document.createElement('canvas');
            canvas.width = tw;
            canvas.height = th;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, tw, th);
            ctx.drawImage(img, 0, 0, tw, th);
            resolve(canvas.toDataURL('image/jpeg', quality));
          } catch {
            resolve(rawUrl);
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function buildRecognitionPrompt(parts, pageIndex, totalPages) {
    const partLines = parts.map((p, idx) => `- id: "${p.id}", 声部名: "${p.name || `声部 ${idx + 1}`}"`).join('\n');
    return [
      `你是一位专业合唱简谱识谱助手。请识别这张合唱简谱图片（第 ${pageIndex + 1} / ${totalPages} 页）中每个声部的简谱音符。`,
      '',
      '目标声部列表（按谱面从上到下的顺序对应）：',
      partLines,
      '',
      '【严格简谱文本格式要求】',
      '1. 仅输出简谱音符，彻底忽略歌词、标题、速度文字、表情记号、和弦标记。',
      '2. 音符用数字 1-7，休止符用 0；升降号写在数字前：#4、b7。',
      '3. 高八度点写在数字后用单引号 \'（可叠加如 1\'\'），低八度点写在数字后用逗号 ,（可叠加如 5,,）。',
      '4. 延音线用 -（每条增时线写一个 -，例如 5 - - -）；附点用 . 紧跟音符后（例如 5.、1\'.）。',
      '5. 小节线用 | 分隔，音符之间用空格分隔。',
      '6. 减时线：八分音符（一条下划线）用圆括号包裹如 (5 6) 或单音后加 _ 如 5_；十六分音符（两条下划线）用双圆括号包裹如 ((1 2 3 4)) 或单音后加 __。',
      '7. 若某声部在本页某些小节未出现/休止，请用对应的 0 与 | 补齐小节拍数，确保各声部小节数对齐。',
      '',
      '【严格 JSON 输出格式】',
      '只返回一个 JSON 对象，不要包含任何多余解释文字：',
      '{',
      '  "key": "1=C",',
      '  "bpm": 80,',
      '  "parts": [',
      '    { "id": "part-1", "name": "声部名", "jianpu": "5 6 1\' - | (5 6) 5 3 |" }',
      '  ]',
      '}',
      '若本页未标明调号或速度，key 或 bpm 可设为 null。',
    ].join('\n');
  }

  function normalizeKeyString(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.trim().replace(/\s+/g, '').replace(/♭/g, 'b').replace(/♯/g, '#');
    if (/^[#b]?[A-Ga-g]$/.test(s)) s = '1=' + s;
    const m = /^1=([#b]?)([A-Ga-g])$/.exec(s);
    if (!m) return '';
    const candidate = `1=${m[1]}${m[2].toUpperCase()}`;
    const semi = KEY_SEMITONE_MAP[candidate];
    if (semi == null) return '';
    const found = KEY_OPTIONS.find(o => o.semitone === semi);
    return found ? found.value : '';
  }

  function extractJsonPayload(text) {
    const raw = String(text || '').trim();
    if (!raw) throw new Error('模型返回内容为空');
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1].trim() : raw;
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new Error('模型未返回有效 JSON，请检查模型是否支持视觉识谱或重试');
    }
    return JSON.parse(body.slice(start, end + 1));
  }

  async function callVisionApi({ config, dataUrl, prompt, signal }) {
    const baseUrl = String(config?.baseUrl || '').trim().replace(/\/+$/, '');
    const apiKey = String(config?.apiKey || '').trim();
    const model = String(config?.model || '').trim();
    if (!baseUrl) throw new Error('请先在右上角「AI 识谱设置」中填写接口地址（Base URL）');
    if (!apiKey) throw new Error('请先在右上角「AI 识谱设置」中填写 API Key');
    if (!model) throw new Error('请先在右上角「AI 识谱设置」中填写模型名称');

    const isNativeGemini = /generativelanguage\.googleapis\.com/i.test(baseUrl)
      && !/\/openai\b/i.test(baseUrl)
      && !/\/chat\/completions$/i.test(baseUrl);

    if (isNativeGemini) {
      const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
      const mimeType = m ? m[1] : 'image/jpeg';
      const b64 = m ? m[2] : dataUrl;
      const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: b64 } },
            ],
          }],
          generationConfig: { temperature: 0.1 },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        throw new Error(`Gemini 视觉接口调用失败：${msg}`);
      }
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.map(p => p?.text || '').join('\n').trim();
      return extractJsonPayload(text);
    }

    // OpenAI 兼容格式（含 Gemini OpenAI 兼容端点、通义千问、智谱、豆包等）
    const endpoint = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      signal,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || data?.message || `HTTP ${res.status}`;
      throw new Error(`视觉接口调用失败：${msg}`);
    }
    const content = data?.choices?.[0]?.message?.content;
    const text = Array.isArray(content)
      ? content.map(c => (typeof c === 'string' ? c : c?.text || '')).join('\n')
      : String(content || '');
    return extractJsonPayload(text);
  }

  async function recognizeScorePage({ file, parts, pageIndex, totalPages, config, signal }) {
    const cfg = config || getAiConfig();
    const dataUrl = await fileToCompressedDataUrl(file);
    const prompt = buildRecognitionPrompt(parts, pageIndex, totalPages);
    const parsed = await callVisionApi({ config: cfg, dataUrl, prompt, signal });

    const partsMap = {};
    const returned = Array.isArray(parsed?.parts) ? parsed.parts : [];
    parts.forEach((p, idx) => {
      const byId = returned.find(r => r && String(r.id || '').trim() === p.id);
      const byName = !byId && returned.find(r => r && p.name && String(r.name || '').trim() === p.name.trim());
      const byPos = !byId && !byName ? returned[idx] : null;
      const hit = byId || byName || byPos;
      partsMap[p.id] = hit && typeof hit.jianpu === 'string' ? hit.jianpu.trim() : '';
    });

    const detectedKey = normalizeKeyString(parsed?.key);
    const bpmNum = Number(parsed?.bpm);
    const detectedBpm = Number.isFinite(bpmNum) && bpmNum >= 30 && bpmNum <= 240 ? Math.round(bpmNum) : null;

    return { key: detectedKey, bpm: detectedBpm, partsMap };
  }

  // =========================================================================
  // 3. 简谱文本解析器
  //    支持：1-7 音符、0 休止、#/b 升降、' 高八度（可叠加）、, 低八度（可叠加）、
  //    - 延音线、. 附点（当前时值×1.5）、| 小节线、~ 同音连音线、
  //    (...) 八分 / ((...)) 十六分、_ / __ 减时、3[...] 或 t(...) 三连音
  // =========================================================================
  function normalizeJianpuText(raw) {
    return String(raw || '')
      .replace(/\/\/[^\n]*/g, ' ')
      .replace(/｜/g, '|')
      .replace(/（/g, '(')
      .replace(/）/g, ')')
      .replace(/【/g, '[')
      .replace(/】/g, ']')
      .replace(/[－—–]/g, '-')
      .replace(/[～〜]/g, '~')
      .replace(/[’‘′]/g, "'")
      .replace(/，/g, ',')
      .replace(/♯/g, '#')
      .replace(/♭/g, 'b')
      .replace(/·/g, '.');
  }

  function parseJianpu(rawText, options = {}) {
    const keyStr = options.key || '1=C';
    const bpm = Math.max(30, Math.min(240, Number(options.bpm) || 80));
    const beatSec = 60 / bpm;
    const keySemi = KEY_SEMITONE_MAP[keyStr] ?? 0;
    const rootMidi = 60 + keySemi; // 1=C -> C4 (60)

    const text = normalizeJianpuText(rawText);
    const events = [];
    const warnings = [];
    const groupStack = []; // { type: 'sub'|'triplet', factor: number, closeChar: ')'|']' }
    let tiePending = false;
    let i = 0;
    const n = text.length;

    while (i < n) {
      const ch = text[i];

      // 空白或小节线/反复符号忽略（不清除 tiePending，支持跨小节连音）
      if (/\s/.test(ch) || ch === '|' || ch === ':' || ch === ';') {
        i++;
        continue;
      }

      // 同音连音线（延音弧线）
      if (ch === '~') {
        tiePending = true;
        i++;
        continue;
      }

      // 三连音：3[...] 或 t(...) / T(...) / t[...]
      if (ch === '3' && i + 1 < n && text[i + 1] === '[') {
        groupStack.push({ type: 'triplet', factor: 1 / 3, closeChar: ']' });
        i += 2;
        continue;
      }
      if ((ch === 't' || ch === 'T') && i + 1 < n && (text[i + 1] === '(' || text[i + 1] === '[')) {
        const closeChar = text[i + 1] === '[' ? ']' : ')';
        groupStack.push({ type: 'triplet', factor: 1 / 3, closeChar });
        i += 2;
        continue;
      }

      if (ch === '(' || ch === '[') {
        groupStack.push({ type: 'sub', factor: 0.5, closeChar: ch === '[' ? ']' : ')' });
        i++;
        continue;
      }
      if (ch === ')' || ch === ']') {
        for (let k = groupStack.length - 1; k >= 0; k--) {
          if (groupStack[k].closeChar === ch) {
            groupStack.splice(k, 1);
            break;
          }
        }
        i++;
        continue;
      }

      // 延音线 '-'：延长上一个音符/休止符 1 拍（若紧跟附点 '.' 则加 1.5 拍）
      if (ch === '-') {
        tiePending = false;
        i++;
        let addBeats = 1;
        if (i < n && text[i] === '.') {
          addBeats = 1.5;
          i++;
        }
        if (events.length) {
          events[events.length - 1].beats += addBeats;
        } else {
          events.push({ type: 'rest', midi: 0, freq: 0, beats: addBeats });
        }
        continue;
      }

      // 独立附点（例如写成 "5 - ." 时对前一个事件加半拍）
      if (ch === '.') {
        i++;
        if (events.length) {
          events[events.length - 1].beats += 0.5;
        }
        continue;
      }

      // 解析音符或休止符：可选前置升降号/低高八度 + 数字 0-7 + 后置八度/减时线/附点
      const startPos = i;
      let acc = 0;
      let octShift = 0;

      // 允许前置升降号与前置八度点（例如 #4、b7、,5、'1）
      while (i < n) {
        if (text[i] === '#') { acc += 1; i++; }
        else if (text[i] === 'b') { acc -= 1; i++; }
        else if (text[i] === "'") { octShift += 1; i++; }
        else if (text[i] === ',') { octShift -= 1; i++; }
        else break;
      }

      if (i >= n || !/[0-7]/.test(text[i])) {
        // 无法识别的字符，跳过避免死循环
        if (i === startPos) i++;
        continue;
      }

      const digit = Number(text[i]);
      i++;

      // 后置修饰符：八度点 ' / ,，减时下划线 _，附点 .
      let underlines = 0;
      let dots = 0;
      while (i < n) {
        const c = text[i];
        if (c === "'") { octShift += 1; i++; }
        else if (c === ',') { octShift -= 1; i++; }
        else if (c === '_') { underlines += 1; i++; }
        else if (c === '.') { dots += 1; i++; }
        else break;
      }

      let beats = 1;
      for (const g of groupStack) beats *= g.factor;
      if (underlines > 0) beats *= Math.pow(0.5, Math.min(4, underlines));
      if (dots === 1) beats *= 1.5;
      else if (dots >= 2) beats *= 1.75;

      const wasTied = tiePending;
      tiePending = false;

      if (digit === 0) {
        if (wasTied && events.length && events[events.length - 1].type === 'rest') {
          events[events.length - 1].beats += beats;
        } else {
          events.push({ type: 'rest', midi: 0, freq: 0, beats });
        }
      } else {
        const midi = Math.max(21, Math.min(108, rootMidi + MAJOR_SCALE[digit - 1] + acc + octShift * 12));
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        const prev = events.length ? events[events.length - 1] : null;
        if (wasTied && prev && prev.type === 'note' && prev.midi === midi) {
          prev.beats += beats;
        } else {
          events.push({ type: 'note', midi, freq, beats });
        }
      }
    }

    if (groupStack.length > 0) {
      warnings.push('存在未闭合的减时/三连音括号，已自动按当前时值层级处理');
    }

    let curBeat = 0;
    let noteCount = 0;
    for (const ev of events) {
      ev.startBeat = curBeat;
      ev.startSec = curBeat * beatSec;
      ev.durationSec = ev.beats * beatSec;
      curBeat += ev.beats;
      if (ev.type === 'note') noteCount++;
    }

    return {
      events,
      totalBeats: curBeat,
      totalSec: curBeat * beatSec,
      noteCount,
      bpm,
      key: keyStr,
      warnings,
    };
  }

  // =========================================================================
  // 4. 纯本地 Web Audio API OfflineAudioContext 柔和钢琴音色合成器
  // =========================================================================
  function createHammerNoiseBuffer(ctx) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.018));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 2.2);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    return buf;
  }

  async function renderPianoBuffer(rawText, options = {}) {
    const parsed = parseJianpu(rawText, options);
    if (!parsed.events.length || parsed.totalSec <= 0) {
      throw new Error('请先输入有效的简谱内容（如 1 2 3 4 | 5 - |）');
    }
    if (parsed.totalSec > 900) {
      throw new Error('单条简谱合成时长超过 15 分钟，请检查速度（BPM）或延音线');
    }

    const sampleRate = options.sampleRate || 32000;
    const tailSec = 0.65;
    const totalLength = Math.ceil((parsed.totalSec + tailSec) * sampleRate);
    const OfflineAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OfflineAC) throw new Error('当前浏览器不支持 OfflineAudioContext 音频合成');

    const ctx = new OfflineAC(1, totalLength, sampleRate);

    // 柔和温暖的主母线：低通滤波器 + 柔和压缩器
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 4600;
    lowpass.Q.value = 0.65;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.86;

    lowpass.connect(comp);
    comp.connect(masterGain);
    masterGain.connect(ctx.destination);

    const hammerBuf = createHammerNoiseBuffer(ctx);

    // 根据音高调整泛音权重，低音丰满、高音清亮柔和
    const baseHarmonics = [
      { ratio: 1, amp: 1.0, detune: 0, decayMul: 1.0 },
      { ratio: 2, amp: 0.44, detune: 0.4, decayMul: 0.82 },
      { ratio: 3, amp: 0.21, detune: -0.5, decayMul: 0.68 },
      { ratio: 4, amp: 0.10, detune: 0.8, decayMul: 0.55 },
      { ratio: 5, amp: 0.048, detune: -0.7, decayMul: 0.44 },
      { ratio: 6, amp: 0.022, detune: 1.1, decayMul: 0.36 },
    ];

    for (const ev of parsed.events) {
      if (ev.type !== 'note') continue;
      const t0 = ev.startSec + 0.015;
      const dur = Math.max(0.04, ev.durationSec);
      const releaseSec = Math.min(0.11, Math.max(0.055, dur * 0.22));
      const noteEnd = t0 + dur + releaseSec;

      // 高音略减高次泛音，避免刺耳
      const pitchBrightness = Math.max(0.35, Math.min(1.15, 1.05 - (ev.midi - 60) * 0.015));

      const voiceGain = ctx.createGain();
      voiceGain.connect(lowpass);

      // 自然钢琴包络：快速起音 -> 指数自然衰减 -> 止音器柔和释放
      const peak = 0.46;
      const sustainLevel = Math.max(0.08, peak * Math.exp(-dur * 0.72));
      voiceGain.gain.setValueAtTime(0.0001, t0);
      voiceGain.gain.linearRampToValueAtTime(peak, t0 + 0.007);
      voiceGain.gain.exponentialRampToValueAtTime(sustainLevel, t0 + dur);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);

      // 叠加泛音正弦波（带钢琴弦轻微失谐与泛音独立衰减）
      for (const h of baseHarmonics) {
        const f = ev.freq * h.ratio;
        if (f >= sampleRate * 0.46) continue;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t0);
        if (h.detune) osc.detune.setValueAtTime(h.detune, t0);

        const hg = ctx.createGain();
        const hAmp = h.amp * (h.ratio === 1 ? 1 : pitchBrightness);
        hg.gain.setValueAtTime(hAmp, t0);
        if (h.ratio > 1) {
          hg.gain.exponentialRampToValueAtTime(Math.max(0.0005, hAmp * 0.18), t0 + dur * h.decayMul + 0.05);
        }
        osc.connect(hg);
        hg.connect(voiceGain);
        osc.start(t0);
        osc.stop(noteEnd + 0.015);
      }

      // 极轻微的琴槌击弦瞬态，提升清脆度与颗粒感
      const noise = ctx.createBufferSource();
      noise.buffer = hammerBuf;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.value = Math.min(3400, Math.max(900, ev.freq * 3.2));
      nFilter.Q.value = 1.6;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.028, t0);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.018);
      noise.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(lowpass);
      noise.start(t0);
      noise.stop(t0 + 0.02);
    }

    const buffer = await ctx.startRendering();

    // 温和峰值归一化（防止削波同时保证音量充足）
    const chData = buffer.getChannelData(0);
    let maxAbs = 0;
    for (let i = 0; i < chData.length; i++) {
      const a = Math.abs(chData[i]);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs > 0.001) {
      const scale = Math.min(1.8, 0.88 / maxAbs);
      for (let i = 0; i < chData.length; i++) {
        chData[i] = Math.max(-0.98, Math.min(0.98, chData[i] * scale));
      }
    }

    return { buffer, parsed };
  }

  // 编码单声道 16-bit PCM WAV
  function encodeMonoWav(audioBuffer) {
    const ch = audioBuffer.getChannelData(0);
    const numSamples = ch.length;
    const sampleRate = audioBuffer.sampleRate;
    const dataSize = numSamples * 2;
    const ab = new ArrayBuffer(44 + dataSize);
    const view = new DataView(ab);

    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);         // PCM chunk size
    view.setUint16(20, 1, true);          // PCM format
    view.setUint16(22, 1, true);          // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);          // block align
    view.setUint16(34, 16, true);         // bits per sample
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  // =========================================================================
  // 5. 本地试听播放器（互斥：同一时间仅试听一条）
  // =========================================================================
  let previewCtx = null;
  let previewSource = null;
  let previewEndCb = null;

  function stopPreview() {
    if (previewSource) {
      try { previewSource.onended = null; previewSource.stop(); previewSource.disconnect(); } catch {}
      previewSource = null;
    }
    if (typeof previewEndCb === 'function') {
      const cb = previewEndCb;
      previewEndCb = null;
      try { cb(); } catch {}
    }
  }

  function playPreviewBuffer(buffer, onEnded) {
    stopPreview();
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!previewCtx) {
      try { previewCtx = new AC({ latencyHint: 'playback' }); }
      catch { previewCtx = new AC(); }
    }
    if (previewCtx.state === 'suspended') previewCtx.resume().catch(() => {});

    const src = previewCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(previewCtx.destination);
    previewSource = src;
    previewEndCb = onEnded || null;
    src.onended = () => {
      if (previewSource === src) {
        previewSource = null;
        const cb = previewEndCb;
        previewEndCb = null;
        if (typeof cb === 'function') cb();
      }
    };
    src.start(0);
  }

  // 暴露到全局（仅服务合唱专栏）
  const api = {
    AI_PRESETS,
    KEY_OPTIONS,
    getAiConfig,
    saveAiConfig,
    clearAiKey,
    recognizeScorePage,
    parseJianpu,
    renderPianoBuffer,
    encodeMonoWav,
    playPreviewBuffer,
    stopPreview,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.ChoralPianoSynth = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
