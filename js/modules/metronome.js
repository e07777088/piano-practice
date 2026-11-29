// 节拍器子系统：按曲谱的拍号和速度打拍子（跟着播放速度、循环、等待模式一起走）
// 6/8 拍：每小节 2 个大拍（附点四分音符），可选打出每个八分音符的细分
import { lowerBound } from './song.js';
let app;

const mod = {
  name: 'metronome',
  ticks: [],     // [{t, level}] level: 2=小节第一拍 1=拍 0=细分
  idx: 0,
  flash: 0,      // 最近一次拍子的时间（给画面闪烁用）
  init(a) {
    app = a;
    app.bus.on('song:loaded', () => { this.build(); this.idx = lowerBound(this.ticks, app.mod.clock.t); });
    app.bus.on('clock:seek', t => { this.idx = lowerBound(this.ticks, t); });
  },
  build() {
    const song = app.mod.song.cur, ticks = [];
    const sub = (ts) => {           // 返回 [每拍几个细分, 细分时值(四分音符为 1)]
      const [num, den] = ts;
      if (den === 8 && num % 3 === 0 && num > 3) return { per: 3, unit: 0.5, beats: num / 3 };
      return { per: den === 8 ? 1 : 2, unit: den === 8 ? 0.5 : 4 / den / 2, beats: num };
    };
    for (let i = 0; i < song.bars.length; i++) {
      const b = song.bars[i], t0 = b.t, t1 = i + 1 < song.bars.length ? song.bars[i + 1].t : song.duration;
      const s = sub(b.ts), n = s.beats * s.per;
      // 小节内按时值均分（小节内变速的极少数情况近似处理）
      for (let k = 0; k < n; k++) ticks.push({ t: t0 + (t1 - t0) * k / n, level: k === 0 ? 2 : (k % s.per === 0 ? 1 : 0) });
    }
    // 第 1 小节前的预备拍
    const b0 = song.bars[0], len0 = (song.bars[1]?.t ?? song.duration) - b0.t, s0 = sub(b0.ts), n0 = s0.beats * s0.per;
    for (let k = 1; k <= n0; k++) ticks.unshift({ t: b0.t - len0 * k / n0, level: (n0 - k) === 0 ? 2 : ((n0 - k) % s0.per === 0 ? 1 : 0) });
    this.ticks = ticks;
  },
  update() {
    const clock = app.mod.clock, S = app.settings;
    if (!clock.playing) return;
    const t = clock.t;
    while (this.idx < this.ticks.length && this.ticks[this.idx].t <= t) {
      const k = this.ticks[this.idx++];
      if (t - k.t > 0.15) continue;
      if (k.level === 0 && !S.metroSub) continue;
      if (k.level > 0) this.flash = performance.now();
      if (S.metro) app.mod.audio.click(k.level);
    }
  },
};
export default mod;
