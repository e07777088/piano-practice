// 琴谱条子系统：顶部一行横向五线谱（songs/<曲名>.svg），光标跟着当前播放位置走
// - 播放时自动跟随（光标停在左边约 1/3 处）
// - 手指左右滑动可以翻看；轻点某个小节 = 跳到这个小节
// - 右上角输入小节号可以跳转；翻看后点“跟随”回到当前位置
let app, box, inner, cursor, hilite, followBtn, jump;
let svgEl = null, bars = [];      // bars[i] = {n, x, w}（相对 inner 左边的像素）
let offset = 0, follow = true, lastManual = 0;

function measure() {
  if (!svgEl) return;
  const h = box.clientHeight;
  svgEl.style.height = h + 'px'; svgEl.style.width = 'auto';
  const base = svgEl.getBoundingClientRect().left;
  const ms = svgEl.querySelectorAll('g.measure');
  const song = app.mod.song.cur;
  bars = [...ms].map((m, i) => {
    const r = m.getBoundingClientRect();
    return { n: song.bars[i] ? song.bars[i].n : i + 1, x: r.left - base, w: r.width };
  });
}

function xAt(t) {
  if (!bars.length) return 0;
  const song = app.mod.song;
  const b = song.barAt(Math.max(t, song.cur.bars[0].t));
  const sb = bars.find(x => x.n === b.n); if (!sb) return 0;
  const t0 = song.barStart(b.n), t1 = song.barEnd(b.n);
  const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  // 小节开头有谱号/拍号时，留一点边距
  return sb.x + sb.w * (0.04 + 0.92 * f);
}

function setFollow(v) { follow = v; followBtn.hidden = v; }

const mod = {
  name: 'score',
  init(a) {
    app = a;
    box = document.getElementById('score');
    inner = box.querySelector('.inner');
    cursor = box.querySelector('.cursor');
    hilite = box.querySelector('.hilite');
    followBtn = document.getElementById('scoreFollow');
    jump = document.getElementById('scoreJump');
    followBtn.onclick = () => setFollow(true);
    jump.onchange = () => {
      const n = +jump.value; if (!n) return;
      app.mod.clock.seekBar(n); setFollow(true); jump.value = ''; jump.blur();
    };
    new ResizeObserver(() => measure()).observe(box);
    app.bus.on('song:loaded', s => this.load(s));
    app.bus.on('clock:play', () => setFollow(true));
    app.bus.on('settings:change', ({ k }) => { if (k === 'score' || k === 'scoreH') this.applyVisibility(); });
    this.bindSwipe();
    this.applyVisibility();
  },
  applyVisibility() {
    box.hidden = !app.settings.score;
    box.style.height = app.settings.scoreH + 'px';
    requestAnimationFrame(measure);
  },
  async load(s) {
    inner.querySelector('svg')?.remove(); svgEl = null; bars = [];
    try {
      const r = await fetch(`songs/${s.id}.svg`, { cache: 'no-cache' });
      if (!r.ok) throw new Error('no svg');
      inner.insertAdjacentHTML('afterbegin', await r.text());
      svgEl = inner.querySelector('svg');
      box.classList.remove('empty');
      requestAnimationFrame(measure);
    } catch (e) { box.classList.add('empty'); }
  },
  bindSwipe() {
    let start = null;
    box.addEventListener('pointerdown', e => {
      if (e.target.closest('.tools')) return;
      start = { x: e.clientX, off: offset, moved: false, id: e.pointerId };
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) > 8) { start.moved = true; setFollow(false); lastManual = performance.now(); }
      if (start.moved) offset = Math.max(0, start.off - dx);
    });
    const end = e => {
      if (!start) return;
      if (!start.moved) {   // 轻点 = 跳到这个小节
        const x = e.clientX - box.getBoundingClientRect().left + offset;
        const b = bars.find(b => x >= b.x && x < b.x + b.w);
        if (b) { app.mod.clock.seekBar(b.n); setFollow(true); }
      }
      start = null;
    };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', () => { start = null; });
    // 电脑上用鼠标滚轮横向翻
    box.addEventListener('wheel', e => {
      e.preventDefault(); setFollow(false); lastManual = performance.now();
      offset = Math.max(0, offset + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
    }, { passive: false });
  },
  draw() {
    if (!svgEl || box.hidden || !bars.length) return;
    const t = app.mod.clock.t, W = box.clientWidth;
    const x = xAt(t);
    // 播放中翻看超过 4 秒自动回到跟随
    if (!follow && app.mod.clock.playing && performance.now() - lastManual > 4000) setFollow(true);
    if (follow) {
      const target = Math.max(0, x - W * 0.3);
      offset += (target - offset) * (Math.abs(target - offset) > W ? 1 : 0.2);
    }
    const last = bars[bars.length - 1];
    offset = Math.min(offset, Math.max(0, last.x + last.w - W + 40));
    inner.style.transform = `translateX(${-offset}px)`;
    cursor.style.transform = `translateX(${x}px)`;
    const b = app.mod.song.barAt(Math.max(t, app.mod.song.cur.bars[0].t));
    const sb = bars.find(q => q.n === b.n);
    if (sb) { hilite.style.transform = `translateX(${sb.x}px)`; hilite.style.width = sb.w + 'px'; }
  },
};
export default mod;
