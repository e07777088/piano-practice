// 录音子系统：和识别分开，只有点“⏺ 录音”才录；再点一下停止。只保留最近一次，存在内存里（16 位），
// 不会自动存文件；可以回放，或者点“⬇”下载成 WAV。最长 5 分钟，到了自动停。
// 直接收集原始声音数据（不用 MediaRecorder 编码，避免平板上格式不支持）
const MAX_SEC = 300;
let app, proc = null, sink = null, src = null, chunks = [], len = 0, take = null, player = null, t0 = 0;

function encodeWav(data, sr) {
  const buf = new ArrayBuffer(44 + data.length * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, data.length * 2, true);
  new Int16Array(buf, 44).set(data);
  return new Blob([buf], { type: 'audio/wav' });
}

const mod = {
  name: 'recorder',
  recording: false,
  init(a) { app = a; },
  elapsed() { return this.recording ? (performance.now() - t0) / 1000 : 0; },
  async start() {
    if (this.recording) return;
    this.stopPlay();
    await app.mod.mic.open('rec');
    const ctx = app.mod.audio.context();
    src = app.mod.mic.source();
    proc = ctx.createScriptProcessor(4096, 1, 1);
    sink = ctx.createGain(); sink.gain.value = 0;          // 处理节点必须接到输出才会运行，用 0 音量接上
    if (take?.url) URL.revokeObjectURL(take.url);
    chunks = []; len = 0; take = null; t0 = performance.now();
    this.bars = [app.settings.barA, app.settings.barB];
    proc.onaudioprocess = e => {
      const f = e.inputBuffer.getChannelData(0), d = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) d[i] = Math.max(-1, Math.min(1, f[i])) * 0x7fff;
      chunks.push(d); len += d.length;
      if (len > MAX_SEC * ctx.sampleRate) setTimeout(() => this.stop(), 0);
    };
    src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
    this.recording = true;
    app.bus.emit('recorder:state', 'rec');
  },
  stop() {
    if (!this.recording) return;
    try { src.disconnect(proc); } catch (e) {}
    proc.disconnect(); sink.disconnect(); proc.onaudioprocess = null; proc = null;
    app.mod.mic.close('rec');
    this.recording = false;
    const sr = app.mod.audio.context().sampleRate;
    if (len > sr * 0.5) {
      const data = new Int16Array(len); let o = 0;
      for (const c of chunks) { data.set(c, o); o += c.length; }
      let peak = 0; for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; }
      take = { data, sr, bars: this.bars, sec: len / sr, peakDb: 20 * Math.log10(peak / 0x7fff + 1e-9) };
    }
    chunks = [];
    app.bus.emit('recorder:state', take ? 'ready' : 'idle');
  },
  toggle() { return this.recording ? this.stop() : this.start(); },
  has() { return !!take; },
  playing() { return !!player; },
  info() { return take && { sec: take.sec, peakDb: take.peakDb }; },
  fileName() { return `piano_bar${take.bars[0]}-${take.bars[1]}_${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.wav`; },
  wavUrl() { if (!take.url) take.url = URL.createObjectURL(encodeWav(take.data, take.sr)); return take.url; },
  // 回放：用普通的 <audio> 播放 WAV（各浏览器都支持），失败时把原因告诉界面
  async play() {
    if (!take) return;
    app.mod.clock.pause(); this.stopPlay();
    player = new Audio(this.wavUrl());
    player.onended = () => { player = null; app.bus.emit('recorder:state', 'ready'); };
    app.bus.emit('recorder:state', 'playing');
    try { await player.play(); }
    catch (e) { player = null; app.bus.emit('recorder:state', 'ready'); throw e; }
  },
  stopPlay() { if (player) { player.onended = null; try { player.pause(); } catch (e) {} player = null; app.bus.emit('recorder:state', take ? 'ready' : 'idle'); } },
  // 保存：平板浏览器各家下载方式不一样，准备几种方式让用户挑
  //  share: 系统分享面板；blob: 普通下载；data: 把文件内容直接写进链接；sw: 由离线缓存（service worker）当成真实网址提供
  canShare() {
    if (!take || !navigator.canShare) return false;
    try { return navigator.canShare({ files: [new File([new Blob()], 'x.wav', { type: 'audio/wav' })] }); } catch (e) { return false; }
  },
  async share() {
    const name = this.fileName();
    const file = new File([encodeWav(take.data, take.sr)], name, { type: 'audio/wav' });
    try { await navigator.share({ files: [file], title: name }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancel'; throw e; }
  },
  dataUrl() {
    if (take.dataUrl) return Promise.resolve(take.dataUrl);
    return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(take.dataUrl = r.result); r.onerror = () => bad(r.error); r.readAsDataURL(encodeWav(take.data, take.sr)); });
  },
  async swUrl() {
    if (take.swUrl) return take.swUrl;
    if (!('caches' in window) || !navigator.serviceWorker?.controller) return null;
    const url = new URL('rec/' + this.fileName(), location.href).href;
    const c = await caches.open('rec-store');
    for (const k of await c.keys()) await c.delete(k);      // 只留最近一次
    await c.put(url, new Response(encodeWav(take.data, take.sr), { headers: { 'Content-Type': 'audio/wav', 'Content-Disposition': `attachment; filename="${this.fileName()}"` } }));
    return take.swUrl = url;
  },
};
export default mod;
