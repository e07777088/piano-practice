"""MusicXML -> 练习网页用的曲谱 JSON (只用 Python 标准库)
用法: python xml2json.py 输入.musicxml 输出.json [曲名]
约定: 声部名「右手」/「左手」/「顶行」(txt2xml.py 写的) -> h = R / L / M；
      没有这些名字时按顺序: 第 1 个声部(或第 1 行谱表) = 右手, 第 2 个 = 左手。
      M = 不练的顶行旋律，网页只自动弹、不判定。
力度: 按谱上的力度记号; 右手旋律音(和弦最高音 / 落在八分音符拍点上的单音) 用原力度, 右手其余音 -18, 左手 -24, 倚音 -20,
      顶行旋律用原力度（有顶行时右手全部按伴奏 -18）。
"""
import json, sys, xml.etree.ElementTree as ET

STEP = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
DYN = {'ppp': 30, 'pp': 40, 'p': 50, 'mp': 62, 'mf': 76, 'f': 90, 'ff': 102, 'fff': 112}

def midi_of(p):
    return 12 * (int(p.findtext('octave')) + 1) + STEP[p.findtext('step')] + int(float(p.findtext('alter') or 0))

def read_part(part, hand_of_staff):
    """返回 notes(拍位置, 以四分音符为单位), measures, tempos, dyns, keys"""
    div = 1; pos = 0.0; notes = []; measures = []; tempos = []; dyns = []; keys = []; ts = (6, 8)
    for m in part.findall('measure'):
        num = int(''.join(c for c in m.get('number') if c.isdigit()) or 0)
        start = pos; cur = pos; last_on = pos; mlen = 0.0
        for el in m:
            tag = el.tag
            if tag == 'attributes':
                div = int(el.findtext('divisions') or div)
                if el.find('key') is not None: keys.append((num, int(el.find('key').findtext('fifths'))))
                t = el.find('time')
                if t is not None: ts = (int(t.findtext('beats')), int(t.findtext('beat-type')))
            elif tag == 'direction':
                s = el.find('sound')
                if s is not None and s.get('tempo'): tempos.append((cur, float(s.get('tempo'))))
                d = el.find('direction-type/dynamics')
                if d is not None and len(d): dyns.append((cur, d[0].tag))
            elif tag == 'sound' and el.get('tempo'):
                tempos.append((cur, float(el.get('tempo'))))
            elif tag == 'backup':
                cur -= int(el.findtext('duration')) / div
            elif tag == 'forward':
                cur += int(el.findtext('duration')) / div
            elif tag == 'note':
                grace = el.find('grace') is not None
                dur = 0 if grace else int(el.findtext('duration') or 0) / div
                on = last_on if el.find('chord') is not None else cur
                if el.find('rest') is None and el.find('pitch') is not None:
                    staff = int(el.findtext('staff') or 1)
                    ties = {t.get('type') for t in el.findall('tie')}
                    notes.append(dict(on=on, dur=dur, p=midi_of(el.find('pitch')), hand=hand_of_staff(staff),
                                      bar=num, grace=grace, tie_start='start' in ties, tie_stop='stop' in ties))
                if el.find('chord') is None:
                    last_on = cur; cur += dur
            mlen = max(mlen, cur - start)
        full = ts[0] * 4 / ts[1]
        mlen = mlen if mlen > 0 else full
        measures.append(dict(n=num, beat=start, len=mlen, ts=list(ts)))
        pos = start + mlen
    return notes, measures, tempos, dyns, keys

