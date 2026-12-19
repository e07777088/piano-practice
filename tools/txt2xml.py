"""手抄谱文本 -> MusicXML（给 xml2json.py / xml2svg.py 用）
用法: python txt2xml.py 曲谱.txt 输出.musicxml

文本格式（照着谱面抄，所见即所写）:
  # 注释（行首，或前后带空格）
  @title 天空之城
  @key 0            调号（升号为正、降号为负）；@key 小节 数  在某小节换调
  @time 4/4         拍号；@time 小节 3/4
  @tempo 72         速度（四分音符）；@tempo 小节 速度
  @dyn 小节 mf      力度记号（写在右手）
  @clef 小节 L G    谱号照纸谱换：L/R/T = 左手/右手/顶行，G = 高音谱号，F = 低音谱号（默认右手 G、左手 F、顶行 G）
                    小节中间换谱号：在那只手的音符之间写 clef:F 或 clef:G
  小节号 | 右手 | 左手
  小节号 | 右手 | 左手 | 顶行   三行谱时，最上面那行（不练、网页自动弹的旋律）写在第 4 列
每只手是空格分开的音符，一只手里有两个声部时用 || 隔开（每个声部都要填满一小节）。
音符: 音名[升降]八度:时值   时值以四分音符为 1，可写分数（三连音八分 = 1/3）
  E5:1  C5+E5:1.5  r:2   F#4:0.5   Bn4:1   Cx5:0.25（x = 重升）
  升降号只在谱面上写了的时候才写；调号和本小节前面出现过的临时记号会自动套用（和读谱规则一样）
  ~ 结尾  = 和下一个音连线（两边都有的音会连起来）
  g:A5 或 g:A5+C6 = 倚音（不占时值，写在主音前面）
  R      = 整小节休止
  8va[ ... ]  = 中间的音实际高八度（照谱面写的音名）
"""
import re, sys
from fractions import Fraction
from music21 import stream, note, chord, meter, key, tempo, dynamics, clef, metadata, pitch, tie, duration

STEP = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
SHARPS = 'FCGDAEB'
ACC = {'#': 1, 'b': -1, 'n': 0, 'x': 2, 'bb': -2}
TOK = re.compile(r'^([A-G])(bb|#|b|n|x)?(-?\d)$')


def key_alter(fifths, step):
    if fifths > 0: return 1 if step in SHARPS[:fifths] else 0
    if fifths < 0: return -1 if step in SHARPS[::-1][:-fifths] else 0
    return 0


PART_NAMES = ['右手', '左手', '顶行']   # xml2json.py 按这个名字认声部


class Bar:
    def __init__(self, n): self.n, self.hands = n, []


def parse(path):
    meta = dict(title='untitled', keys={1: 0}, times={1: (4, 4)}, tempos={1: 80.0}, dyns={}, clefs={})
    bars = []
    for ln, raw in enumerate(open(path, encoding='utf-8'), 1):
        # 注释: 行首的 # 或前后都有空格的 #（升号 F#4 不受影响）
        line = raw.strip() if raw.lstrip().startswith('@title') else re.sub(r'(^|\s)#(\s.*)?$', '', raw.rstrip('\n')).strip()
        if not line: continue
        if line.startswith('@'):
            f = line.split()
            cmd, args = f[0], f[1:]
            if cmd == '@title': meta['title'] = line.split(None, 1)[1]
            elif cmd == '@key': meta['keys'][int(args[0]) if len(args) > 1 else 1] = int(args[-1])
            elif cmd == '@time':
                a, b = args[-1].split('/'); meta['times'][int(args[0]) if len(args) > 1 else 1] = (int(a), int(b))
            elif cmd == '@tempo': meta['tempos'][int(args[0]) if len(args) > 1 else 1] = float(args[-1])
            elif cmd == '@dyn': meta['dyns'][int(args[0])] = args[1]
            elif cmd == '@clef':
                if len(args) != 3 or args[1] not in ('R', 'L', 'T') or args[2] not in ('G', 'F'): raise SystemExit(f'{path}:{ln}: 写成 @clef 小节 L|R|T G|F')
                meta['clefs'][(int(args[0]), 'RLT'.index(args[1]))] = args[2]
            else: raise SystemExit(f'{path}:{ln}: 不认识的指令 {cmd}')
            continue
        cols = [c.strip() for c in re.split(r'(?<!\|)\|(?!\|)', line)]   # 单个 | 分列，|| 是声部分隔
        if len(cols) not in (3, 4): raise SystemExit(f'{path}:{ln}: 要写成 小节号 | 右手 | 左手 [| 顶行]')
        b = Bar(int(cols[0]))
        if bars and b.n != bars[-1].n + 1: raise SystemExit(f'{path}:{ln}: 小节号不连续 ({bars[-1].n} -> {b.n})')
        b.hands = [[v.split() for v in h.split('||')] for h in cols[1:]]
        b.ln = ln
        bars.append(b)
    return meta, bars


