"""生成 sw.js（离线缓存）。每次改了网页文件、推送前运行一次：python tools/make_sw.py
它会列出所有需要离线保存的文件，并按文件内容算一个版本号；版本号变了，平板下次打开时会自动更新缓存。"""
import hashlib, json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_DIRS = {'.git', 'tools', '.github'}
SKIP_FILES = {'sw.js', 'serve.py', '启动.bat', 'README.md', '使用说明.txt'}
files, h = [], hashlib.sha1()
for d, ds, fs in os.walk(ROOT):
    ds[:] = sorted(x for x in ds if x not in SKIP_DIRS)
    for f in sorted(fs):
        rel = os.path.relpath(os.path.join(d, f), ROOT).replace(os.sep, '/')
        if rel in SKIP_FILES or f.startswith('.'): continue
        files.append(rel)
        h.update(rel.encode()); h.update(open(os.path.join(d, f), 'rb').read())
ver = h.hexdigest()[:10]
tpl = open(os.path.join(ROOT, 'tools', 'sw_template.js'), encoding='utf-8').read()
out = tpl.replace('__VERSION__', ver).replace('__FILES__', json.dumps(['./'] + files, ensure_ascii=False, indent=1))
open(os.path.join(ROOT, 'sw.js'), 'w', encoding='utf-8').write(out)
print(f'sw.js: 版本 {ver}, {len(files)} 个文件')
