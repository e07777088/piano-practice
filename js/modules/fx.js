// 特效子系统：音游风格的画面效果（只管“好看”，不影响判定和声音）
// 档位 settings.fx：'off' 关 | 'simple' 简单 | 'full' 全部
//   简单：音符立体感、落线爆点、彩虹琴键光柱、判定线光带跟节拍
//   全部：再加 音符发光、长音冒光点、背景渐变 + 飘落光点 + 小节第一拍背景闪
// render.js 在几个固定位置调用这里：background() 画背景，under() 画音符后面的光柱，note() 画音符本体，overlay() 画判定线、光环和火花。
// 所有动画都用帧循环传进来的 now（毫秒），不自己读系统时间，录视频时可以逐帧推进。
import { lowerBound } from './song.js';

const LEVEL = { off: 0, simple: 1, full: 2 };
const MAX_PARTS = 360;
const BEAM_MS = 550;     // 光柱多久淡掉
let app;

// '#4aa3ff' -> [74,163,255]
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const lift = (c, k) => c.map(v => Math.round(v + (255 - v) * k));   // 往白色调 k
const mix = (c, k) => `rgb(${lift(c, k).join(',')})`;
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const HOME = { R: 211, L: 31, M: 333 };   // 彩虹光柱的家色（色相°）：右手蓝、左手橙（相差 180°）、顶行粉
const handColor = h => rgb((app.mod.render.colors[h] || app.mod.render.colors.R).main);   // 两只手的颜色跟 render.js 一致

