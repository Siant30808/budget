/* 機器人形象本體（取自「機器人_虛擬形象.html」，已移除 App 用不到的語音功能）
   用法：const robo = createRobo(canvas, { helmet: 'robot-helmet.webp' });
         robo.setEmotion('happy')；setEmotion('auto') 回到待機表情 */
function createRobo(canvas, options) {
  const opts = options || {};
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STATES = ['idle', 'listen', 'think', 'speak'];
  const IDLE_PATTERN = ['a', 'e', 'i', 'o', 'u', 'a', 'o', 'e'];
  const VOWEL_KICK = { a: 52, o: 44, e: 36, i: 32, u: 26 };

  let state = 'idle';
  let emotion = 'auto';
  let vol = 0;
  let live = false;
  let vowelLock = false;
  let speakTimer = null;
  let emitRaf = null;
  let lastEmit = 0;
  let lastVowelSwitch = 0;
  let popFlip = false;
  let textRun = null;

  let spectrum = null; // 有真實聲音時的即時頻譜

  let roboRaf = null;
  let pop = 0;        // 每個字的彈跳強度，1 往 0 衰減
  let swing = 0;      // 頭部彈性擺動（角度）
  let swingVel = 0;

  /* ---------------------------------------------------------
     表情設定：改這裡就能調整顏色、燈號與速度
     eye／mouth：圖案；top、bottom：眼睛上下漸層色；line：嘴巴顏色
     bg：螢幕底色三色；lamp：燈色；period：呼吸一次的秒數；mode：燈號節奏
     --------------------------------------------------------- */
  const LOOKS = {
    // 四種狀態的預設表情
    idle:     { eye: 'ring', mouth: 'smile', top: '#7CF5FF', bottom: '#4FC3FF', line: '#8FF3FF', bg: ['#0B2A4A', '#141238', '#1E7FA8'], lamp: '#35C8FF', period: 4.2, mode: 'breath' },
    listen:   { eye: 'ring', mouth: 'bars',  top: '#8CFFD9', bottom: '#3DE8B0', line: '#7CFFD0', bg: ['#063B3F', '#0C1F3D', '#17A08A'], lamp: '#2BF0A8', period: 1.8, mode: 'breath', tilt: -4 },
    think:    { eye: 'look', mouth: 'dots',  top: '#C9B2FF', bottom: '#8E8BFF', line: '#C9B2FF', bg: ['#1C1650', '#2A1147', '#5A48C8'], lamp: '#9A6BFF', period: 1.5, mode: 'chase', tilt: 5 },
    speak:    { eye: 'ring', mouth: 'smile', top: '#FFE27A', bottom: '#FFB43D', line: '#FFE48C', bg: ['#123058', '#38154E', '#2E7DB8'], lamp: '#FFC02E', period: 2.4, mode: 'breath' },
    // 可指定的情緒
    happy:    { eye: 'arc',      mouth: 'grin',  top: '#FFE66B', bottom: '#FFB23E', line: '#FFE66B', bg: ['#1E4C7C', '#6A2A6C', '#E07A4A'], lamp: '#FFC62E', period: 1.9, mode: 'breath' },
    cute:     { eye: 'ring',     mouth: 'cat',   top: '#FF7FC4', bottom: '#FFE05C', line: '#FFE27A', bg: ['#1D4E86', '#7A1C80', '#C23BA8'], lamp: '#FF6FC0', period: 2.6, mode: 'breath', whisker: 1 },
    wink:     { eye: 'wink',     mouth: 'smirk', top: '#FF8AC0', bottom: '#FFD84F', line: '#FFDF66', bg: ['#8A3A7A', '#5B2A78', '#F08A6A'], lamp: '#FF9A3D', period: 2.0, mode: 'alt', whisker: 1, tilt: 4 },
    love:     { eye: 'heart',    mouth: 'smile', top: '#FF9AC4', bottom: '#FF4F86', line: '#FFC2DA', bg: ['#4A1450', '#2E1048', '#A82C68'], lamp: '#FF4F8B', period: 1.3, mode: 'heart' },
    surprise: { eye: 'big',      mouth: 'o',     top: '#B8FFF6', bottom: '#5FF0E4', line: '#A6FFF2', bg: ['#1C7C86', '#43408A', '#4FD0C4'], lamp: '#A8FFF4', period: 0.9, mode: 'breath', lift: -7 },
    confused: { eye: 'question', mouth: 'flat',  top: '#A6F1FF', bottom: '#6FC6FF', line: '#A6F1FF', bg: ['#1D3A86', '#3A2A80', '#3E86D8'], lamp: '#7F8CFF', period: 2.2, mode: 'alt', tilt: 7 },
    sad:      { eye: 'sad',      mouth: 'frown', top: '#8FC4FF', bottom: '#4F86F0', line: '#8FC4FF', bg: ['#122A5C', '#17123E', '#2F5AA8'], lamp: '#3F78FF', period: 6.0, mode: 'breath', peak: 0.65, lift: 7 },
    sleepy:   { eye: 'line',     mouth: 'zzz',   top: '#9FB4FF', bottom: '#7F92E8', line: '#9FB4FF', bg: ['#101A44', '#1A1036', '#2C3A86'], lamp: '#5A62D8', period: 7.5, mode: 'breath', peak: 0.5, lift: 6, tilt: -5 },
    angry:    { eye: 'angry',    mouth: 'frown', top: '#FF6A6A', bottom: '#FF2F5B', line: '#FFC24A', bg: ['#5A0F2C', '#150A24', '#E0263A'], lamp: '#FF2A2A', period: 0.75, mode: 'breath', shake: 1 }
  };
  const EMOTIONS = ['auto', 'happy', 'cute', 'wink', 'love', 'surprise', 'confused', 'sad', 'sleepy', 'angry'];

  function setEmotion(name) {
    if (!EMOTIONS.includes(name)) return;
    if (name !== emotion) impulse(popFlip ? 45 : -45);
    popFlip = !popFlip;
    emotion = name;
    blinkAt = performance.now() + 1800;
    emit('Emotion', name);
  }

  function impulse(kickVel) {
    swingVel += kickVel * 0.45;
  }

  function emit(name, detail) {
    if (typeof opts['on' + name] === 'function') opts['on' + name](detail);
  }

  function triggerSpeakBounce(vowel) {
    if (state !== 'speak' || reduceMotion.matches) return;
    popFlip = !popFlip;
    pop = 1;

    const kick = VOWEL_KICK[vowel] || 34;
    impulse(popFlip ? kick : -kick);
  }

  function setVowel(v, o) {
    if (o && 'lock' in o) vowelLock = !!o.lock;
    if (vowelLock) stopIdleSpeech(); // 鎖定時停掉自動輪播，才會停在指定的發音
    if (v) {
      canvas.dataset.vowel = v;
      triggerSpeakBounce(v);
    } else {
      delete canvas.dataset.vowel;
    }
    emit('Vowel', v || '');
  }

  function startIdleSpeech() {
    stopIdleSpeech();
    if (live || vowelLock || textRun || state !== 'speak') return;
    let i = 0;
    setVowel(IDLE_PATTERN[0]);
    speakTimer = setInterval(() => {
      i = (i + 1) % IDLE_PATTERN.length;
      setVowel(IDLE_PATTERN[i]);
    }, 190);
  }

  function stopIdleSpeech() {
    if (speakTimer) clearInterval(speakTimer);
    speakTimer = null;
  }

  function setState(next) {
    if (!STATES.includes(next)) return;
    const prev = state;
    state = next;
    STATES.forEach((s) => canvas.classList.toggle('st-' + s, s === next));

    if (prev !== next) {
      impulse(next === 'listen' ? -85 : next === 'think' ? 65 : 35);
    }

    if (next === 'speak') {
      startIdleSpeech();
    } else {
      stopIdleSpeech();
      pop = 0;
      vowelLock = false;
      setVowel('');
    }
    emit('State', next);
  }

  function setLive(on) {
    live = !!on;
    canvas.classList.toggle('audio-live', live);
    if (live) {
      stopIdleSpeech();
      startEmitter();
    } else {
      stopEmitter();
      vol = 0;
      canvas.style.setProperty('--vol', '0');
      if (state === 'speak') startIdleSpeech();
    }
  }

  function setVolume(v, highFreqRatio) {
    const prevVol = vol;
    vol = Math.min(1, Math.max(0, Number(v) || 0));
    canvas.style.setProperty('--vol', vol.toFixed(3));

    if (live && state === 'listen' && vol - prevVol > 0.18) {
      impulse((Math.random() > 0.5 ? 1 : -1) * (vol - prevVol) * 120);
    }

    if (live) updateVowelFromAudio(vol, highFreqRatio == null ? null : highFreqRatio);
    emit('Volume', vol);
  }

  function updateVowelFromAudio(v, hf) {
    if (state !== 'speak' || vowelLock || textRun) return;
    const now = performance.now();
    if (v < 0.06) { setVowel(''); return; }
    if (now - lastVowelSwitch < 130) return;
    lastVowelSwitch = now;
    if (hf !== null) {
      if (hf > 0.42) setVowel(v > 0.45 ? 'e' : 'i');
      else if (v > 0.55) setVowel('a');
      else if (v > 0.25) setVowel('o');
      else setVowel('u');
    } else {
      if (v > 0.62) setVowel('a');
      else if (v > 0.42) setVowel(Math.random() > 0.45 ? 'o' : 'e');
      else if (v > 0.22) setVowel(Math.random() > 0.5 ? 'i' : 'e');
      else setVowel('u');
    }
  }

  function startEmitter() {
    if (emitRaf) return;
    const loop = (now) => {
      if (state === 'listen' && vol > 0.04 && !reduceMotion.matches) {
        if (now - lastEmit >= 520 - vol * 300) {
          if (vol > 0.3) pop = Math.max(pop, vol * 0.5); // 客人說話時頭輕輕點一下
          lastEmit = now;
        }
      }
      emitRaf = requestAnimationFrame(loop);
    };
    emitRaf = requestAnimationFrame(loop);
  }

  function stopEmitter() {
    if (emitRaf) cancelAnimationFrame(emitRaf);
    emitRaf = null;
  }

  /* =========================================================
     LED 螢幕＋頭盔＋呼吸燈
     座標沿用頭盔原圖縮成 500×500 的位置
     ========================================================= */
  const ctx = canvas.getContext('2d');
  const VIEW = 470;               // 畫面涵蓋的範圍
  const CX = 249.5, CY = 251;     // 頭盔中心
  const COLS = 61, ROWS = 43;     // LED 顆數
  const PITCH = 4.9;              // LED 間距
  const SX = CX - COLS * PITCH / 2, SY = 274 - ROWS * PITCH / 2;
  const MID = 30;                 // 螢幕中央那一欄
  const EYE_Y = 18, EYE_DX = 14, MOUTH_Y = 32;
  const WHITE = [255, 255, 255];

  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  for (const k in LOOKS) {
    const l = LOOKS[k];
    ['top', 'bottom', 'line', 'lamp'].forEach((p) => { l[p] = hex(l[p]); });
    l.bg = l.bg.map(hex).map((c, i) => c.map((v) => Math.min(255, v * (i === 2 ? 1.08 : 1.4))));
  }
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;

  const cur = new Float32Array(COLS * ROWS * 3);
  const tgt = new Float32Array(COLS * ROWS * 3);
  const bg = LOOKS.idle.bg.map((c) => c.slice());
  let lampColor = LOOKS.idle.lamp.slice();
  let lampPhase = 0;
  let lamps = [0.2, 0.2, 0.2, 0.2]; // 額頭、左耳、右耳、下巴
  let tilt = 0, lift = 0;
  let blinkAt = performance.now() + 2500;
  let gazeX = 0, gazeY = 0, gazeTX = 0, gazeTY = 0, gazeAt = 0;
  let lastFrame = performance.now();

  const helmet = new Image();
  helmet.src = opts.helmet || '';

  // 未點亮的 LED 顆粒與發光用的小畫布，只建立一次
  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const dots = makeCanvas(COLS * 12, ROWS * 12);
  (function () {
    const d = dots.getContext('2d');
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      d.fillStyle = 'rgba(2,6,20,0.26)';
      d.fillRect(x * 12, y * 12, 12, 12);
      d.clearRect(x * 12 + 1.5, y * 12 + 1.5, 9, 9);
      d.fillStyle = 'rgba(190,220,255,0.055)';
      d.fillRect(x * 12 + 1.5, y * 12 + 1.5, 9, 9);
    }
  })();
  const glow = makeCanvas(COLS, ROWS), glowCtx = glow.getContext('2d');
  const glowData = glowCtx.createImageData(COLS, ROWS);
  const leds = makeCanvas(COLS * 10, ROWS * 10), ledCtx = leds.getContext('2d');
  const mask = makeCanvas(COLS * 10, ROWS * 10);
  (function () {
    const m = mask.getContext('2d');
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) m.fillRect(x * 10 + 1, y * 10 + 1, 8, 8);
  })();
  const wide = makeCanvas(15, 11), wideCtx = wide.getContext('2d');

  const stars = Array.from({ length: 34 }, (_, i) => ({
    x: SX + ((i * 73.7) % 100) / 100 * COLS * PITCH, y: SY + ((i * 41.3 + 13) % 100) / 100 * ROWS * PITCH,
    r: 0.4 + (i % 5) * 0.16, p: i * 1.7
  }));

  // ---- 畫 LED ----
  function led(x, y, c, a) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return;
    const i = (y * COLS + x) * 3, k = a == null ? 1 : a;
    for (let n = 0; n < 3; n++) tgt[i + n] = Math.max(tgt[i + n], c[n] * k);
  }

  function shade(l, y, cy, r) {
    return mix(l.top, l.bottom, Math.max(0, Math.min(1, (y - cy + r) / (2 * r))));
  }

  // 圓眼。open：張開程度；cut(x, y) 回傳 true 的地方被眼皮蓋住
  function ringEye(l, cx, cy, r, open, shine, cut) {
    if (open < 0.24) {
      for (let x = -r; x <= r; x++) for (let y = 0; y < 2; y++) led(cx + x, cy + y, l.bottom);
      return;
    }
    for (let y = -Math.ceil(r) - 1; y <= r + 1; y++) for (let x = -Math.ceil(r) - 1; x <= r + 1; x++) {
      const d = Math.hypot(x, y / open);
      if (d > r + 0.35 || (cut && cut(x, y))) continue;
      led(cx + x, cy + y, shade(l, cy + y, cy, r), d > r - 1.75 ? 1 : 0.13);
    }
    if (shine && open > 0.7) {
      const hx = cx - 3 + gazeX, hy = cy - 3 + gazeY;
      [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1]].forEach(([a, b]) => led(hx + a, hy + b, WHITE, 0.95));
      led(cx + 2 + gazeX, cy + 3 + gazeY, WHITE, 0.6);
      led(cx + 3 + gazeX, cy + 2 + gazeY, WHITE, 0.8);
    }
  }

  function curve(x0, x1, f, c, thick) {
    for (let x = x0; x <= x1; x++) for (let k = 0; k < (thick || 1); k++) led(MID + x, f(x) + k, c);
  }

  function stroke(ax, ay, bx, by, c) {
    const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let i = 0; i <= n; i++) {
      const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n;
      led(x, y, c(y)); led(x, y + 1, c(y));
    }
  }

  function glyph(rows, x0, y0, c, a) {
    rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === '#') led(x0 + x, y0 + y, c(y0 + y), a); });
  }
  const QUESTION = ['..#####..', '.#######.', '##.....##', '##.....##', '.......##', '.....###.', '....##...', '....##...', '....##...', '.........', '....##...', '....##...'];
  const QUESTION_S = ['.##.', '#..#', '...#', '..#.', '..#.', '....', '..#.'];
  const ZED = ['####', '..#.', '.#..', '####'];

  // 愛心：左右對稱的點陣圖，跳動時整顆放大一圈
  const HEARTS = [
    ['..##...##..', '.####.####.', '###########', '###########', '###########', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....'],
    ['..###...###..', '.#####.#####.', '#############', '#############', '#############', '#############', '.###########.', '..#########..', '...#######...', '....#####....', '.....###.....', '......#......']
  ];
  function heart(l, cx, cy, big) {
    const h = HEARTS[big ? 1 : 0], r = big ? 6 : 5;
    glyph(h, cx - r, cy - r, (y) => shade(l, y, cy, 6));
    led(cx - 3, cy - 3, WHITE); led(cx - 2, cy - 3, WHITE); led(cx - 3, cy - 2, WHITE, 0.9);
  }
  function drawEyes(l, t, open) {
    const L = MID - EYE_DX, R = MID + EYE_DX, still = reduceMotion.matches;
    switch (l.eye) {
      case 'ring': [L, R].forEach((x) => ringEye(l, x, EYE_Y, 7, open, true)); break;
      case 'look': {
        // 往右上看，兩眼一大一小
        ringEye(l, L, EYE_Y - 1, 6, open, false); ringEye(l, R, EYE_Y - 1, 7, open, false);
        if (open > 0.7) [L + 2, R + 2].forEach((x) => { for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) led(x + a, EYE_Y - 5 + b, WHITE, 0.95); });
        break;
      }
      case 'big': { const r = still ? 8 : 7.6 + 0.6 * Math.sin(t * 7); [L, R].forEach((x) => ringEye(l, x, EYE_Y, r, 1, false)); break; }
      case 'arc': [-EYE_DX, EYE_DX].forEach((dx) => { for (let x = -7; x <= 7; x++) { const y = EYE_Y + 3 - 7 * Math.sqrt(1 - (x / 7.6) * (x / 7.6)); for (let k = 0; k < 3; k++) led(MID + dx + x, y + k, shade(l, y + k, EYE_Y, 5)); } }); break;
      case 'wink': {
        ringEye(l, L, EYE_Y, 7, open, true);
        const c = (y) => shade(l, y, EYE_Y, 6);
        stroke(R + 6, EYE_Y - 6, R - 6, EYE_Y - 0.5, c); stroke(R - 6, EYE_Y, R + 6, EYE_Y + 5, c);
        break;
      }
      case 'heart': { const big = !still && beat(lampPhase) > 0.4; [L, R].forEach((x) => heart(l, x, EYE_Y, big)); break; }
      case 'question': {
        ringEye(l, L, EYE_Y, 7, open, true);
        const b = still ? 0 : Math.round(Math.sin(t * 2.6));
        glyph(QUESTION, R - 4, EYE_Y - 6 + b, (y) => shade(l, y, EYE_Y, 6));
        glyph(QUESTION_S, 51, 29 - b, () => l.bottom, 0.75);
        break;
      }
      case 'line': [L, R].forEach((x) => { for (let i = -6; i <= 6; i++) { led(x + i, EYE_Y + 1 + (Math.abs(i) > 4 ? 0 : 1), l.top); led(x + i, EYE_Y + 2 + (Math.abs(i) > 4 ? 0 : 1), l.bottom, 0.8); } }); break;
      case 'sad': {
        [[L, 1], [R, -1]].forEach(([x, d]) => ringEye(l, x, EYE_Y + 1, 6.6, open, true, (a, b) => b < -3.4 - a * d * 0.45));
        [[L, 1], [R, -1]].forEach(([x, d]) => { for (let i = -7; i <= 7; i++) led(x + i, EYE_Y - 3.6 - i * d * 0.45, l.top); });
        if (!still) { const f = (t * 0.55) % 1; [0, 1, 2].forEach((k) => led(L - 3, EYE_Y + 9 + f * 9 - k, mix(l.top, WHITE, 0.4), (1 - f) * (1 - k * 0.25))); led(L - 4, EYE_Y + 9 + f * 9, l.top, 1 - f); led(L - 2, EYE_Y + 9 + f * 9, l.top, 1 - f); }
        break;
      }
      case 'angry':
        [[L, 1], [R, -1]].forEach(([x, d]) => {
          ringEye(l, x, EYE_Y, 7, 0.95, true, (a, b) => b < -2.2 + a * d * 0.55);
          for (let i = -8; i <= 7; i++) for (let k = 0; k < 2; k++) led(x + i * d, EYE_Y - 3 + i * 0.55 + k, l.top);
        });
        break;
    }
    if (l.whisker) [[4, 1], [56, -1]].forEach(([x, d]) => {
      [[0, 0], [1, 0], [2, 0], [3, 1], [2, 3], [3, 3], [0, 6], [1, 6], [2, 5], [3, 5]].forEach(([a, b]) => led(x + a * d, 26 + b, mix(l.top, WHITE, 0.55), 0.6));
    });
  }

  function blobMouth(l, rx, ry) {
    for (let y = -7; y <= 7; y++) for (let x = -10; x <= 10; x++) {
      const d = Math.pow(Math.abs(x) / rx, 2.4) + Math.pow(Math.abs(y) / ry, 2.4);
      if (d > 1.08) continue;
      const inner = Math.pow(Math.abs(x) / Math.max(0.4, rx - 1.5), 2.4) + Math.pow(Math.abs(y) / Math.max(0.4, ry - 1.5), 2.4);
      led(MID + x, MOUTH_Y + y, l.line, inner > 1 ? 1 : 0.22);
    }
  }
  const MOUTH_SIZE = { a: [6.6, 5.2], i: [8.6, 2.3], u: [2.8, 2.7], e: [7.2, 3.5], o: [4.2, 5.2] };

  function drawMouth(l, t) {
    const still = reduceMotion.matches, c = l.line, y0 = MOUTH_Y;
    if (state === 'speak') {
      const m = MOUTH_SIZE[canvas.dataset.vowel];
      if (m) { const g = live ? 0.75 + vol * 0.4 : 0.9 + pop * 0.18; blobMouth(l, m[0], m[1] * g); return; }
    }
    // 聆聽、思考時嘴巴固定顯示聲波與等待點，讓客人看得出現在輪到誰
    const kind = state === 'listen' ? 'bars' : state === 'think' ? 'dots' : l.mouth;
    switch (kind) {
      case 'bars':
        for (let i = -7; i <= 7; i++) {
          let e = still ? 0.35 : 0.22 + 0.2 * (1 + Math.sin(t * 5 + i * 0.9)) * (1 - Math.abs(i) / 11);
          if (live) e = spectrum ? spectrum[1 + Math.round(Math.pow(Math.abs(i) / 7, 1.4) * spectrum.length * 0.4)] / 255 * Math.min(1, vol * 3) : vol * (0.45 + 0.55 * Math.abs(Math.sin(t * 9 + i * 2.1)));
          const h = Math.round(e * 6);
          for (let k = -h; k <= h; k++) led(MID + i * 2, y0 + k, c, 1 - Math.abs(k) * 0.06);
        }
        break;
      case 'dots':
        [-6, 0, 6].forEach((x, i) => { const p = still ? 0.7 : 0.5 + 0.5 * Math.sin(t * 5 - i * 1.1); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) led(MID - 1 + x + a, y0 - 1 - Math.round(p * 1.4) + b, c, 0.25 + 0.75 * p); });
        break;
      case 'smile': curve(-6, 6, (x) => y0 + 2 - 3.4 * (x / 6) * (x / 6), c, 2); break;
      case 'grin':
        for (let y = 0; y <= 6; y++) for (let x = -8; x <= 8; x++) {
          const w = 8.3 * Math.sqrt(Math.max(0, 1 - Math.pow(y / 6.6, 2)));
          if (Math.abs(x) <= w) led(MID + x, y0 - 2 + y, c, y === 0 || Math.abs(x) > w - 1.6 || y > 4.6 ? 1 : 0.25);
        }
        break;
      case 'cat':
        curve(-7, 7, (x) => y0 + 3 * Math.sqrt(Math.max(0, 1 - Math.pow((Math.abs(x) - 3.5) / 3.7, 2))), c, 1);
        led(MID, y0 - 1, c); led(MID - 7, y0 - 1, c); led(MID + 7, y0 - 1, c);
        [-1, 0, 1].forEach((x) => led(MID + x, y0 - 5, l.top)); led(MID, y0 - 4, l.top);
        break;
      case 'smirk': curve(-7, 5, () => y0 + 2, c, 1); [0, 1, 2].forEach((k) => led(MID + 5 + (k > 1 ? 1 : 0), y0 + 1 - k, c)); led(MID + 7, y0 - 2, c); break;
      case 'flat': curve(-5, 5, () => y0 + 1, c, 2); break;
      case 'frown': curve(-5, 5, (x) => y0 - 1 + 3.6 * (x / 5) * (x / 5), c, 2); break;
      case 'o': blobMouth(l, 3.6, 4.6); break;
      case 'zzz': {
        curve(-2, 2, () => y0 + 1, c, 1);
        const f = still ? 0.4 : (t * 0.35) % 1;
        glyph(ZED, 48, 9 - f * 4, () => l.top, Math.sin(f * Math.PI));
        const g = still ? 0.2 : (t * 0.35 + 0.5) % 1;
        glyph(ZED, 53, 12 - g * 4, () => l.top, 0.7 * Math.sin(g * Math.PI));
        break;
      }
    }
  }

  // ---- 呼吸燈 ----
  function beat(p) {
    const f = p - Math.floor(p), b = (c) => Math.exp(-Math.pow((f - c) / 0.075, 2));
    return Math.min(1, b(0.15) + 0.75 * b(0.38));
  }
  function lampTargets(l) {
    if (reduceMotion.matches) return [0.7, 0.7, 0.7, 0.7];
    const br = (off) => 0.5 - 0.5 * Math.cos((lampPhase + off) * Math.PI * 2);
    const top = l.peak || 1;
    const span = (v) => 0.12 + (top - 0.12) * v;
    if (state === 'speak') { const v = 0.28 + 0.72 * Math.min(1, pop * 0.9 + (live ? vol : 0)); return [v, v, v, v]; }
    if (state === 'listen' && live) { const v = 0.22 + 0.78 * Math.min(1, vol * 1.2); return [v * 0.8, v, v, v * 0.8]; }
    if (l.mode === 'chase') { const s = (o) => span(Math.pow(br(o), 2.2)); return [s(0), s(-0.25), s(-0.25), s(-0.5)]; }
    if (l.mode === 'alt') return [span(br(0.25)), span(br(0)), span(br(0.5)), span(br(0.25))];
    if (l.mode === 'heart') { const v = span(beat(lampPhase)); return [v, v, v, v]; }
    const v = span(br(0)); return [v, v, v, v];
  }

  // 燈在頭盔後面的形狀，比挖空處略大，由頭盔邊緣自然遮住
  function lampShapes() {
    const ear = (m) => {
      const X = (x) => m ? CX * 2 - x : x;
      const p = new Path2D();
      p.moveTo(X(44.0), 217); p.lineTo(X(47.6), 214.5); p.lineTo(X(49.2), 262); p.lineTo(X(49.2), 313.5); p.lineTo(X(45.6), 311); p.closePath();
      return p;
    };
    const f = new Path2D(); f.rect(204, 126, 91, 24);
    const c = new Path2D(); c.rect(224, 397, 51, 15);
    return [f, ear(false), ear(true), c];
  }
  const SHAPES = lampShapes();
  // 光暈中心：x、y、水平半徑、垂直半徑
  const HALO = [[249.5, 138, 78, 34], [47, 264, 30, 74], [452, 264, 30, 74], [249.5, 405, 52, 24]];

  const screenPath = new Path2D();
  for (let i = 0; i <= 120; i++) {
    const a = i / 120 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), n = 2 / 2.7;
    const x = CX + 153 * Math.sign(c) * Math.pow(Math.abs(c), n), y = 274 + 108 * Math.sign(s) * Math.pow(Math.abs(s), n);
    if (i) screenPath.lineTo(x, y); else screenPath.moveTo(x, y);
  }

  function halo(i, a, k) {
    const h = HALO[i];
    ctx.save();
    ctx.translate(h[0], h[1]); ctx.scale(h[2] * k, h[3] * k);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgba(lampColor, a)); g.addColorStop(0.45, rgba(lampColor, a * 0.45)); g.addColorStop(1, rgba(lampColor, 0));
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function drawScreen(t) {
    ctx.save();
    ctx.clip(screenPath);
    const x0 = SX - 6, y0 = SY - 6, w = COLS * PITCH + 12, h = ROWS * PITCH + 12;
    const base = ctx.createLinearGradient(x0, y0, x0 + w, y0 + h);
    base.addColorStop(0, rgba(bg[0], 1)); base.addColorStop(1, rgba(bg[1], 1));
    ctx.fillStyle = base; ctx.fillRect(x0, y0, w, h);
    [[-60 + 22 * Math.sin(t * 0.31), -34 + 12 * Math.cos(t * 0.23), 135, 0.95], [78 + 20 * Math.cos(t * 0.27), 40 + 14 * Math.sin(t * 0.36), 120, 0.75]].forEach(([bx, by, r, a]) => {
      const g = ctx.createRadialGradient(CX + bx, 274 + by, 0, CX + bx, 274 + by, r);
      g.addColorStop(0, rgba(bg[2], a)); g.addColorStop(1, rgba(bg[2], 0));
      ctx.fillStyle = g; ctx.fillRect(x0, y0, w, h);
    });
    stars.forEach((s) => { ctx.fillStyle = `rgba(255,255,255,${(0.2 + 0.3 * (1 + Math.sin(t * 1.3 + s.p)) / 2).toFixed(2)})`; ctx.fillRect(s.x, s.y, s.r * 2, s.r * 2); });
    ctx.drawImage(dots, SX, SY, COLS * PITCH, ROWS * PITCH);

    // 發光：把 LED 畫在小畫布再放大，自然暈開
    const gd = glowData.data;
    for (let i = 0; i < COLS * ROWS; i++) {
      const m = Math.max(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2]), k = m > 5 ? 255 / m : 0;
      gd[i * 4] = cur[i * 3] * k; gd[i * 4 + 1] = cur[i * 3 + 1] * k; gd[i * 4 + 2] = cur[i * 3 + 2] * k;
      gd[i * 4 + 3] = k ? m : 0;
    }
    glowCtx.putImageData(glowData, 0, 0);
    wideCtx.clearRect(0, 0, 15, 11); wideCtx.drawImage(glow, 0, 0, 15, 11);
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.38; ctx.drawImage(wide, SX, SY, COLS * PITCH, ROWS * PITCH);
    ctx.globalAlpha = 0.2; ctx.drawImage(glow, SX, SY, COLS * PITCH, ROWS * PITCH);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

    // 清楚的 LED 顆粒：小畫布直接放大，再用格狀遮罩切出每一顆
    ledCtx.globalCompositeOperation = 'copy';
    ledCtx.imageSmoothingEnabled = false;
    ledCtx.drawImage(glow, 0, 0, leds.width, leds.height);
    ledCtx.globalCompositeOperation = 'destination-in';
    ledCtx.drawImage(mask, 0, 0);
    ctx.drawImage(leds, SX, SY, COLS * PITCH, ROWS * PITCH);
    // 玻璃：邊緣暗角與左上反光
    const v = ctx.createRadialGradient(CX, 274, 70, CX, 274, 178);
    v.addColorStop(0, 'rgba(0,0,10,0)'); v.addColorStop(1, 'rgba(0,0,10,0.45)');
    ctx.fillStyle = v; ctx.fillRect(x0, y0, w, h);
    const s = ctx.createLinearGradient(0, SY, 0, SY + 105);
    s.addColorStop(0, 'rgba(255,255,255,0.2)'); s.addColorStop(1, 'rgba(255,255,255,0.015)');
    ctx.fillStyle = s; ctx.beginPath(); ctx.ellipse(CX - 6, SY + 34, 132, 66, -0.05, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(152, 196, 15, 6.5, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(130, 212, 4.6, 3.2, -0.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawFrame(now) {
    // 小圖示約 30fps 就夠，省手機電力
    if (now - lastFrame < 28) { roboRaf = requestAnimationFrame(drawFrame); return; }
    const real = Math.min(1, Math.max(0.001, (now - lastFrame) / 1000));
    const dt = Math.min(0.05, real);
    lastFrame = now;
    const still = reduceMotion.matches, t = still ? 0 : now / 1000;
    const l = LOOKS[emotion === 'auto' ? state : emotion];
    const ease = (r) => 1 - Math.exp(-real * r);

    if (still) { swing = swingVel = pop = 0; } else {
      swingVel += (-105 * swing - 6.8 * swingVel) * dt;
      swing = Math.max(-9, Math.min(9, swing + swingVel * dt));
      pop *= Math.exp(-dt / 0.13);
    }
    tilt += ((l.tilt || 0) - tilt) * ease(6);
    lift += ((l.lift || 0) - lift) * ease(6);
    lampPhase += real / l.period;
    const target = lampTargets(l);
    lamps = lamps.map((v, i) => v + (target[i] - v) * ease(16));
    lampColor = mix(lampColor, l.lamp, ease(6));
    bg.forEach((c, i) => { bg[i] = mix(c, l.bg[i], ease(4)); });

    // 眨眼與視線
    let open = 1;
    if (!still) {
      const b = (now - blinkAt) / 1000;
      if (b > 0.26) blinkAt = now + 2400 + Math.random() * 2600;
      else if (b > 0) open = Math.abs(b - 0.13) / 0.13;
      if (now > gazeAt) {
        gazeAt = now + 1500 + Math.random() * 2200;
        const calm = state === 'idle' || state === 'speak';
        gazeTX = calm && Math.random() > 0.45 ? Math.round(Math.random() * 3 - 1) : 0;
        gazeTY = calm && Math.random() > 0.6 ? 1 : 0;
      }
    } else { gazeTX = gazeTY = 0; }
    gazeX += (gazeTX - gazeX) * ease(12); gazeY += (gazeTY - gazeY) * ease(12);

    tgt.fill(0);
    drawEyes(l, t, open);
    drawMouth(l, t);
    const up = ease(34), down = ease(13); // 亮得快、暗得慢，像 LED 的餘暉
    for (let i = 0; i < cur.length; i++) cur[i] += (tgt[i] - cur[i]) * (tgt[i] > cur[i] ? up : down);

    const W = canvas.width, k = W / VIEW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, canvas.height);
    ctx.translate(W / 2, canvas.height / 2);
    ctx.scale(k, k);
    const shake = l.shake && !still ? Math.sin(t * 38) * 0.7 : 0;
    ctx.translate(shake, lift + 3 * Math.sin(t * 1.6) + pop * 2.6);
    ctx.rotate((tilt + swing) * Math.PI / 180);
    ctx.translate(-CX, -CY);

    drawScreen(t);
    SHAPES.forEach((p, i) => {
      ctx.fillStyle = rgba(mix([34, 38, 52], mix(lampColor, WHITE, lamps[i] * 0.28), Math.min(1, 0.3 + lamps[i])), 1);
      ctx.fill(p);
    });
    if (helmet.complete && helmet.naturalWidth) {
      ctx.drawImage(helmet, CX - VIEW / 2, CY - VIEW / 2, VIEW, VIEW);
      // 燈光映在白色外殼上
      ctx.globalCompositeOperation = 'source-atop';
      lamps.forEach((v, i) => halo(i, v * 0.62, 0.8 + v * 0.3));
      // 雙耳的光往外暈開
      ctx.globalCompositeOperation = 'destination-over';
      [1, 2].forEach((i) => halo(i, lamps[i] * 0.55, 0.9 + lamps[i] * 0.25));
      ctx.globalCompositeOperation = 'source-over';
    }
    roboRaf = requestAnimationFrame(drawFrame);
  }

  function startRobo() {
    if (roboRaf) return;
    lastFrame = performance.now();
    roboRaf = requestAnimationFrame(drawFrame);
  }
  function destroy() {
    if (roboRaf) cancelAnimationFrame(roboRaf);
    roboRaf = null;
    stopIdleSpeech();
  }

  setState('idle');
  startRobo();

  return {
    setState, setVolume, setLive, setVowel, setEmotion, impulse,
    destroy,
    get state() { return state; },
    get emotion() { return emotion; },
    get volume() { return vol; },
    get isLive() { return live; }
  };
}
