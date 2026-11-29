"""MusicXML -> 横向一长行的五线谱 SVG（给网页顶部的琴谱条用）
需要: pip install verovio
用法: python xml2svg.py 输入.musicxml songs/曲名.svg
"""
import re, sys, verovio

def main(src, dst):
    tk = verovio.toolkit()
    tk.setOptions({"breaks": "none", "adjustPageHeight": True, "scale": 40, "header": "none", "footer": "none",
                   "mnumInterval": 1, "pageMarginTop": 0, "pageMarginBottom": 0, "spacingStaff": 3, "spacingLinear": 0.4, "spacingNonLinear": 0.6,
                   "pageMarginLeft": 20, "pageMarginRight": 60, "svgViewBox": True})
    tk.loadFile(src)
    svg = tk.renderToSVG(1)
    svg = re.sub(r'<desc>.*?</desc>', '', svg, flags=re.S)
    with open(dst, 'w', encoding='utf-8') as f:
        f.write(svg)
    print(f'{dst}: {len(svg)//1024} KB, {len(re.findall(chr(99)+"lass=\"measure\"", svg))} 小节')

if __name__ == '__main__':
    main(*sys.argv[1:3])
