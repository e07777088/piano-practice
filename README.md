# 钢琴练习网页

音游式钢琴练习：下落音符 + 顶部五线谱条 + 琴键，支持小节循环、调速、分手、等待模式、节拍器。

- 在线版（平板用）：https://e07777088.github.io/piano-practice/
- 运行：Windows 双击 `启动.bat`（或 `python serve.py`），浏览器打开 http://localhost:8000
- 结构：`js/main.js` 只负责框架，功能在 `js/modules/` 的各个子系统里，详见 `使用说明.txt`
- 新曲子：`python tools/xml2json.py 曲子.musicxml songs/id.json "曲名"`，`python tools/xml2svg.py 曲子.musicxml songs/id.svg`，再在 `songs/index.json` 里加一行
