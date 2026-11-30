// 麦克风子系统：听你弹的音，转成和触屏/键盘一样的 input 事件（来源 'mic'，带力度）
// 做法：每帧取一次频谱 -> 对每个音高把它的前 6 个泛音能量加起来（音高显著度）
//      -> 某个音高的显著度突然上升 = 这个音被弹下（起音）-> 排除泛音、排除网页自己放的声音 -> 发 input:on
// 校准：先安静 2 秒测环境噪音，再用中等力度弹 3 次中央 C，作为“中等力度”的参考。
const LO = 33, HI = 96;           // 识别范围 A1–C7
const HARM = [1, 2, 3, 4, 5, 6];
const LAG = 0.2;                // 从按下到识别出来大约的延迟（秒，真实时间）：分析窗口 + 测力度的 90ms
const RISE_DB = 6, ABOVE_NOISE_DB = 12, REFRACTORY = 0.18;
let app, ctx, stream, analyser, buf, srcNode;
// 八度和弦的低音：高八度的音会盖住它的偶数泛音，只能靠它独有的奇数泛音（3、5、7 倍频）判断
const ODD = [1, 3, 5, 7];
const oddHist = new Map();
const hist = new Map();           // pitch -> 最近几帧的显著度 dB
const lastOn = new Map();
let noise = null, ref = null;     // 校准结果

function salience(p, sr, N, harm = HARM) {
  const f0 = 440 * Math.pow(2, (p - 69) / 12);
  let s = 0;
  for (const h of harm) {
    const f = f0 * h; if (f > sr / 2 - 100) break;
    const c = f * N / sr, w = Math.max(0.6, c * 0.017);       // 约 ±0.3 个半音
    let m = 0;
    for (let i = Math.floor(c - w); i <= Math.ceil(c + w); i++) {
      if (i > 0 && i < buf.length) m = Math.max(m, Math.pow(10, buf[i] / 10));
    }
    s += m / Math.sqrt(h);
  }
  return 10 * Math.log10(s + 1e-12);
}

