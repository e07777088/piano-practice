// 判定与等待子系统：
//  - 判定：你按下的键如果对上了练习手附近的音符，就标记为“弹中”（画面上变绿）；麦克风来的还会记下力度
//  - 漏音：开着麦克风且不在等待模式时，音符过了判定线还没弹到 = 漏音（红框）
//  - 等待模式：走到下一组该弹的音时停住，直到这一组音都弹到了才继续
// 输入来自 input 子系统的 'input:on' 事件（触屏、电脑键盘、麦克风都一样）。
import { lowerBound } from './song.js';

const GROUP_GAP = 0.04;     // 相差 40ms 以内的音算同一组（和弦）
const EARLY = 0.35;         // 提前多少秒（原速）按下也算
const LATE = 0.3;
const CATCHUP = 2;         // 等待模式 + 麦克风：最多跳过几组去追上你（麦克风只盯当前和后面两组）
let app;

const mod = {
  name: 'wait',
  groups: [],          // [{t, notes:[note], pitches:Set}] 只含练习手、不含倚音
  gi: 0,               // 下一组的下标
  hit: new Set(),      // 弹中的音符下标 note.i
  missed: new Set(),   // 漏掉的音符下标
  skipped: new Set(),  // 等待模式下没听清、因为听到后面的音而跳过的音（不算错）
  vel: new Map(),      // 麦克风测到的力度 note.i -> 0-127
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
    // 「只判旋律」用：每组里主手（练右手或双手时是右手，只练左手时是左手）的最高音
    const hasR = this.groups.some(x => x.notes.some(n => n.h === 'R'));
    for (const g of this.groups) {
      const lead = g.notes.some(n => n.h === 'R') ? 'R' : 'L';
      const top = Math.max(...g.notes.filter(n => n.h === lead).map(n => n.p));
      g.key = new Set(g.notes.filter(n => n.p === top && n.h === lead && (lead === 'R' || !hasR)).map(n => n.i));
    }
  },
  // 开着麦克风且选了「只判旋律」时，只要求每组的旋律音；其他音弹不弹都不影响前进、不算漏音
  melodyOnly() { return app.settings.judge === 'melody' && !!app.mod.mic?.on; },
  required(g, n) { return !this.melodyOnly() || g.key.has(n.i); },
  resync(t) {
    this.gi = lowerBound(this.groups, t - 1e-4);
    const notes = app.mod.song.cur.notes;
    for (const set of [this.hit, this.missed, this.skipped]) for (const i of [...set]) { const n = notes[i]; if (!n || n.t >= t - 1e-4) set.delete(i); }
    for (const i of [...this.vel.keys()]) { const n = notes[i]; if (!n || n.t >= t - 1e-4) this.vel.delete(i); }
    this.holding = false;
  },
  done(g) { return g.notes.every(n => this.hit.has(n.i) || !this.required(g, n)); },
  current() { return this.groups[this.gi]; },
  // 现在可能要弹的音高（给麦克风用）：当前组和后面两组
  expectedPitches() {
    const out = [];
    for (let k = this.gi; k < Math.min(this.groups.length, this.gi + 3); k++) out.push(...this.groups[k].pitches);
    return out;
  },
  limit(t, nt) {
    let g = this.groups[this.gi];
    const start = app.mod.clock.rangeStart() - 1e-3;   // 起始小节之前（预备拍里）的音不用弹
    const judging = app.mod.mic?.on;
    while (g && (this.done(g) || g.t < start || (!app.settings.wait && nt > g.t + LATE))) {
      if (judging && !app.settings.wait && g.t >= start && !this.done(g)) {
        for (const n of g.notes) if (!this.hit.has(n.i) && this.required(g, n)) { this.missed.add(n.i); app.bus.emit('judge:missed', n); }
      }
      g = this.groups[++this.gi];
    }
    if (app.settings.wait && g && nt >= g.t - 0.001) {
      this.holding = true;
      return Math.max(t, g.t - 0.001);
    }
    this.holding = false;
    return nt;
  },
  onInput({ p, vel, src, lag = 0 }) {
    const t = app.mod.clock.t - (app.mod.clock.playing && !this.holding ? lag * app.settings.speed : 0);
    const W = app.settings.wait;
    // 等待模式：先在当前组找；麦克风没听清前面的音、但听到了后面几组的旋律音时，跳过去追上（只对麦克风，最多往后看 3 组）
    // 普通模式：找时间最接近的一组
    let best = null;
    for (let k = this.gi; k < Math.min(this.groups.length, this.gi + 4); k++) {
      const g = this.groups[k];
      const ahead = k > this.gi && W && !this.done(this.groups[this.gi]);
      if (!ahead && g.t - t > EARLY) break;
      if (ahead && (src !== 'mic' || k > this.gi + CATCHUP)) break;
      const n = g.notes.find(n => n.p === p && !this.hit.has(n.i) && (!ahead || g.key.has(n.i)));
      if (!n) continue;
      // 前面还没弹完的组里也有这个音：算前面的（重复音、跨组同音）
      if (ahead && this.groups.slice(this.gi, k).some(x => x.notes.some(m => m.p === p && !this.hit.has(m.i)))) continue;
      if (!best || (!W && Math.abs(g.t - t) < Math.abs(best.g.t - t))) best = { g, k, n };
      if (best && W) break;
    }
    if (best) {
      const { g, k, n } = best;
      if (W && k > this.gi) {                // 追上：前面没弹完的组标成“没听清”，时钟跳到这一组
        for (let j = this.gi; j < k; j++) for (const m of this.groups[j].notes) if (!this.hit.has(m.i)) this.skipped.add(m.i);
        this.gi = k;
        const clock = app.mod.clock; if (clock.t < g.t - 0.001) clock.t = g.t - 0.001;
      }
      this.hit.add(n.i);
      if (src === 'mic') this.vel.set(n.i, vel);
      app.bus.emit('judge:hit', { ...n, measured: src === 'mic' ? vel : null });
      if (this.done(g) && k === this.gi) { this.gi++; this.holding = false; }
      return;
    }
    app.bus.emit('judge:miss', { p });
  },
};
export default mod;
