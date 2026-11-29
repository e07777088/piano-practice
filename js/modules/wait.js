// 判定与等待子系统：
//  - 判定：你按下的键如果对上了练习手附近的音符，就标记为“弹中”（画面上变绿）
//  - 等待模式：走到下一组该弹的音时停住，直到这一组音都弹到了才继续
// 输入来自 input 子系统的 'input:on' 事件（触屏、电脑键盘，以后的麦克风 / MIDI 都一样）。
import { lowerBound } from './song.js';

const GROUP_GAP = 0.04;     // 相差 40ms 以内的音算同一组（和弦）
const EARLY = 0.35;         // 提前多少秒（原速）按下也算
const LATE = 0.25;          // 非等待模式下，晚多少秒按下还算弹中
let app;

const mod = {
  name: 'wait',
  groups: [],          // [{t, notes:[note], pitches:Set}] 只含练习手、不含倚音
  gi: 0,               // 下一组的下标
  hit: new Set(),      // 弹中的音符下标 note.i
  holding: false,      // 正在等你弹
  init(a) {
    app = a;
    const rebuild = () => { this.build(); this.resync(app.mod.clock.t); };
    app.bus.on('song:loaded', rebuild);
    app.bus.on('settings:change', ({ k }) => { if (k === 'hand') rebuild(); });
    app.bus.on('clock:seek', t => this.resync(t));
    app.bus.on('input:on', e => this.onInput(e));
    app.limiters.push((t, nt) => this.limit(t, nt));
  },
  build() {
    const song = app.mod.song.cur, isP = n => app.mod.settings.isPracticed(n);
    this.groups = [];
    for (const n of song.notes) {
      if (n.g || !isP(n)) continue;
      const g = this.groups[this.groups.length - 1];
      if (g && n.t - g.t < GROUP_GAP) { g.notes.push(n); g.pitches.add(n.p); }
      else this.groups.push({ t: n.t, notes: [n], pitches: new Set([n.p]) });
    }
  },
  resync(t) {
    this.gi = lowerBound(this.groups, t - 1e-4);
    for (const i of [...this.hit]) { const n = app.mod.song.cur.notes[i]; if (!n || n.t >= t - 1e-4) this.hit.delete(i); }
    this.holding = false;
  },
  done(g) { return g.notes.every(n => this.hit.has(n.i)); },
  current() { return this.groups[this.gi]; },
  limit(t, nt) {
    // 越过的组：非等待模式直接跳过；等待模式在组前停住
    let g = this.groups[this.gi];
    const start = app.mod.clock.rangeStart() - 1e-3;   // 起始小节之前（预备拍里）的音不用弹
    while (g && (this.done(g) || g.t < start || (!app.settings.wait && nt > g.t + LATE))) g = this.groups[++this.gi];
    if (app.settings.wait && g && nt >= g.t - 0.001) {
      this.holding = true;
      return Math.max(t, g.t - 0.001);
    }
    this.holding = false;
    return nt;
  },
  onInput({ p }) {
    const t = app.mod.clock.t;
    // 在当前组及后面一两组里找一个音高相同、还没弹中的音
    for (let k = this.gi; k < Math.min(this.groups.length, this.gi + 3); k++) {
      const g = this.groups[k];
      if (g.t - t > EARLY) break;
      if (k > this.gi && !this.done(this.groups[this.gi]) && app.settings.wait) break;
      const n = g.notes.find(n => n.p === p && !this.hit.has(n.i));
      if (n) {
        this.hit.add(n.i);
        app.bus.emit('judge:hit', n);
        if (this.done(g) && k === this.gi) { this.gi++; this.holding = false; }
        return;
      }
    }
    app.bus.emit('judge:miss', { p });
  },
};
export default mod;