const mod = {
  name: 'mic',
  on: false,
  pending: new Map(),   // 起音后等 90ms 测力度
  phase: 'off',        // off | noise | level | on
  level: -100,         // 当前整体电平（给界面显示）
  init(a) {
    app = a;
    try { const c = JSON.parse(localStorage.getItem('piano-mic-calib') || 'null'); if (c) { noise = c.noise; ref = c.ref; } } catch (e) {}
  },
  stream() { return stream; },
  source() { return srcNode; },
  calibrated() { return !!(noise && ref != null); },
  // 麦克风输入流：识别和录音共用；两边都不用了才关掉
  users: new Set(),
  async open(who) {
    await app.mod.audio.unlock();
    ctx = app.mod.audio.context();
    if (!stream) {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('这个地址不能用麦克风：请用 https 网址或电脑上的 localhost 打开');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      srcNode = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser(); analyser.fftSize = 8192; analyser.smoothingTimeConstant = 0;
      srcNode.connect(analyser);
      buf = new Float32Array(analyser.frequencyBinCount);
    }
    this.users.add(who);
  },
  close(who) {
    this.users.delete(who);
    if (this.users.size || !stream) return;
    stream.getTracks().forEach(t => t.stop()); srcNode?.disconnect();
    stream = null; srcNode = null;
  },
  // 识别：纯流式，每帧分析完就丢，不保存声音
  async start() {
    await this.open('recog');
    this.on = true;
    this.phase = this.calibrated() ? 'on' : 'noise';
    app.bus.emit('mic:state', this.phase);
    if (this.phase === 'noise') this.calibrate();
  },
  stop() {
    this.close('recog');
    this.on = false; this.phase = 'off'; app.bus.emit('mic:state', 'off');
  },
  // 校准流程（界面由 ui 根据 mic:calib 事件显示）
  async calibrate() {
    this.phase = 'noise';
    app.bus.emit('mic:calib', { step: 'noise', msg: '请保持安静 2 秒，正在测环境噪音…' });
    const acc = new Array(HI - LO + 1).fill(-200);
    const t0 = performance.now();
    await new Promise(res => {
      const tick = () => {
        this.grab();
        for (let p = LO; p <= HI; p++) acc[p - LO] = Math.max(acc[p - LO], salience(p, ctx.sampleRate, analyser.fftSize));
        performance.now() - t0 < 2000 ? requestAnimationFrame(tick) : res();
      };
      tick();
    });
    noise = acc;
    this.phase = 'level';
    this.refs = [];
    app.bus.emit('mic:calib', { step: 'level', msg: '用你平时的中等力度，弹 3 次中央 C（C4），每次间隔一下', count: 0 });
  },
  finishCalib(skip) {
    if (skip || !this.refs?.length) ref = ref ?? (noise[60 - LO] + 30);
    else { const r = [...this.refs].sort((a, b) => a - b); ref = r[r.length >> 1]; }
    try { localStorage.setItem('piano-mic-calib', JSON.stringify({ noise, ref })); } catch (e) {}
    this.phase = 'on';
    app.bus.emit('mic:calib', { step: 'done' });
    app.bus.emit('mic:state', 'on');
  },
  grab() {
    analyser.getFloatFrequencyData(buf);
    let m = -200; for (let i = 5; i < 400; i++) m = Math.max(m, buf[i]);
    this.level = m;
  },
  update() {
    if (!this.on || this.phase === 'noise') return;
    this.grab();
    const sr = ctx.sampleRate, N = analyser.fftSize, now = ctx.currentTime;
    const sal = new Map(), rise = new Map();
    for (let p = LO - 1; p <= HI + 1; p++) sal.set(p, salience(p, sr, N));
    for (let p = LO; p <= HI; p++) {
      const s = sal.get(p), h = hist.get(p) || [];
      rise.set(p, h.length ? s - Math.min(...h) : 0);
      h.push(s); if (h.length > 8) h.shift(); hist.set(p, h);
    }
    // 整体一起变响（敲击的瞬间噪声、别的声音）不算某个音的起音：减去所有音高上升量的中位数
    const rs = [...rise.values()].sort((a, b) => a - b), medRise = rs[rs.length >> 1];
    const onsets = [];
    const expected = new Set(this.phase === 'on' ? app.mod.wait.expectedPitches() : [60]);
    for (let p = LO; p <= HI; p++) {
      const s = sal.get(p);
      // 谱上要的音门槛低一点（同一个音连弹时，前一个音还在响，上升量小）
      const restrike = expected.has(p) && now - (lastOn.get(p) || -9) < 1.5;   // 刚弹过、又要弹的同一个音
      if (rise.get(p) - Math.max(0, medRise) < (restrike ? 2.5 : expected.has(p) ? RISE_DB - 2.5 : RISE_DB + 1)) continue;
      if (s < noise[p - LO] + ABOVE_NOISE_DB) continue;
      if (s < sal.get(p - 1) + 2 || s < sal.get(p + 1) + 2) continue;      // 必须比相邻半音明显突出
      if (now - (lastOn.get(p) || 0) < REFRACTORY) continue;
      onsets.push(p);
    }
    for (const q of expected) {
      if (q < LO || q > HI) continue;
      const h = oddHist.get(q) || [];
      h.push(salience(q, sr, N, ODD)); if (h.length > 8) h.shift(); oddHist.set(q, h);
    }
    // 正在测力度的起音：起音后 ~100ms 内取最大值作为力度
    for (const [p, o] of this.pending) {
      o.peak = Math.max(o.peak, sal.get(p));
      if (now - o.at >= 0.09) { this.pending.delete(p); this.emit(p, o.peak); }
    }
    if (!onsets.length) return;
    if (this.phase === 'level') {
      if (onsets.includes(60)) {
        lastOn.set(60, now); this.refs.push(sal.get(60));
        app.bus.emit('mic:calib', { step: 'level', msg: '用你平时的中等力度，弹 3 次中央 C（C4），每次间隔一下', count: this.refs.length });
        if (this.refs.length >= 3) this.finishCalib(false);
      }
      return;
    }
    if (!expected.size || !app.mod.clock.playing && !app.settings.wait) return;
    const played = app.mod.audio.playedRecently(0.4);
    const set = new Set(onsets);
    for (const p of onsets) {
      // 泛音：下面一个八度/十二度/两个八度…有更响的音在响，而它本身不是谱上要的音
      if (!expected.has(p) && [12, 19, 24, 28, 31, 36].some(d => sal.get(p - d) > sal.get(p) - 6)) continue;
      // 谱上要的音，但它下面有个同时起音、也是谱上要的音，且它比那个音弱很多 -> 多半是泛音
      if (expected.has(p) && [12, 19, 24].some(d => set.has(p - d) && !expected.has(p - d) && sal.get(p - d) > sal.get(p) + 3)) continue;
      // 网页自己放出来的声音（伴奏、示范）
      if (played.some(q => q === p || [12, 19, 24].includes(p - q))) continue;
      // 只报告谱上要的音，或者它附近 ±2 个半音（最常见的按错）
      if (![...expected].some(q => Math.abs(q - p) <= 2)) continue;
      lastOn.set(p, now);
      this.pending.set(p, { at: now, peak: sal.get(p) });
    }
    // 八度和弦：上面的音识别到了，下面的音如果“奇数泛音”也同时变响，就算弹了
    for (const q of expected) {
      const up = [12, 24].map(d => q + d).find(u => expected.has(u) && (set.has(u) || (this.pending.has(u) && now - this.pending.get(u).at < 0.12)));
      if (up == null || set.has(q) || this.pending.has(q) || now - (lastOn.get(q) || 0) < REFRACTORY) continue;
      const h = oddHist.get(q) || [];
      const o = salience(q, sr, N, ODD);
      if (h.length && o - Math.min(...h) >= 3) {
        lastOn.set(q, now);
        this.pending.set(q, { at: now, peak: sal.get(q) });
      }
    }
  },
  emit(p, peak) {
    const vel = Math.max(1, Math.min(127, Math.round(64 + (peak - ref) * 2.5)));
    app.mod.input.noteOn(p, vel, 'mic', false, LAG);
    setTimeout(() => app.mod.input.noteOff(p, 'mic'), 120);
  },
};
export default mod;
