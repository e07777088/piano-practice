// 画面子系统：下落音符 + 小节线 + 琴键 + 状态文字（canvas）
import { lowerBound } from './song.js';

const BLACK = new Set([1, 3, 6, 8, 10]);
const COLORS = {
  R: { main: '#4aa3ff', dim: 'rgba(74,163,255,0.22)', key: '#7fc0ff', keyDim: '#c9e3ff' },
  L: { main: '#ffa040', dim: 'rgba(255,160,64,0.22)', key: '#ffbf7f', keyDim: '#ffe3c6' },
  M: { main: '#ff7eb6', dim: 'rgba(255,126,182,0.22)', key: '#ff9fc9', keyDim: '#ffd3e6' },   // 顶行旋律（不练）
};
const HIT = '#43d17a', MISS = '#ff4d5e', PENDING = '#ffe066', SOFT = '#e8c547', LOUD = '#b36bff';
let app, cv, g, W = 0, H = 0, dpr = 1;
let lo = 33, hi = 96, whites = [], ww = 10, bw = 6, kbH = 120, hitY = 0;
const keyX = new Map();          // pitch -> {x, w, black}
const flashes = new Map();       // pitch -> {color, until}

function isBlack(p) { return BLACK.has(p % 12); }

function layout() {
  const r = cv.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  W = r.width; H = r.height;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  kbH = Math.max(80, Math.min(170, H * 0.22));
  hitY = H - kbH;
  whites = []; for (let p = lo; p <= hi; p++) if (!isBlack(p)) whites.push(p);
  ww = W / whites.length; bw = ww * 0.62;
  keyX.clear();
  let wi = -1;
  for (let p = lo; p <= hi; p++) {
    if (!isBlack(p)) { wi++; keyX.set(p, { x: wi * ww, w: ww, black: false }); }
    else keyX.set(p, { x: (wi + 1) * ww - bw / 2, w: bw, black: true });
  }
}

function setRange(song) {
  let mn = 127, mx = 0;
  const hands = song.notes.filter(n => n.h !== 'M');   // 键盘只按两只手的音域排，顶行超出的音只出声不画
  for (const n of hands.length ? hands : song.notes) { mn = Math.min(mn, n.p); mx = Math.max(mx, n.p); }
  lo = mn - 1; while (isBlack(lo) || lo % 12 !== 9 && lo % 12 !== 0) lo--;   // 从 A 或 C 开始
  hi = mx + 1; while (isBlack(hi) || hi % 12 !== 0 && hi % 12 !== 7) hi++;   // 到 G 或 C 结束
  layout();
}

function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

