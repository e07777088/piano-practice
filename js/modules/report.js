// 练习小结子系统：一遍练完（循环回到开头，或者暂停）后，统计这一遍的弹中率、漏音最多的小节、力度表现
// 力度只比“相对关系”：换琴、换位置，麦克风测到的绝对响度都会变，所以先减掉整体偏差再比较
let app, passStart = null;

function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN; }
function std(a) { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); }
function corr(a, b) {
  const ma = mean(a), mb = mean(b); let s = 0, sa = 0, sb = 0;
  for (let i = 0; i < a.length; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; }
  return sa && sb ? s / Math.sqrt(sa * sb) : NaN;
}

const mod = {
  name: 'report',
  offset: 0,           // 你整体比目标响/轻多少（滑动平均），用来做相对比较
  init(a) {
    app = a;
    app.bus.on('clock:play', () => { passStart = app.mod.clock.t; });
    app.bus.on('clock:loop', () => { this.finish(); passStart = app.mod.clock.t; });
    app.bus.on('clock:pause', () => this.finish());
    app.bus.on('judge:hit', n => { if (n.measured != null) this.offset += ((n.measured - n.v) - this.offset) * 0.15; });
  },
  // 某个弹中音的相对力度偏差：>0 偏响，<0 偏轻（已减去整体偏差）
  devOf(i) {
    const m = app.mod.wait.vel.get(i); if (m == null) return null;
    return m - app.mod.song.cur.notes[i].v - this.offset;
  },
  finish() {
    if (passStart == null || !app.mod.mic?.on) return;
    const t0 = Math.max(passStart, app.mod.clock.rangeStart()), t1 = app.mod.clock.t > t0 ? app.mod.clock.t : app.mod.clock.rangeEnd();
    passStart = null;
    const W = app.mod.wait, song = app.mod.song;
    const notes = song.cur.notes.filter(n => !n.g && app.mod.settings.isPracticed(n) && n.t >= t0 - 1e-3 && n.t < t1);
    if (notes.length < 6) return;
    const hit = notes.filter(n => W.hit.has(n.i)), missed = notes.filter(n => W.missed.has(n.i));
    const r = { total: notes.length, hit: hit.length, missed: missed.length };
    // 漏音最多的小节
    const per = new Map();
    for (const n of missed) per.set(n.b, (per.get(n.b) || 0) + 1);
    r.worst = [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([b, c]) => ({ b, c }));
    // 力度
    const withV = hit.filter(n => W.vel.has(n.i));
    if (withV.length >= 6) {
      const off = mean(withV.map(n => W.vel.get(n.i) - n.v));
      const mel = withV.filter(n => n.m), acc = withV.filter(n => n.h === 'L');
      if (mel.length >= 3 && acc.length >= 3) {
        r.balance = { got: mean(mel.map(n => W.vel.get(n.i))) - mean(acc.map(n => W.vel.get(n.i))), want: mean(mel.map(n => n.v)) - mean(acc.map(n => n.v)) };
      }
      const accDev = withV.filter(n => !n.m).map(n => W.vel.get(n.i) - n.v - off);
      if (accDev.length >= 4) r.evenness = std(accDev);
      const bars = new Map();
      for (const n of withV) { const a = bars.get(n.b) || []; a.push(W.vel.get(n.i)); bars.set(n.b, a); }
      if (bars.size >= 3) {
        const bs = [...bars.keys()].sort((a, b) => a - b);
        r.shape = { r: corr(bs.map(b => mean(bars.get(b))), bs.map(b => song.cur.byBar.get(b).lv ?? 64)), bars: bs.length };
      }
      r.overall = off;
    }
    this.last = r;
    app.bus.emit('report:ready', r);
  },
};
export default mod;
