// 曲谱子系统：读取 songs/ 下的 JSON 曲谱，提供按时间/小节查找
let app;
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const JIANPU = ['1', '#1', '2', 'b3', '3', '4', '#4', '5', 'b6', '6', 'b7', '7'];

export function lowerBound(arr, t, key = 't') {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m][key] < t) lo = m + 1; else hi = m; }
  return lo;
}

const mod = {
  name: 'song',
  list: [],
  cur: null,        // 当前曲谱 {title, duration, bars, tempos, notes}
  async init(a) {
    app = a;
    this.list = await (await fetch('songs/index.json', { cache: 'no-cache' })).json();
    // 等所有子系统都初始化完（都挂好了监听）再加载曲谱
    app.bus.on('app:ready', () => {
      const want = this.list.find(s => s.id === app.settings.song) ? app.settings.song : this.list[0].id;
      this.load(want).catch(e => { throw e; });
    });
  },
  async load(id) {
    const s = await (await fetch(`songs/${id}.json`, { cache: 'no-cache' })).json();
    s.id = id;
    s.notes.forEach((n, i) => { n.i = i; });
    s.byBar = new Map(s.bars.map(b => [b.n, b]));
    this.cur = s;
    app.mod.settings.set('song', id);
    app.bus.emit('song:loaded', s);
  },
  firstBar() { return this.cur.bars[0].n; },
  lastBar() { return this.cur.bars[this.cur.bars.length - 1].n; },
  barStart(n) { return this.cur.byBar.get(n).t; },
  barEnd(n) {
    const bars = this.cur.bars, i = bars.findIndex(b => b.n === n);
    return i + 1 < bars.length ? bars[i + 1].t : this.cur.duration;
  },
  barAt(t) {
    const bars = this.cur.bars; let i = lowerBound(bars, t + 1e-6) - 1;
    return bars[Math.max(0, i)];
  },
  label(n, mode) {
    if (mode === 'none') return '';
    const bar = this.cur.byBar.get(n.b) || this.cur.bars[0];
    if (mode === 'name') return (bar.fifths > 0 ? SHARPS : FLATS)[n.p % 12] + (Math.floor(n.p / 12) - 1);
    const tonic = ((bar.fifths * 7) % 12 + 12) % 12;
    return JIANPU[(n.p - tonic + 12) % 12];
  },
  // 简谱高低八度：返回 -2..2（正数=上加点，负数=下加点）
  jianpuOctave(n) {
    const bar = this.cur.byBar.get(n.b) || this.cur.bars[0];
    const tonic = ((bar.fifths * 7) % 12 + 12) % 12;
    const base = 60 + tonic;   // 中音区的 1 = 第 4 组里的主音（如 1=bA 时为 Ab4）
    return Math.floor((n.p - base) / 12);
  },
};
export default mod;
