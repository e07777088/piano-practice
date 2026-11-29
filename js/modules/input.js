// 输入子系统：把各种“弹琴”来源统一成两个事件
//   'input:on'  { p 音高(MIDI 号), vel 力度 0-127, src 来源, sound 是否需要网页发声 }
//   'input:off' { p, src }
// 现在的来源：触屏/鼠标点琴键、电脑键盘。
// 以后麦克风(mic.js)、USB-MIDI(midi.js) 只要调用 app.mod.input.noteOn/noteOff 即可，其他子系统不用改。
let app;

// 电脑键盘 -> 相对 C4 的半音数
const KEYMAP = {};
'zsxdcvgbhnjm'.split('').forEach((k, i) => { KEYMAP[k] = i - 12; });
'q2w3er5t6y7u'.split('').forEach((k, i) => { KEYMAP[k] = i; });
'i9o0p'.split('').forEach((k, i) => { KEYMAP[k] = 12 + i; });

const mod = {
  name: 'input',
  held: new Map(),          // pitch -> src
  octave: 0,
  sources: { touch: true, keys: true },
  init(a) {
    app = a;
    this.bindTouch();
    this.bindKeys();
  },
  noteOn(p, vel = 80, src = 'touch', sound = true, lag = 0) {
    this.held.set(p, src);
    app.bus.emit('input:on', { p, vel, src, sound, lag });   // lag: 这个音实际是多少秒前弹的
  },
  noteOff(p, src = 'touch') {
    if (this.held.get(p) !== src) return;
    this.held.delete(p);
    app.bus.emit('input:off', { p, src });
  },
  bindTouch() {
    const cv = document.getElementById('cv');
    const ptr = new Map();
    cv.addEventListener('pointerdown', e => {
      const r = cv.getBoundingClientRect();
      const p = app.mod.render.keyAt(e.clientX - r.left, e.clientY - r.top);
      if (p == null) return;
      e.preventDefault(); cv.setPointerCapture(e.pointerId);
      ptr.set(e.pointerId, p); this.noteOn(p, 80, 'touch');
    });
    const up = e => { const p = ptr.get(e.pointerId); if (p != null) { ptr.delete(e.pointerId); this.noteOff(p, 'touch'); } };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  },
  bindKeys() {
    const down = new Map();
    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === '[' || k === ']') { this.octave = Math.max(-3, Math.min(3, this.octave + (k === ']' ? 1 : -1))); app.bus.emit('input:octave', this.octave); return; }
      if (!(k in KEYMAP) || e.repeat || down.has(k)) return;
      const p = 60 + KEYMAP[k] + 12 * this.octave;
      down.set(k, p); this.noteOn(p, 80, 'keys');
    });
    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase(), p = down.get(k);
      if (p != null) { down.delete(k); this.noteOff(p, 'keys'); }
    });
    window.addEventListener('blur', () => { for (const [k, p] of down) this.noteOff(p, 'keys'); down.clear(); });
  },
};
export default mod;
