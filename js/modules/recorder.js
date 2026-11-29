// 录音子系统：开着麦克风播放时，自动把你弹的录下来（只保留最近一遍），练习小结里可以回放
let app, rec = null, chunks = [], url = null, audioEl = null;

const mod = {
  name: 'recorder',
  range: null,        // 这一遍录音对应的曲内时间 [开始, 结束]
  init(a) {
    app = a;
    app.bus.on('clock:play', () => this.start());
    app.bus.on('clock:pause', () => this.stop());
    app.bus.on('clock:loop', () => { this.stop(); setTimeout(() => app.mod.clock.playing && this.start(), 0); });
    app.bus.on('mic:state', s => { if (s === 'off') this.stop(); });
  },
  start() {
    const st = app.mod.mic?.stream();
    if (!app.mod.mic?.on || !st || !window.MediaRecorder || rec) return;
    try { rec = new MediaRecorder(st); } catch (e) { rec = null; return; }
    chunks = []; this.range = [app.mod.clock.t, null];
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      if (url) URL.revokeObjectURL(url);
      url = chunks.length ? URL.createObjectURL(new Blob(chunks, { type: rec?.mimeType || 'audio/webm' })) : null;
      rec = null; app.bus.emit('recorder:ready', !!url);
    };
    rec.start();
  },
  stop() { if (rec && rec.state !== 'inactive') { this.range && (this.range[1] = app.mod.clock.t); rec.stop(); } },
  has() { return !!url; },
  play() {
    if (!url) return;
    app.mod.clock.pause();
    audioEl?.pause(); audioEl = new Audio(url); audioEl.play();
  },
  stopPlay() { audioEl?.pause(); },
};
export default mod;