const mod = {
  name: 'fx',
  parts: [],       // 粒子 {x, y, vx, vy, born, life, size, c}
  rings: [],       // 爆点光环 {p, born, c, k}
  beams: [],       // 琴键光柱 {p, born, c, k}
  phase: 0,        // 彩虹光柱的流动相位（0~1 一圈）
  dens: 0,         // 当前音符密度（每秒几个音，平滑过）
  lastT: null,     // 上一帧的曲内时间，用来找“这一帧刚落到线上的音符”
  lastNow: 0,
  stars: [],
  init(a) {
    app = a;
    app.bus.on('clock:seek', () => { this.lastT = null; });
    app.bus.on('song:loaded', () => { this.lastT = null; this.parts = []; this.rings = []; this.beams = []; });
    app.bus.on('input:on', e => {   // 触屏 / 电脑键盘按下也打一道光柱（麦克风识别的不加）
      if (e.src === 'mic' || !this.level()) return;
      this.beams.push({ p: e.p, h: 'R', born: this.lastNow, k: 0.7 });
    });
    for (let i = 0; i < 70; i++) this.stars.push({ x: Math.random(), y: Math.random(), v: 0.006 + Math.random() * 0.018, a: 0.12 + Math.random() * 0.3, s: Math.random() < 0.2 ? 2 : 1.2 });
  },
  level() { return LEVEL[app.settings.fx] ?? 2; },

  // 这一帧刚落到判定线的音符 -> 光环 + 火花 + 光柱
  update(dt, now) {
    this.lastNow = now;
    const song = app.mod.song.cur, t = app.mod.clock.t;
    if (!song || !this.level()) { this.lastT = t; return; }
    if (app.mod.clock.playing) {   // 彩虹流动：前后各 1.5 秒（真实时间）里有多少个音 -> 每秒几个音 -> 流速
      const w = 1.5 * app.settings.speed, notes = song.notes;
      const target = (lowerBound(notes, t + w) - lowerBound(notes, t - w)) / 3;
      this.dens += (target - this.dens) * Math.min(1, dt * 1.5);
      this.phase = (this.phase + dt * Math.min(1.2, 0.12 + this.dens * 0.06)) % 1;
    }
    const prev = this.lastT; this.lastT = t;
    if (prev == null || t <= prev || t - prev > 0.5) return;
    const notes = song.notes, S = app.settings;
    for (let i = lowerBound(notes, prev + 1e-6); i < notes.length && notes[i].t <= t; i++) {
      const n = notes[i];
      const practiced = app.mod.settings.isPracticed(n);
      if (!practiced && !S.other) continue;          // 伴奏没开就不出声，也不出特效
      const c = handColor(n.h);
      const k = (practiced ? 1 : 0.45) * (0.6 + 0.4 * Math.max(0, Math.min(1, ((n.v ?? 70) - 35) / 60)));
      this.rings.push({ p: n.p, born: now, c, k });
      this.beams.push({ p: n.p, h: n.h, born: now, k });
      if (practiced) this.sparks(n.p, c, k, now, 10);
    }
  },
  sparks(p, c, k, now, count, up = 1) {
    const key = this.keyX?.get(p); if (!key) return;
    const n = Math.round(count * k);
    for (let i = 0; i < n && this.parts.length < MAX_PARTS; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;   // 从键的两边往外溅，中间的音符文字不被挡住
      this.parts.push({
        x: key.x + key.w / 2 + side * key.w * (0.4 + 0.2 * Math.random()), y: this.hitY - 2,
        vx: side * (50 + Math.random() * 130), vy: -(100 + Math.random() * 190) * up,
        born: now, life: 350 + Math.random() * 350, size: 2 + Math.random() * 2.5, c,
      });
    }
  },

  // 背景：全部档 = 深蓝紫渐变 + 慢慢飘落的光点 + 每小节第一拍轻轻一亮。返回 false 表示用原来的纯色背景
  background(g, W, H, hitY, now) {
    if (this.level() < 2) return false;
    if (!this.bg || this.bgH !== hitY) {
      this.bgH = hitY;
      this.bg = g.createLinearGradient(0, 0, 0, hitY);
      this.bg.addColorStop(0, '#1d1638'); this.bg.addColorStop(0.55, '#141a30'); this.bg.addColorStop(1, '#0e1322');
    }
    g.fillStyle = this.bg; g.fillRect(0, 0, W, hitY);
    g.fillStyle = '#14161c'; g.fillRect(0, hitY, W, H - hitY);
    const pulse = this.beat(true);
    if (pulse > 0.01) { g.fillStyle = `rgba(130,120,255,${0.07 * pulse})`; g.fillRect(0, 0, W, hitY); }
    const sec = now / 1000;
    for (const s of this.stars) {
      const y = ((s.y + sec * s.v) % 1) * hitY;
      g.fillStyle = `rgba(200,210,255,${s.a})`;
      g.fillRect(s.x * W, y, s.s, s.s);
    }
    return true;
  },

  // 离最近一拍过了多久 -> 0~1 的亮度（拍子一到最亮，0.25 秒内淡掉）。downOnly = 只看小节第一拍
  beat(downOnly) {
    const m = app.mod.metronome, t = app.mod.clock.t, S = app.settings;
    if (!m || !m.ticks.length) return 0;
    let i = lowerBound(m.ticks, t + 1e-6) - 1;
    while (i >= 0 && m.ticks[i].level < (downOnly ? 2 : 1)) i--;
    if (i < 0) return 0;
    const real = (t - m.ticks[i].t) / S.speed;        // 换算成真实秒数
    const fade = downOnly ? 0.45 : 0.25;
    return real < fade ? (1 - real / fade) ** 2 * (m.ticks[i].level === 2 ? 1 : 0.6) : 0;
  },

  // 音符本体（路径已经由 render 画好）。返回 false 表示用原来的画法
  note(g, x, top, w, h, color, alpha, v) {
    const L = this.level();
    if (!L) return false;
    const c = rgb(color);
    if (L >= 2) {   // 发光：越强的音光越亮
      const k = 0.5 + 0.5 * Math.max(0, Math.min(1, ((v ?? 70) - 35) / 60));
      g.strokeStyle = rgba(c, 0.13 * k); g.lineWidth = 12; g.stroke();
      g.strokeStyle = rgba(c, 0.28 * k); g.lineWidth = 6; g.stroke();
    }
    const gr = g.createLinearGradient(0, top, 0, top + h);   // 上浅下深
    gr.addColorStop(0, mix(c, 0.45)); gr.addColorStop(Math.min(0.5, 14 / h), mix(c, 0.12)); gr.addColorStop(1, color);
    g.globalAlpha = alpha; g.fillStyle = gr; g.fill();
    g.globalAlpha = Math.min(1, alpha + 0.2);                // 顶上一道高光
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(x + 3, top + 1.5, Math.max(0, w - 6), Math.min(2, h / 3));
    g.globalAlpha = 1;
    return true;
  },

  // 琴键光柱（画在音符后面，不挡音符上的字）：落线那一刻打上去，0.55 秒淡掉
  // 彩虹渐变：每只手有自己的“家”色（右手蓝、左手橙，正好在色环两对面），
  // 光柱从下到上在家色 ±60° 之间来回渐变，并且一直往上流动；两只手用同一个流动相位，
  // 所以同一高度上左右手的颜色永远相差 180°（对比最强）。流动速度跟着音符密度走。
  under(g, hitY, keyX, now) {
    if (!this.level()) return;
    const beamH = hitY * 0.5;
    this.beams = this.beams.filter(b => now - b.born < BEAM_MS);
    if (!this.beams.length) return;
    const grads = {};
    const grad = h => grads[h] || (grads[h] = (() => {
      const gr = g.createLinearGradient(0, hitY - beamH, 0, hitY);
      for (let i = 0; i <= 10; i++) {
        const f = i / 10;                                     // 0 = 顶，1 = 底（琴键处）
        const hue = HOME[h] + 60 * Math.sin(2 * Math.PI * (f * 0.8 + this.phase));
        gr.addColorStop(f, `hsla(${hue.toFixed(1)},95%,62%,${(0.9 * f ** 0.8).toFixed(3)})`);
      }
      return gr;
    })());
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const b of this.beams) {
      const key = keyX.get(b.p); if (!key) continue;
      g.globalAlpha = Math.max(0, (1 - (now - b.born) / BEAM_MS) * b.k);
      g.fillStyle = grad(HOME[b.h] != null ? b.h : 'R');
      g.fillRect(key.x + 1, hitY - beamH, key.w - 2, beamH);
    }
    g.restore();
  },

  // 判定线光带 + 光环 + 火花（在音符之上、琴键之下）。返回 false 表示用原来的白线
  overlay(g, W, hitY, keyX, sounding, now) {
    this.keyX = keyX; this.hitY = hitY;
    const L = this.level();
    if (!L) { this.parts.length = this.rings.length = this.beams.length = 0; return false; }
    const dt = Math.min(0.05, (now - (this.lastDraw ?? now)) / 1000); this.lastDraw = now;
    g.save(); g.globalCompositeOperation = 'lighter';

    // 判定线光带，跟拍子脉动
    const pulse = this.beat(false);
    const bandH = 16 + 10 * pulse;
    const band = g.createLinearGradient(0, hitY - bandH, 0, hitY);
    band.addColorStop(0, 'rgba(120,190,255,0)'); band.addColorStop(1, `rgba(120,190,255,${0.22 + 0.3 * pulse})`);
    g.fillStyle = band; g.fillRect(0, hitY - bandH, W, bandH);
    g.fillStyle = `rgba(210,235,255,${0.55 + 0.45 * pulse})`; g.fillRect(0, hitY - 2, W, 2);

    // 长音冒光点（全部档）：正在响、还剩 0.3 秒以上的练习音
    if (L >= 2 && app.mod.clock.playing && dt > 0) {
      for (const [p, s] of sounding) {
        if (!s.practiced) continue;
        const left = (s.n.t + s.n.d - app.mod.clock.t) / app.settings.speed;
        if (left < 0.3 || app.mod.clock.t - s.n.t < 0.05) continue;
        if (Math.random() < dt * 22) this.sparks(p, handColor(s.n.h), 0.6, now, 2, 0.55);
      }
    }

    // 爆点光环：从键宽一半扩到 2.5 倍，0.35 秒
    this.rings = this.rings.filter(r => now - r.born < 350);
    for (const r of this.rings) {
      const key = keyX.get(r.p); if (!key) continue;
      const q = (now - r.born) / 350, cx = key.x + key.w / 2;
      const rad = key.w * (0.6 + 2.4 * q);
      g.strokeStyle = rgba(r.c, (1 - q) * r.k); g.lineWidth = 4 * (1 - q) + 1;
      g.beginPath(); g.ellipse(cx, hitY - 1, rad, rad * 0.45, 0, 0, Math.PI * 2); g.stroke();
      if (q < 0.4) {   // 中心一团亮光
        g.fillStyle = rgba(lift(r.c, 0.6), (1 - q / 0.4) * 0.7 * r.k);
        g.beginPath(); g.ellipse(cx, hitY - 1, key.w * 1.1, key.w * 0.22, 0, 0, Math.PI * 2); g.fill();
      }
    }

    // 火花：往上飞、受重力、渐隐
    const live = [];
    for (const p of this.parts) {
      const age = now - p.born; if (age >= p.life) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt;
      if (p.y > hitY) continue;
      const a = 1 - age / p.life;
      g.fillStyle = rgba(lift(p.c, 0.5), a);
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      live.push(p);
    }
    this.parts = live;
    g.restore();
    return true;
  },
};

export default mod;
