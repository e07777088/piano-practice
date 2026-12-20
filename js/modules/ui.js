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
    $('fx').onchange = e => set('fx', e.target.value);
    $('rainbow').onchange = e => set('rainbow', e.target.checked);
    $('judge').onchange = e => set('judge', e.target.value);
    $('fall').oninput = e => { set('fall', +e.target.value); this.sync(); };
    $('vol').oninput = e => set('vol', +e.target.value / 100);
    $('metro').onchange = e => { app.mod.audio.unlock(); set('metro', e.target.checked); };
    $('metroSub').onchange = e => set('metroSub', e.target.checked);
    $('metroVol').oninput = e => set('metroVol', +e.target.value / 100);
    $('scoreOn').onchange = e => set('score', e.target.checked);
    $('scoreH').oninput = e => set('scoreH', +e.target.value);
    // 麦克风
    const micBtn = $('micBtn'), meter = $('micLevel');
    micBtn.onclick = async () => {
      const mic = app.mod.mic;
      if (mic.on) { mic.stop(); return; }
      try { await mic.start(); } catch (e) { this.toast('麦克风打不开：' + (e.message || e), 4000); }
    };
    $('recalib').onclick = async () => {
      const mic = app.mod.mic;
      try { if (!mic.on) await mic.start(); mic.calibrate(); } catch (e) { this.toast('麦克风打不开：' + (e.message || e), 4000); }
    };
    $('calibSkip').onclick = () => app.mod.mic.finishCalib(true);
    app.bus.on('mic:state', s => { micBtn.classList.toggle('on', s !== 'off'); meter.hidden = s === 'off'; });
    app.bus.on('mic:calib', c => {
      $('micCalib').hidden = c.step === 'done';
      if (c.step !== 'done') { $('calibMsg').textContent = c.msg; $('calibCount').textContent = c.step === 'level' ? '●'.repeat(c.count) + '○'.repeat(3 - c.count) : '…'; }
    });
    const tickMeter = () => { if (app.mod.mic.on) meter.firstChild.style.width = Math.max(0, Math.min(100, (app.mod.mic.level + 90) * 1.6)) + '%'; requestAnimationFrame(tickMeter); };
    tickMeter();
    // 练习小结
    app.bus.on('report:ready', r => this.showReport(r));
    // 录音（和识别分开）
    const recBtn = $('recBtn'), recPlay = $('recPlay'), recSave = $('recSave'), R = app.mod.recorder;
    recBtn.onclick = async () => { try { await R.toggle(); } catch (e) { this.toast('麦克风打不开：' + (e.message || e), 4000); } };
    recPlay.onclick = async () => {
      if (R.playing()) return R.stopPlay();
      try { await R.play(); } catch (e) { this.toast('回放失败：' + (e.message || e.name || e), 5000); }
    };
    recSave.onclick = () => this.openSave();
    $('saveClose').onclick = () => { $('saveBox').hidden = true; };
    $('saveCopy').onclick = async () => {
      const u = $('saveSite').textContent;
      try { await navigator.clipboard.writeText(u); this.toast('已复制网址，到浏览器地址栏粘贴打开', 3000); }
      catch (e) { const r = document.createRange(); r.selectNodeContents($('saveSite')); getSelection().removeAllRanges(); getSelection().addRange(r); this.toast('复制不了，已选中网址，请长按复制', 4000); }
    };
    // 从「在浏览器中打开」过来的（?save=1）：等上次录音读出来后直接弹保存框
    if (new URLSearchParams(location.search).has('save')) {
      app.bus.on('recorder:state', st => { if (st === 'ready' && $('saveBox').hidden && !this._saveShown) { this._saveShown = true; this.openSave(); } });
    }
    $('saveShare').onclick = async () => {
      try { const r = await R.share(); if (r === 'shared') $('saveBox').hidden = true; } catch (e) { this.toast('分享失败：' + (e.message || e.name || e) + '，试试下面的方式', 5000); }
    };
    app.bus.on('recorder:state', st => {
      recBtn.classList.toggle('on', st === 'rec');
      recPlay.hidden = recSave.hidden = !R.has() || st === 'rec';
      recPlay.textContent = st === 'playing' ? '■' : '▶';
      if (st === 'ready' && R.info().old && this._lastRecState === undefined) this.toast(`有上次的录音（${Math.round(R.info().sec)} 秒），可以 ▶ 回放或 ⬇ 保存`, 3000);
      if (st === 'ready' && !R.playing() && this._lastRecState === 'rec') {
        const i = R.info();
        this.toast(`录好了：${Math.floor(i.sec / 60)}:${String(Math.round(i.sec % 60)).padStart(2, '0')}，最大音量 ${Math.round(i.peakDb)} dB${i.peakDb < -45 ? '（几乎没录到声音，检查麦克风权限）' : ''}`, 4000);
      }
      if (st === 'idle' && this._lastRecState === 'rec') this.toast('录音太短或没有录到声音', 4000);
      this._lastRecState = st;
    });
    const tickRec = () => { recBtn.textContent = R.recording ? `⏹ ${Math.floor(R.elapsed() / 60)}:${String(Math.floor(R.elapsed() % 60)).padStart(2, '0')}` : '⏺ 录音'; requestAnimationFrame(tickRec); };
    tickRec();
    // 静音
    const muteBtn = $('muteBtn');
    muteBtn.onclick = () => { set('mute', !S.mute); this.sync(); };
    $('repClose').onclick = () => { $('report').hidden = true; app.mod.recorder.stopPlay(); };

    $('repLoop').onclick = () => {
      const w = this._worst; if (!w || !w.length) return;
      const bs = w.map(x => x.b), a = Math.min(...bs), b = Math.max(...bs);
      const [A, B] = b - a <= 3 ? [a, b] : [w[0].b, w[0].b];
      set('barA', A); set('barB', B); clock.clampRange(); this.sync(); clock.toStart(); $('report').hidden = true;
    };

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
  async openSave() {
    const R = app.mod.recorder, $ = id => document.getElementById(id), name = R.fileName();
    const i = R.info();
    $('saveName').textContent = name + (i.old ? '（上次录的）' : '');
    const site = location.origin + location.pathname.replace(/[^/]*$/, '') + '?save=1';
    $('saveStandalone').hidden = !R.standalone();
    $('saveSite').textContent = location.origin + location.pathname.replace(/[^/]*$/, '');
    $('saveOpen').href = site;
    $('saveUA').textContent = '浏览器：' + navigator.userAgent;
    $('saveShare').hidden = !R.canShare();
    const prep = (a, href) => { a.classList.toggle('off', !href); if (href) { a.href = href; a.download = name; } else a.removeAttribute('href'); };
    prep($('saveA'), R.wavUrl());
    prep($('saveB'), null); prep($('saveC'), null);
    $('saveC').hidden = false;
    $('saveBox').hidden = false;
    R.dataUrl().then(u => prep($('saveB'), u)).catch(() => {});
    R.swUrl().then(u => { if (u) { prep($('saveC'), u); $('saveC').removeAttribute('download'); } else $('saveC').hidden = true; }).catch(() => { $('saveC').hidden = true; });
  },
  sync() {
    const S = app.settings, song = app.mod.song;
    if (!song.cur) return;
    for (const id of ['barA', 'barB']) { $(id).min = song.firstBar(); $(id).max = song.lastBar(); $(id).value = S[id]; }
    $('loop').checked = S.loop;
    $('speed').value = Math.round(S.speed * 100); $('speedVal').textContent = Math.round(S.speed * 100) + '%';
    for (const b of $('hand').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === S.hand);
    $('wait').checked = S.wait; $('demo').checked = S.demo; $('other').checked = S.other;
    $('labels').value = S.labels; $('fx').value = S.fx; $('rainbow').checked = S.rainbow; $('judge').value = S.judge;
    $('fall').value = S.fall; $('fallVal').textContent = S.fall + ' 秒';
    $('vol').value = Math.round(S.vol * 100);
    $('metro').checked = S.metro; $('metroSub').checked = S.metroSub; $('metroVol').value = Math.round(S.metroVol * 100);
    $('scoreOn').checked = S.score; $('scoreH').value = S.scoreH;
    $('muteBtn').textContent = S.mute ? '🔇' : '🔊'; $('muteBtn').classList.toggle('on', S.mute);
  },
  showReport(r) {
    const pct = Math.round(r.hit / r.total * 100);
    const lines = [`<p>弹中 <b>${r.hit}</b> / ${r.total}（${pct}%），漏掉 ${r.missed} 个</p>`];
    this._worst = r.worst;
    if (r.worst.length) lines.push(`<p>漏音最多：${r.worst.map(w => `第 ${w.b} 小节（${w.c}）`).join('、')}</p>`);
    if (r.balance) {
      const d = r.balance.got - r.balance.want;
      lines.push(`<p>旋律比伴奏响 <b>${Math.round(r.balance.got)}</b>（目标 ${Math.round(r.balance.want)}）：${Math.abs(d) < 6 ? '平衡不错' : d < 0 ? '旋律再突出一点，或者左手再轻一点' : '伴奏可以稍微多一点'}</p>`);
    }
    if (r.evenness != null) lines.push(`<p>非旋律音均匀度：起伏 ±<b>${Math.round(r.evenness)}</b>（${r.evenness < 8 ? '很均匀' : r.evenness < 14 ? '还可以' : '忽大忽小，慢速单练这只手'}）</p>`);
    if (r.shape) lines.push(`<p>强弱起伏和目标的吻合度：<b>${isNaN(r.shape.r) ? '—' : r.shape.r.toFixed(2)}</b>（1 = 完全跟上，0 = 没有起伏；${r.shape.bars} 个小节）</p>`);
    if (r.overall != null) lines.push(`<p class="hint">整体比目标${r.overall > 0 ? '响' : '轻'} ${Math.abs(Math.round(r.overall))}（只作参考：换琴、换位置都会变）</p>`);
    document.getElementById('reportBody').innerHTML = lines.join('');
    document.getElementById('repLoop').hidden = !r.worst.length;
    document.getElementById('report').hidden = false;
  },
  toast(msg, ms = 1200) {
    let el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);background:#2a2e3a;padding:6px 14px;border-radius:8px;z-index:8'; document.body.appendChild(el); }
    el.textContent = msg; el.style.display = 'block';
    clearTimeout(this._tt); this._tt = setTimeout(() => { el.style.display = 'none'; }, ms);
  },
};
export default mod;
