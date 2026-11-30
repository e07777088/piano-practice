// 录音子系统：开着麦克风播放时，自动把你弹的录下来（只保留最近一遍）
// 直接收集原始声音数据（不用浏览器的 MediaRecorder 编码，避免平板上格式不支持而放不出来）
// 可以在练习小结里回放，或者下载成 WAV 文件
const MAX_SEC = 240;          // 最多录 4 分钟
let app, proc = null, sink = null, chunks = [], len = 0, take = null, player = null;

function encodeWav(data, sr) {
  const buf = new ArrayBuffer(44 + data.length * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}

const mod = {
  name: 'recorder',
  init(a) {
    app = a;
    app.bus.on('clock:play', () => this.start());
    app.bus.on('clock:pause', () => this.stop());
    app.bus.on('clock:loop', () => { this.stop(); this.start(); });
    app.bus.on('mic:state', s => { if (s === 'off') this.stop(); });
  },
  start() {
    const src = app.mod.mic?.source(), ctx = app.mod.audio.context();
    if (!app.mod.mic?.on || !src || !ctx || proc) return;
    proc = ctx.createScriptProcessor(4096, 1, 1);
    sink = ctx.createGain(); sink.gain.value = 0;          // 处理节点必须接到输出才会运行，用 0 音量接上
    chunks = []; len = 0;
    this.bars = [app.settings.barA, app.settings.barB];
    proc.onaudioprocess = e => {
      if (len > MAX_SEC * ctx.sampleRate) return;
      const d = new Float32Array(e.inputBuffer.getChannelData(0)); chunks.push(d); len += d.length;
    };
    src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
  },
  stop() {
    if (!proc) return;
    try { app.mod.mic.source()?.disconnect(proc); } catch (e) {}
    proc.disconnect(); sink.disconnect(); proc.onaudioprocess = null; proc = null;
    const ctx = app.mod.audio.context();
    if (len < ctx.sampleRate * 0.5) { app.bus.emit('recorder:ready', !!take); return; }   // 太短的不要
    const data = new Float32Array(len); let o = 0;
    for (const c of chunks) { data.set(c, o); o += c.length; }
    take = { data, sr: ctx.sampleRate, bars: this.bars };
    chunks = [];
    app.bus.emit('recorder:ready', true);
  },
  has() { return !!take; },
  play() {
    if (!take) return;
    app.mod.clock.pause(); this.stopPlay();
    const ctx = app.mod.audio.context();
    const b = ctx.createBuffer(1, take.data.length, take.sr); b.copyToChannel(take.data, 0);
    player = ctx.createBufferSource(); player.buffer = b; player.connect(ctx.destination); player.start();
  },
  stopPlay() { try { player?.stop(); } catch (e) {} player = null; },
  download() {
    if (!take) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(encodeWav(take.data, take.sr));
    a.download = `piano_bar${take.bars[0]}-${take.bars[1]}_${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.wav`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  },
};
export default mod;
