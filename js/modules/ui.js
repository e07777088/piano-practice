// 控制栏子系统：顶部按钮、滑块和快捷键，全部通过 settings / clock 子系统生效
let app;
const $ = id => document.getElementById(id);

const mod = {
  name: 'ui',
  init(a) {
    app = a;
    const S = app.settings, set = (k, v) => app.mod.settings.set(k, v), clock = app.mod.clock;

    // 曲目
    const sel = $('song');
    sel.innerHTML = app.mod.song.list.map(s => `<option value="${s.id}">${s.title}</option>`).join('');
    sel.value = S.song;
    app.bus.on('song:loaded', s => { sel.value = s.id; });
    sel.onchange = () => { clock.pause(); app.mod.song.load(sel.value); };

    // 开始遮罩（解锁声音）
    $('start').addEventListener('pointerdown', async () => { await app.mod.audio.unlock(); $('start').classList.add('gone'); });

    $('play').onclick = () => { app.mod.audio.unlock(); clock.toggle(); };
    $('restart').onclick = () => clock.toStart();

    const barA = $('barA'), barB = $('barB');
    const commitBars = () => { set('barA', +barA.value); set('barB', +barB.value); clock.clampRange(); this.sync(); clock.toStart(); };
    barA.onchange = barB.onchange = commitBars;
    $('loop').onchange = e => set('loop', e.target.checked);

    $('speed').oninput = e => { set('speed', +e.target.value / 100); this.sync(); };
    for (const b of $('hand').querySelectorAll('button')) b.onclick = () => { set('hand', b.dataset.v); this.sync(); };
    $('wait').onchange = e => set('wait', e.target.checked);
    $('demo').onchange = e => set('demo', e.target.checked);
    $('other').onchange = e => set('other', e.target.checked);
    $('labels').onchange = e => set('labels', e.target.value);
    $('fall').oninput = e => { set('fall', +e.target.value); this.sync(); };
    $('vol').oninput = e => set('vol', +e.target.value / 100);
    $('metro').onchange = e => { app.mod.audio.unlock(); set('metro', e.target.checked); };
    $('metroSub').onchange = e => set('metroSub', e.target.checked);
    $('metroVol').oninput = e => set('metroVol', +e.target.value / 100);
    $('scoreOn').onchange = e => set('score', e.target.checked);
    $('scoreH').oninput = e => set('scoreH', +e.target.value);
    $('more').onclick = () => { $('panel').hidden = !$('panel').hidden; window.dispatchEvent(new Event('resize')); };

    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' && e.target.type === 'number') return;
      if (e.code === 'Space') { e.preventDefault(); app.mod.audio.unlock(); clock.toggle(); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const cur = app.mod.song.barAt(Math.max(0, clock.t + 0.01)).n;
        clock.seekBar(cur + (e.key === 'ArrowRight' ? 1 : -1));
      } else if (e.key === 'Home') clock.toStart();
    });

    app.bus.on('song:loaded', () => this.sync());
    app.bus.on('clock:play', () => { $('play').textContent = '❚❚'; });
    app.bus.on('clock:pause', () => { $('play').textContent = '▶'; });
    app.bus.on('input:octave', o => this.toast(`电脑键盘八度 ${o > 0 ? '+' : ''}${o}`));
    this.sync();
  },
  sync() {
    const S = app.settings, song = app.mod.song;
    if (!song.cur) return;
    for (const id of ['barA', 'barB']) { $(id).min = song.firstBar(); $(id).max = song.lastBar(); $(id).value = S[id]; }
    $('loop').checked = S.loop;
    $('speed').value = Math.round(S.speed * 100); $('speedVal').textContent = Math.round(S.speed * 100) + '%';
    for (const b of $('hand').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === S.hand);
    $('wait').checked = S.wait; $('demo').checked = S.demo; $('other').checked = S.other;
    $('labels').value = S.labels;
    $('fall').value = S.fall; $('fallVal').textContent = S.fall + ' 秒';
    $('vol').value = Math.round(S.vol * 100);
    $('metro').checked = S.metro; $('metroSub').checked = S.metroSub; $('metroVol').value = Math.round(S.metroVol * 100);
    $('scoreOn').checked = S.score; $('scoreH').value = S.scoreH;
  },
  toast(msg) {
    let el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);background:#2a2e3a;padding:6px 14px;border-radius:8px;z-index:8'; document.body.appendChild(el); }
    el.textContent = msg; el.style.display = 'block';
    clearTimeout(this._tt); this._tt = setTimeout(() => { el.style.display = 'none'; }, 1200);
  },
};
export default mod;
