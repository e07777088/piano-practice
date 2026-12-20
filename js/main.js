// 主程序：只负责框架 —— 加载子系统、提供消息总线和共享状态、驱动每帧循环。
// 具体功能都在 js/modules/ 下的各个子系统里。新增子系统 = 写一个模块文件 + 在 MODULES 里加一行。
//
// 子系统约定（每个模块默认导出一个对象）：
//   name            子系统名，其他模块可通过 app.mod[name] 调用它
//   init(app)       启动时调用一次（可以是 async）
//   update(dt, now) 每帧调用，dt = 距上一帧的秒数（真实时间）
//   draw(now)       每帧在所有 update 之后调用
import settings from './modules/settings.js';
import song from './modules/song.js';
import clock from './modules/clock.js';
import wait from './modules/wait.js';
import audio from './modules/audio.js';
import input from './modules/input.js';
import rainbow from './modules/rainbow.js';
import fx from './modules/fx.js';
import render from './modules/render.js';
import score from './modules/score.js';
import metronome from './modules/metronome.js';
import mic from './modules/mic.js';
import recorder from './modules/recorder.js';
import practiceReport from './modules/report.js';
import ui from './modules/ui.js';

const MODULES = [settings, song, clock, wait, audio, metronome, input, mic, recorder, practiceReport, rainbow, fx, render, score, ui];

// 消息总线：模块之间不直接互相依赖，用事件通知
const handlers = new Map();
const bus = {
  on(ev, fn) { (handlers.get(ev) || handlers.set(ev, []).get(ev)).push(fn); },
  emit(ev, data) { for (const fn of handlers.get(ev) || []) { try { fn(data); } catch (e) { report(e); } } },
};

const app = {
  bus,
  mod: {},          // 各子系统：app.mod.clock、app.mod.audio …
  limiters: [],     // 时钟推进前的“闸门”（等待模式用）：fn(t, nextT) => 允许推进到的时间
};
window.app = app;   // 方便在浏览器控制台调试

function report(e) {
  console.error(e);
  const box = document.getElementById('err');
  box.hidden = false; box.textContent = '出错了：' + (e && (e.stack || e.message) || e);
}
window.addEventListener('error', e => report(e.error || e.message));
window.addEventListener('unhandledrejection', e => report(e.reason));

async function boot() {
  for (const m of MODULES) app.mod[m.name] = m;
  for (const m of MODULES) if (m.init) await m.init(app);
  bus.emit('app:ready');
  let last = performance.now();
  const frame = now => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    try {
      for (const m of MODULES) if (m.update) m.update(dt, now);
      for (const m of MODULES) if (m.draw) m.draw(now);
    } catch (e) { report(e); return; }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
boot().catch(report);

// 离线缓存：只在正式网址（https）上启用；电脑本地 localhost 调试时不缓存，改了文件刷新就能看到
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('离线缓存注册失败', e));
}
