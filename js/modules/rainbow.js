// 彩虹音符子系统：给每个音符一个随曲子流动的颜色（代替固定的右手蓝、左手橙）
// - 颜色跟着曲内时间走：同一时刻右手和左手的色相永远相差 180°（色环上正对面，对比最强），顶行再错开 90°。
// - 开头右手是原来的蓝、左手是原来的橙，之后沿着色环慢慢转。
// - 转得快慢看音符密度：音越密转得越快。按“一屏里能看到多少度色相”来算，
//   所以调下落时间（相当于缩放）以后，一屏里看到的渐变幅度不变。
// - 开关：settings.rainbow。特效关掉（settings.fx = 'off'）时也不用彩虹，回到原来的蓝 / 橙。
// render.js 和 fx.js 用 hue(音符, 曲内时间) 取色相；返回 null 表示没开彩虹，用原来的手的颜色。
const STEP = 0.1;                         // 色相表的时间间隔（秒，曲内时间）
const START = 211;                        // 开头右手的色相 = 原来的蓝；左手 +180° = 原来的橙
const OFFSET = { R: 0, L: 180, M: 90 };
const WIN = 1.5;                          // 数音符密度的窗口：前后各 1.5 秒
let app;

const mod = {
  name: 'rainbow',
  cum: null,       // cum[i] = 到 i*STEP 秒为止累计的（每屏度数 × 秒），除以下落时间就是转过的度数
  init(a) {
    app = a;
    app.bus.on('song:loaded', s => this.build(s));
  },
  build(song) {
    const notes = song.notes, n = Math.ceil(song.duration / STEP) + 2, cum = new Float32Array(n);
    let lo = 0, hi = 0;
    for (let i = 1; i < n; i++) {
      const t = (i - 0.5) * STEP;
      while (hi < notes.length && notes[hi].t < t + WIN) hi++;
      while (lo < notes.length && notes[lo].t < t - WIN) lo++;
      const dens = (hi - lo) / (2 * WIN);                   // 每秒几个音
      cum[i] = cum[i - 1] + Math.min(240, 60 + 12 * dens) * STEP;   // 一屏转 60°（很稀）~ 240°（很密）
    }
    this.cum = cum;
  },
  on() { return !!(app.settings.rainbow && app.settings.fx !== 'off' && this.cum); },
  // 音符 n 在曲内时间 t 那一点的色相（0~360）；长音从头到尾会有一段渐变
  hue(n, t) {
    if (!this.on()) return null;
    const c = this.cum, last = c.length - 1, x = t / STEP;
    let v;
    if (x <= 0) v = t * 60;                                 // 开头前的预备时间、结尾后：按最慢的速度
    else if (x >= last) v = c[last] + (t - last * STEP) * 60;
    else { const i = Math.floor(x); v = c[i] + (c[i + 1] - c[i]) * (x - i); }
    return ((START + v / app.settings.fall + (OFFSET[n.h] ?? 0)) % 360 + 360) % 360;
  },
};
export default mod;
