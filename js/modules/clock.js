// 时钟子系统：曲内时间（秒，按原速计）、播放/暂停、调速、小节循环
// 起点前留一点时间让音符落下来：原速 1.5 秒；慢速时按真实时间约 2.5 秒算，免得 10% 速度要等 15 秒
const leadIn = () => Math.max(0.25, Math.min(1.5, 2.5 * app.settings.speed));
let app;

const mod = {
  name: 'clock',
  t: 0,
  playing: false,
  init(a) {
    app = a;
    app.bus.on('song:loaded', () => { this.clampRange(); this.toStart(); });
    app.bus.on('settings:change', ({ k }) => {
      if (k === 'barA' || k === 'barB') { this.clampRange(); this.toStart(); }
    });
  },
  clampRange() {
    const S = app.settings, song = app.mod.song;
    const lo = song.firstBar(), hi = song.lastBar();
    let a = Math.min(hi, Math.max(lo, S.barA | 0 || lo)), b = Math.min(hi, Math.max(lo, S.barB | 0 || hi));
    if (b < a) b = a;
    S.barA = a; S.barB = b;
  },
  rangeStart() { return app.mod.song.barStart(app.settings.barA); },
  rangeEnd() { return app.mod.song.barEnd(app.settings.barB); },
  play() {
    if (this.playing) return;
    if (this.t >= this.rangeEnd() - 1e-3) this.toStart();
    this.playing = true; app.bus.emit('clock:play');
  },
  pause() { if (!this.playing) return; this.playing = false; app.bus.emit('clock:pause'); },
  toggle() { this.playing ? this.pause() : this.play(); },
  seek(t) { this.t = t; app.bus.emit('clock:seek', t); },
  toStart() { this.seek(this.rangeStart() - leadIn()); },
  seekBar(n) {
    const song = app.mod.song;
    n = Math.min(song.lastBar(), Math.max(song.firstBar(), n));
    this.seek(song.barStart(n) - (this.playing ? leadIn() : 0));
  },
  update(dt) {
    if (!this.playing) return;
    let nt = this.t + dt * app.settings.speed;
    for (const lim of app.limiters) nt = lim(this.t, nt);
    const end = this.rangeEnd();
    if (nt >= end) {
      if (app.settings.loop) { this.toStart(); app.bus.emit('clock:loop'); return; }
      this.t = end; this.pause(); return;
    }
    this.t = nt;
  },
};
export default mod;
