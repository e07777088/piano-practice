// 设置子系统：默认值 + 记住上次的设置（存在浏览器本地）
const KEY = 'piano-practice-settings-v1';
const DEFAULTS = {
  song: 'yuandai',
  barA: 1, barB: 999, loop: true,
  speed: 0.6,          // 0.1 ~ 1.0
  hand: 'both',        // 'R' | 'L' | 'both'  练习哪只手
  wait: false,         // 等待模式
  demo: true,          // 播放练习手的示范声音（等待模式下自动关闭示范）
  other: true,         // 播放另一只手
  fx: 'full',          // 特效：'off' | 'simple' | 'full'
  rainbow: true,       // 彩虹音符（特效关掉时不起作用）
  labels: 'jianpu',    // 'jianpu' | 'name' | 'none'
  fall: 3,             // 音符从顶部落到琴键要几秒（原速）
  vol: 0.8,
  mute: false,         // 关掉网页的钢琴声（示范、伴奏、点键）
  metro: false,        // 节拍器
  judge: 'melody',     // 麦克风识别时：'melody' 只判每拍旋律音（右手最高音）| 'all' 每个音都判
  metroSub: false,     // 节拍器打出每个八分音符
  metroVol: 0.7,
  score: true,         // 显示顶部琴谱条
  scoreH: 180,         // 琴谱条高度（像素）
};

let app;
const S = { ...DEFAULTS };

function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 隐私模式等存不了就算了 */ } }

export default {
  name: 'settings',
  values: S,
  init(a) {
    app = a;
    try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
    for (const k of Object.keys(S)) if (!(k in DEFAULTS)) delete S[k];
    app.settings = S;
  },
  set(k, v) {
    if (S[k] === v) return;
    S[k] = v; save();
    app.bus.emit('settings:change', { k, v });
  },
  // h = 'R' / 'L' 是两只手；'M' 是三行谱最上面那行（只自动弹，不练）
  isPracticed(n) { return n.h !== 'M' && (S.hand === 'both' || n.h === S.hand); },
};