const mod = {
  name: 'render',
  colors: COLORS,
  init(a) {
    app = a;
    cv = document.getElementById('cv'); g = cv.getContext('2d');
    new ResizeObserver(() => layout()).observe(cv);
    app.bus.on('song:loaded', s => setRange(s));
    app.bus.on('judge:hit', n => flashes.set(n.p, { color: HIT, until: performance.now() + 250 }));
    app.bus.on('judge:miss', e => { if (app.settings.wait) flashes.set(e.p, { color: MISS, until: performance.now() + 300 }); });
  },
  keyAt(x, y) {
    if (y < hitY) return null;
    if (y < hitY + kbH * 0.62) {
      for (const [p, k] of keyX) if (k.black && x >= k.x && x < k.x + k.w) return p;
    }
    const i = Math.floor(x / ww);
    return whites[i] ?? null;
  },
  draw(now) {
    const song = app.mod.song.cur; if (!song || !W) return;
    const S = app.settings, clock = app.mod.clock, wait = app.mod.wait, t = clock.t;
    const pps = hitY / S.fall;
    const yOf = tt => hitY - (tt - t) * pps;
    const tOf = y => t + (hitY - y) / pps;
    const rb = app.mod.rainbow;   // 彩虹音符：rb.hue() 返回 null 表示没开，用手的颜色
    if (!app.mod.fx?.background(g, W, H, hitY, now)) { g.fillStyle = '#14161c'; g.fillRect(0, 0, W, H); }

    // 黑键位置的竖向浅色条，帮助对位
    g.fillStyle = 'rgba(255,255,255,0.025)';
    for (const [p, k] of keyX) if (k.black) g.fillRect(k.x, 0, k.w, hitY);
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1;
    for (const p of whites) if (p % 12 === 0 || p % 12 === 5) { const x = keyX.get(p).x + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, hitY); g.stroke(); }

    const tTop = t + S.fall, tBot = t - kbH / pps;
    // 左边的目标力度曲线（越宽越强），旁边标 p / mp / mf / f
    const DYN = lv => lv < 50 ? 'p' : lv < 64 ? 'mp' : lv < 80 ? 'mf' : lv < 95 ? 'f' : 'ff';
    for (let bi = 0; bi < song.bars.length; bi++) {
      const b = song.bars[bi]; if (b.lv == null) continue;
      const tEnd = bi + 1 < song.bars.length ? song.bars[bi + 1].t : song.duration;
      if (tEnd < tBot || b.t > tTop) continue;
      const y0 = Math.max(0, yOf(tEnd)), y1 = Math.min(hitY, yOf(b.t));
      if (y1 <= y0) continue;
      const w = Math.max(2, (b.lv - 30) * 0.5);
      g.fillStyle = 'rgba(255,224,102,0.22)'; g.fillRect(0, y0, w, y1 - y0);
      g.fillStyle = 'rgba(255,224,102,0.8)'; g.fillRect(w - 2, y0, 2, y1 - y0);
      const prev = song.bars[bi - 1];
      if (!prev || DYN(prev.lv) !== DYN(b.lv)) {
        g.font = 'italic bold 13px Georgia, serif'; g.textBaseline = 'bottom';
        g.fillText(DYN(b.lv), w + 4, Math.min(hitY, yOf(b.t)) - 16);
      }
    }

    // 小节线
    g.font = '12px system-ui, sans-serif'; g.textBaseline = 'bottom';
    for (const b of song.bars) {
      if (b.t < tBot || b.t > tTop) continue;
      const y = Math.round(yOf(b.t)) + 0.5;
      if (y > hitY) continue;
      const inRange = b.n >= S.barA && b.n <= S.barB;
      g.strokeStyle = inRange ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      g.fillStyle = inRange ? '#9aa3b8' : '#4a5060';
      g.fillText(b.n, b.lv != null ? Math.max(4, (b.lv - 30) * 0.5 + 4) : 4, y - 2);
    }

    app.mod.fx?.under(g, hitY, keyX, now);   // 特效：琴键光柱（在音符后面）

    // 音符
    const notes = song.notes;
    const sounding = new Map();
    const pend = S.wait ? wait.current() : null;
    let i = lowerBound(notes, t - 8);
    g.textBaseline = 'middle'; g.textAlign = 'center';
    for (; i < notes.length; i++) {
      const n = notes[i];
      if (n.t > tTop) break;
      if (n.t + n.d < t - 0.05) continue;
      const k = keyX.get(n.p); if (!k) continue;
      const practiced = app.mod.settings.isPracticed(n);
      const c = COLORS[n.h];
      if (n.t <= t && t < n.t + n.d) sounding.set(n.p, { n, practiced });
      const y1 = yOf(n.t), y0 = yOf(n.t + n.d);
      const top = Math.max(-10, y0), bot = Math.min(hitY, y1);
      if (bot <= top) continue;
      const pad = k.black ? 0.5 : 2, x = k.x + pad, w = k.w - pad * 2;
      const isHit = wait.hit.has(n.i), isMissed = wait.missed.has(n.i), isSkipped = wait.skipped.has(n.i);
      let hitColor = HIT;
      if (isHit && app.mod.report) { const d = app.mod.report.devOf(n.i); if (d != null) hitColor = d < -12 ? SOFT : d > 12 ? LOUD : HIT; }
      rr(x, top, w, Math.max(4, bot - top), Math.min(6, w / 3));
      if (!practiced) {
        const hu = rb?.hue(n, n.t);
        g.fillStyle = hu == null ? c.dim : `hsla(${hu.toFixed(1)},80%,62%,0.22)`; g.fill();
        g.strokeStyle = hu == null ? c.main : `hsl(${hu.toFixed(1)},90%,66%)`; g.globalAlpha = 0.45; g.lineWidth = 1; g.stroke(); g.globalAlpha = 1;
      } else {
        const fill = isHit ? hitColor : c.main;
        const alpha = n.g ? 0.6 : 0.45 + 0.55 * Math.max(0, Math.min(1, (n.v - 35) / 60));   // 越强越亮
        if (!app.mod.fx?.note(g, x, top, w, Math.max(4, bot - top), fill, alpha, n, isHit, tOf(bot), tOf(top))) { g.fillStyle = fill; g.globalAlpha = alpha; g.fill(); g.globalAlpha = 1; }
        if (n.m) { g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2; g.stroke(); }
        if (isMissed) { g.strokeStyle = MISS; g.lineWidth = 3; g.stroke(); }
        if (isSkipped && !isHit) { g.setLineDash([4, 3]); g.strokeStyle = 'rgba(200,200,210,0.8)'; g.lineWidth = 2; g.stroke(); g.setLineDash([]); }
        if (pend && pend.notes.includes(n) && !isHit) { g.strokeStyle = PENDING; g.lineWidth = 3; g.stroke(); }
      }
      // 音符文字（简谱 / 音名）
      const lab = practiced ? app.mod.song.label(n, S.labels) : '';
      if (lab && bot - top >= 16 && w >= 12) {
        let fs = 16;
        g.font = `bold ${fs}px system-ui, sans-serif`;
        const tw = g.measureText(lab).width;
        if (tw > w - 2) { fs = Math.max(8, fs * (w - 2) / tw); g.font = `bold ${fs}px system-ui, sans-serif`; }
        const lh = rb?.hue(n, Math.max(n.t, t));   // 彩虹音符里蓝紫色比较深，字改成白色
        g.fillStyle = lh != null && lh > 222 && lh < 300 ? '#ffffff' : '#0b1220';
        const ty = Math.min(bot - fs * 0.75, hitY - fs * 0.75);
        g.fillText(lab, x + w / 2, ty);
        if (S.labels === 'jianpu' || S.labels === 'movable') {
          const o = Math.max(-2, Math.min(2, app.mod.song.jianpuOctave(n, S.labels)));
          for (let d = 0; d < Math.abs(o); d++) {
            const dy = o > 0 ? -fs * 0.72 - d * 4 : fs * 0.6 + d * 4;
            g.beginPath(); g.arc(x + w / 2, ty + dy, 1.8, 0, 7); g.fill();
          }
        }
      }
    }
    g.textAlign = 'left';

    // 判定线（开了特效时由 fx 画光带、光柱、火花）
    if (!app.mod.fx?.overlay(g, W, hitY, keyX, sounding, now)) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, hitY - 2, W, 2); }

    // 琴键
    const held = app.mod.input.held;
    const pendSet = pend ? new Set(pend.notes.filter(n => !wait.hit.has(n.i)).map(n => n.p)) : new Set();
    const keyFill = (p, base) => {
      const f = flashes.get(p);
      if (f && f.until > now) return f.color;
      if (held.has(p)) return '#9aa0ad';
      const s = sounding.get(p);
      if (s) {
        const hu = rb?.hue(s.n, t);
        if (hu != null) return s.practiced ? `hsl(${hu.toFixed(1)},85%,72%)` : `hsl(${hu.toFixed(1)},60%,88%)`;
        return s.practiced ? COLORS[s.n.h].key : COLORS[s.n.h].keyDim;
      }
      return base;
    };
    for (const p of whites) {
      const k = keyX.get(p);
      g.fillStyle = keyFill(p, '#f4f4f0');
      g.fillRect(k.x + 0.5, hitY, k.w - 1, kbH);
      if (pendSet.has(p) && app.mod.wait.holding) { g.fillStyle = 'rgba(255,224,102,0.55)'; g.fillRect(k.x + 0.5, hitY + kbH * 0.62, k.w - 1, kbH * 0.38); }
      if (p % 12 === 0) { g.fillStyle = '#7a7f8c'; g.font = `${Math.max(9, Math.min(12, ww * 0.45))}px system-ui`; g.textBaseline = 'bottom'; g.textAlign = 'center'; g.fillText('C' + (p / 12 - 1), k.x + k.w / 2, H - 4); g.textAlign = 'left'; }
    }
    for (const [p, k] of keyX) {
      if (!k.black) continue;
      g.fillStyle = keyFill(p, '#1c1e24');
      rr(k.x, hitY, k.w, kbH * 0.62, 3); g.fill();
      if (pendSet.has(p) && app.mod.wait.holding) { g.strokeStyle = PENDING; g.lineWidth = 3; g.stroke(); }
    }

    // 状态文字
    const bar = app.mod.song.barAt(Math.max(t + 0.01, 0));
    const parts = [`第 ${bar.n} 小节`, `${Math.round(S.speed * 100)}%`];
    if (S.wait) parts.push(app.mod.wait.holding ? '等你弹…' : '等待模式');
    g.font = 'bold 15px system-ui, sans-serif'; g.textBaseline = 'top';
    const txt = parts.join('   ');
    g.fillStyle = 'rgba(20,22,28,0.7)'; g.fillRect(W - g.measureText(txt).width - 22, 6, g.measureText(txt).width + 16, 24);
    g.fillStyle = app.mod.wait.holding ? PENDING : '#e6e8ee';
    g.fillText(txt, W - g.measureText(txt).width - 14, 10);
    if (S.metro && app.mod.metronome) {   // 节拍器闪灯
      const age = now - app.mod.metronome.flash;
      g.fillStyle = age < 120 ? '#ffe066' : '#3a3f4e';
      g.beginPath(); g.arc(W - g.measureText(txt).width - 34, 18, 6, 0, 7); g.fill();
    }
  },
};
export default mod;
