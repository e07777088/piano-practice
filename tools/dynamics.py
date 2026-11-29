"""生成“目标力度”：原曲录音的每小节响度 + 谱上力度记号 + 乐句规则 -> 每个音的力度 v，以及每小节的目标力度 lv
用法: python tools/dynamics.py songs/yuandai.json tools/data/yuandai.loud.json [songs/yuandai.dyn.json]
  第三个文件可选：你手动调整的小节力度 {"小节号": +/-数值, ...}，正数更强
规则（可以按耳朵调整下面的常数）:
  小节基准 = 0.5 * 谱上力度 + 0.5 * 录音响度换算的力度（最响的小节≈95，每 dB 约 2.2）
  乐句: 每 4 小节一句(从第 1 小节算)，句内第 1-4 小节 +0/+2/+4/+1，句尾最后一个音 -6
  拍子: 6/8 每小节第一拍 +4，第二大拍 +2
  长音(>=附点四分) +3；同一只手连续同音，后一个 -3
  旋律 = 小节基准；右手其他音 -16；左手低音(小节第一拍最低音) -12；左手其他 -20
"""
import json, sys

def main(song_p, loud_p, adj_p=None):
    song = json.load(open(song_p, encoding='utf-8'))
    loud = {o['n']: o['db'] for o in json.load(open(loud_p))}
    adj = {int(k): v for k, v in json.load(open(adj_p)).items()} if adj_p else {}
    top = max(loud.values())
    bars = song['bars']
    # 谱上力度: 从原来的旋律音力度反推每小节记号力度
    mark = {}
    for n in song['notes']:
        if n.get('m'): mark.setdefault(n['b'], n['v'])
    last = 62
    for b in bars:
        last = mark.get(b['n'], last); mark[b['n']] = b.setdefault('mark', last)   # 第一次运行时记下，之后重复运行不会叠加
    lv = {}
    for b in bars:
        rec = max(40, min(100, 95 + 2.2 * (loud.get(b['n'], top) - top)))
        k = (b['n'] - 1) % 4
        base = 0.5 * mark[b['n']] + 0.5 * rec + [0, 2, 4, 1][k] + adj.get(b['n'], 0)
        lv[b['n']] = round(max(35, min(105, base)))
        b['lv'] = lv[b['n']]
    bt = {b['n']: b for b in bars}
    notes = song['notes']
    # 句尾最后一个音
    phrase_last = {}
    for i, n in enumerate(notes):
        if (n['b'] % 4 == 0) and not n.get('g'): phrase_last[(n['b'], n['h'])] = i
    prev = {}
    lh_low = {}
    for n in notes:
        if n['h'] == 'L' and abs(n['t'] - bt[n['b']]['t']) < 0.02:
            lh_low[n['b']] = min(lh_low.get(n['b'], 999), n['p'])
    for i, n in enumerate(notes):
        b = bt[n['b']]; base = lv[n['b']]
        blen = (bars[bars.index(b) + 1]['t'] if b is not bars[-1] else song['duration']) - b['t']
        pos = (n['t'] - b['t']) / blen if blen > 0 else 0
        acc = 4 if pos < 0.02 else (2 if abs(pos - 0.5) < 0.02 else 0)
        if n['d'] >= blen / 2 - 0.01: acc += 3
        if n.get('m'): v = base + acc
        elif n['h'] == 'R': v = base - 16 + acc / 2
        elif abs(n['t'] - b['t']) < 0.02 and n['p'] == lh_low.get(n['b']): v = base - 12 + acc / 2
        else: v = base - 20 + acc / 2
        key = (n['h'], n['p'])
        if key in prev and abs(prev[key] - n['t']) < 0.6: v -= 3
        prev[key] = n['t']
        if phrase_last.get((n['b'], n['h'])) == i: v -= 6
        if n.get('g'): v = base - 20
        n['v'] = int(max(20, min(120, round(v))))
    song['dynamicsSource'] = '录音响度 + 谱上记号 + 乐句规则 (tools/dynamics.py)'
    json.dump(song, open(song_p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('小节目标力度:', ' '.join(f"{b['n']}:{b['lv']}" for b in bars))

if __name__ == '__main__':
    main(*sys.argv[1:4])