def main(src, dst, title=None):
    root = ET.parse(src).getroot()
    parts = root.findall('part')
    title = title or root.findtext('work/work-title') or root.findtext('movement-title') or 'untitled'
    allnotes = []; measures = None; tempos = []; dyns = []; keys = []
    names = {sp.get('id'): (sp.findtext('part-name') or '').strip() for sp in root.findall('part-list/score-part')}
    BY_NAME = {'右手': 'R', '左手': 'L', '顶行': 'M'}
    if all(names.get(p.get('id')) in BY_NAME for p in parts):
        hands = [BY_NAME[names[p.get('id')]] for p in parts]
    else:
        hands = ['R', 'L'][:len(parts)]; parts = parts[:2]
    has_m = 'M' in hands
    order = sorted(range(len(parts)), key=lambda i: 'RLM'.index(hands[i]))   # 小节/拍号以右手为准
    for i in order:
        part = parts[i]
        if len(parts) == 1:
            hos = lambda s: 'R' if s == 1 else 'L'
        else:
            hos = (lambda h: (lambda s: h))(hands[i])
        n, ms, t, d, k = read_part(part, hos)
        allnotes += n; tempos += t; dyns += d; keys += k
        if measures is None: measures = ms
    tempos = sorted(set(tempos)) or [(0.0, 80.0)]
    if tempos[0][0] > 0: tempos.insert(0, (0.0, tempos[0][1]))
    dyns.sort(); keys = sorted(set(keys))

    def sec(beat):  # 四分音符拍位置 -> 秒 (原速)
        t = 0.0; prev_b, bpm = tempos[0]
        for b, q in tempos[1:]:
            if b >= beat: break
            t += (b - prev_b) * 60 / bpm; prev_b, bpm = b, q
        return t + (beat - prev_b) * 60 / bpm

    def dyn_at(beat):
        v = 62
        for b, d in dyns:
            if b <= beat + 1e-6: v = DYN.get(d, v)
        return v

    # 连音线合并
    allnotes.sort(key=lambda x: (x['on'], x['p']))
    merged = []; open_ = {}
    for n in allnotes:
        k = (n['hand'], n['p'])
        if n['tie_stop'] and k in open_:
            o = open_[k]; o['dur'] = n['on'] + n['dur'] - o['on']
            if not n['tie_start']: del open_[k]
            continue
        merged.append(n)
        if n['tie_start']: open_[k] = n

    # 力度 (旋律突出)
    groups = {}
    for n in merged:
        groups.setdefault((n['hand'], round(n['on'], 4)), []).append(n)
    out = []
    for n in merged:
        base = dyn_at(n['on'])
        if n['grace']:
            v = base - 20
        elif n['hand'] == 'M':
            v = base
        elif n['hand'] == 'R' and has_m:
            v = base - 18
        elif n['hand'] == 'R':
            g = [x for x in groups[(n['hand'], round(n['on'], 4))] if not x['grace']]
            top = max(x['p'] for x in g)
            on_eighth = abs(n['on'] * 2 - round(n['on'] * 2)) < 1e-6
            v = base if (n['p'] == top and (len(g) > 1 or on_eighth)) else base - 18
            n['melody'] = v == base
        else:
            v = base - 24
        t0 = sec(n['on'])
        if n['grace']:
            t0 -= 0.07; d = 0.065
        else:
            d = sec(n['on'] + n['dur']) - t0
        out.append(dict(t=round(t0, 4), d=round(d, 4), p=n['p'], h=n['hand'], v=max(20, v), b=n['bar'],
                        **({'g': 1} if n['grace'] else {}), **({'m': 1} if n.get('melody') else {})))
    out.sort(key=lambda x: (x['t'], x['p']))

    key_of = {}; f = 0
    kd = dict(keys)
    bars = []
    for m in measures:
        f = kd.get(m['n'], f)
        bars.append(dict(n=m['n'], t=round(sec(m['beat']), 4), beats=m['len'], ts=m['ts'], fifths=f))
    end = sec(measures[-1]['beat'] + measures[-1]['len'])
    song = dict(title=title, duration=round(end, 4), bars=bars,
                tempos=[dict(t=round(sec(b), 4), qpm=q) for b, q in tempos], notes=out)
    with open(dst, 'w', encoding='utf-8') as fp:
        json.dump(song, fp, ensure_ascii=False, separators=(',', ':'))
    ps = [n['p'] for n in out]
    print(f'{title}: {len(bars)} 小节, {len(out)} 个音, {end:.1f} 秒, 音域 {min(ps)}-{max(ps)}')

if __name__ == '__main__':
    main(*sys.argv[1:4])
