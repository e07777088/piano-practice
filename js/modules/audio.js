// 声音子系统：钢琴采样（sounds/ 下每隔小三度一个采样，变调补齐中间的音）
// - 跟着时钟播放曲谱里的音（示范 / 伴奏）
// - 播放来自触屏、电脑键盘的声音
import { lowerBound } from './song.js';

const SAMPLE_LO = 33, SAMPLE_HI = 99, SAMPLE_STEP = 3;
let app, ctx = null, master = null;
const buffers = new Map();
const voices = new Map();   // 键盘按住的声音 pitch -> voice

async function loadSamples() {
  const jobs = [];
  for (let p = SAMPLE_LO; p <= SAMPLE_HI; p += SAMPLE_STEP) {
    jobs.push(fetch(`sounds/${p}.mp3`).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(buf => buffers.set(p, buf)).catch(() => {}));
  }
  await Promise.all(jobs);
}

const recent = [];          // 网页自己发出的音 {p, at}，给麦克风排除用
function voice(p, vel, when = 0) {
  if (!ctx || app.settings.mute) return null;
  recent.push({ p, at: ctx.currentTime }); if (recent.length > 64) recent.shift();
  const at = Math.max(ctx.currentTime, when || ctx.currentTime);
  const g = ctx.createGain();
  const amp = Math.pow(vel / 127, 1.5) * 2.2;
  g.connect(master);
  let src;
  const s = Math.min(SAMPLE_HI, Math.max(SAMPLE_LO, SAMPLE_LO + Math.round((p - SAMPLE_LO) / SAMPLE_STEP) * SAMPLE_STEP));
  const buf = buffers.get(s);
  if (buf) {
    src = ctx.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = Math.pow(2, (p - s) / 12);
    g.gain.setValueAtTime(amp, at);
  } else {   // 采样没加载到时的简易替代音
    src = ctx.createOscillator(); src.type = 'triangle';
    src.frequency.value = 440 * Math.pow(2, (p - 69) / 12);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(amp * 0.4, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, at + 2);
  }
  src.connect(g); src.start(at);
  return { src, g, release(t2) {
    const r = Math.max(ctx.currentTime, t2 || ctx.currentTime);
    g.gain.cancelScheduledValues(r); g.gain.setValueAtTime(g.gain.value || amp, r);
    g.gain.setTargetAtTime(0, r, 0.08); src.stop(r + 0.6);
  } };
}

const mod = {
  name: 'audio',
  idx: 0,
  ready: false,
  init(a) {
    app = a;
    app.bus.on('clock:seek', t => { this.idx = lowerBound(app.mod.song.cur.notes, t); });
    app.bus.on('song:loaded', () => { this.idx = lowerBound(app.mod.song.cur.notes, app.mod.clock.t); });
    app.bus.on('settings:change', ({ k, v }) => { if (k === 'vol' && master) master.gain.value = v; });
    app.bus.on('input:on', e => { if (e.sound) { voices.get(e.p)?.release(); voices.set(e.p, voice(e.p, e.vel)); } });
    app.bus.on('input:off', e => { const v = voices.get(e.p); if (v) { v.release(); voices.delete(e.p); } });
  },
  // 需要在用户点击之后调用（平板浏览器的限制）
  async unlock() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = app.settings.vol; master.connect(ctx.destination);
      loadSamples().then(() => { this.ready = true; });
    }
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  },
  context() { return ctx; },
  // 最近 sec 秒内网页自己发出过的音高
  playedRecently(sec = 0.4) { const t = ctx ? ctx.currentTime : 0; return recent.filter(r => t - r.at < sec).map(r => r.p); },
  // 节拍器的“嗒”声：level 2=重拍 1=拍 0=细分
  click(level) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = level === 2 ? 1760 : level === 1 ? 1320 : 990;
    const amp = (level === 2 ? 0.5 : level === 1 ? 0.35 : 0.18) * app.settings.metroVol;
    g.gain.setValueAtTime(amp, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.06);
  },
  update() {
    const clock = app.mod.clock;
    if (!ctx || !clock.playing) return;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});   // 平板偶尔会被系统打断
    const S = app.settings, notes = app.mod.song.cur.notes, t = clock.t;
    while (this.idx < notes.length && notes[this.idx].t <= t) {
      const n = notes[this.idx++];
      if (t - n.t > 0.25) continue;                         // 跳过太久以前的（比如切回标签页时）
      const practiced = app.mod.settings.isPracticed(n);
      const on = practiced ? (S.demo && !S.wait) : S.other;
      if (!on) continue;
      const v = voice(n.p, n.v);
      if (v) v.release(ctx.currentTime + Math.max(0.08, n.d / S.speed));
    }
  },
};
export default mod;