def at(d, n):
    v = None
    for k in sorted(d):
        if k <= n: v = d[k]
    return v


def events(tokens, fifths, accs, where, shift0=0):
    """token 列表 -> [(kind, [(midi, step, alter, octave)], ql, tie)]；accs = 本小节本声部已有的临时记号"""
    out = []; shift = shift0
    for t in tokens:
        if t == '8va[': shift = 12; continue
        if t == ']': shift = 0; continue
        if t == 'R': out.append(('R', [], None, False)); continue
        if t in ('clef:F', 'clef:G'): out.append(('c', t[-1], None, False)); continue
        grace = t.startswith('g:')
        if grace: t = t[2:]
        tied = t.endswith('~')
        if tied: t = t[:-1]
        if grace: ps, ql = t, Fraction(0)
        else:
            if ':' not in t: raise SystemExit(f'{where}: 缺少时值: {t}')
            ps, d = t.rsplit(':', 1)
            ql = Fraction(d) if '/' in d else Fraction(d).limit_denominator(64)
        if ps == 'r': out.append(('r', [], ql, False)); continue
        notes_ = []
        for p in ps.split('+'):
            m = TOK.match(p)
            if not m: raise SystemExit(f'{where}: 音名写错了: {p}')
            step, acc, octv = m.group(1), m.group(2), int(m.group(3))
            if acc is not None: accs[(step, octv)] = ACC[acc]
            alter = accs.get((step, octv), key_alter(fifths, step))
            midi = 12 * (octv + 1) + STEP[step] + alter + shift
            notes_.append((midi, step, alter, octv + shift // 12))
        out.append(('g' if grace else 'n', notes_, ql, tied))
    return out


def build(meta, bars):
    sc = stream.Score()
    sc.metadata = metadata.Metadata(title=meta['title'])
    sc.metadata.movementName = meta['title']
    nh = max(len(b.hands) for b in bars)          # 2 = 钢琴两行；3 = 另有顶行
    for b in bars:
        while len(b.hands) < nh: b.hands.append([['R']])
    parts = [stream.Part() for _ in range(nh)]
    for p_, name in zip(parts, PART_NAMES): p_.partName = name
    errors = []
    pending_tie = {}   # (hand, voice) -> set(midi) 上一个事件要连过来的音
    carry_acc = {}     # (hand, voice) -> {(step,oct): alter} 连线跨小节时保持临时记号
    for b in bars:
        fifths = at(meta['keys'], b.n); ts = at(meta['times'], b.n)
        full = Fraction(4 * ts[0], ts[1])
        for hi in range(nh):
            m = stream.Measure(number=b.n)
            cf = meta['clefs'].get((b.n, hi)) or ('GFG'[hi] if b is bars[0] else None)
            if cf: m.append(clef.TrebleClef() if cf == 'G' else clef.BassClef())
            if b.n in meta['keys']: m.append(key.KeySignature(meta['keys'][b.n]))
            if b.n in meta['times']: m.append(meter.TimeSignature(f'{ts[0]}/{ts[1]}'))
            if hi == 0 and b.n in meta['tempos']:
                m.insert(0, tempo.MetronomeMark(number=meta['tempos'][b.n], referent=duration.Duration(1.0)))
            if hi == 0 and b.n in meta['dyns']: m.insert(0, dynamics.Dynamic(meta['dyns'][b.n]))
            voices = b.hands[hi]
            evs_all = []
            for vi, toks in enumerate(voices):
                where = f'第 {b.n} 小节 {PART_NAMES[hi]} 声部{vi + 1}（第 {b.ln} 行）'
                accs = dict(carry_acc.pop((hi, vi), {}))
                evs = events(toks, fifths, accs, where)
                tot = sum((e[2] for e in evs if e[0] in 'nr'), Fraction(0))
                if any(e[0] == 'R' for e in evs): tot = full
                if tot != full and not (b.n == bars[0].n and tot < full):
                    errors.append(f'{where}: 时值合计 {float(tot):g}，应为 {float(full):g}')
                evs_all.append((vi, evs))
            containers = []
            for vi, evs in evs_all:
                cont = m if len(evs_all) == 1 else stream.Voice(id=str(vi + 1))
                off = Fraction(0)
                graces = []
                prev_obj = None
                for k, (kind, ns, ql, tied) in enumerate(evs):
                    if kind == 'R':
                        r = note.Rest(quarterLength=float(full)); r.fullMeasure = True; cont.insert(0, r); off = full; continue
                    if kind == 'r':
                        cont.insert(float(off), note.Rest(quarterLength=ql)); off += ql; continue
                    if kind == 'c':
                        cont.insert(float(off), clef.TrebleClef() if ns == 'G' else clef.BassClef()); continue
                    ps = [pitch.Pitch(step=s, octave=o, accidental=a if a else None) for (_, s, a, o) in ns]
                    for p_, (mid, *_r) in zip(ps, ns):
                        if p_.midi != mid: p_.midi = mid
                    if kind == 'g':
                        obj = (chord.Chord(ps) if len(ps) > 1 else note.Note(ps[0])).getGrace()
                        obj.duration.type = 'eighth'; obj.duration.slash = True
                        graces.append(obj); continue
                    obj = chord.Chord(ps, quarterLength=ql) if len(ps) > 1 else note.Note(ps[0], quarterLength=ql)
                    nlist = obj.notes if isinstance(obj, chord.Chord) else [obj]
                    stop = pending_tie.get((hi, vi), set())
                    for nn in nlist:
                        if nn.pitch.midi in stop: nn.tie = tie.Tie('stop')
                    pending_tie[(hi, vi)] = set()
                    if tied:
                        nxt = next((e for e in evs[k + 1:] if e[0] == 'n'), None)
                        if nxt is None:      # 连到下一小节同一声部的第一个音
                            nb = bars[bars.index(b) + 1] if b is not bars[-1] else None
                            nxt_mid = set()
                            if nb and vi < len(nb.hands[hi]):
                                nt = nb.hands[hi][vi]
                                k1 = next((j for j, t in enumerate(nt) if t not in ('8va[', ']') and not t.startswith(('g:', 'clef:'))), 0)
                                ne = events([t for t in nt[:k1 + 1] if not t.startswith(('g:', 'clef:'))],
                                            at(meta['keys'], nb.n), {}, 'tie')
                                nxt_mid = {p[0] for p in ne[0][1]} if ne else set()
                            # 临时记号跨小节保持
                            carry_acc[(hi, vi)] = {(s, o): a for (_, s, a, o) in ns}
                        else:
                            nxt_mid = {p[0] for p in nxt[1]}
                        both = {p[0] for p in ns} & nxt_mid
                        if not both: errors.append(f'第 {b.n} 小节 {PART_NAMES[hi]}: 连线后面没有同样的音')
                        for nn in nlist:
                            if nn.pitch.midi in both:
                                nn.tie = tie.Tie('continue' if nn.tie else 'start')
                        pending_tie[(hi, vi)] = both
                    for g in graces: cont.insert(float(off), g)
                    graces = []
                    cont.insert(float(off), obj); off += ql
                if cont is not m: containers.append(cont)
            for c in containers: m.insert(0, c)
            parts[hi].append(m)
    for p in parts[2:] + parts[:2]: sc.insert(0, p)   # 顶行排在最上面
    return sc, errors


def main(src, dst):
    meta, bars = parse(src)
    sc, errors = build(meta, bars)
    if errors:
        print('\n'.join(errors)); raise SystemExit(f'{len(errors)} 处错误')
    sc.write('musicxml', fp=dst)
    print(f'{dst}: {len(bars)} 小节')


if __name__ == '__main__':
    main(*sys.argv[1:3])
