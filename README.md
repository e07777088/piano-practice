# 钢琴练习网页

音游式钢琴练习：下落音符 + 顶部五线谱条 + 琴键，支持小节循环、调速、分手、等待模式、节拍器。

- 在线版（平板用）：https://e07777088.github.io/piano-practice/
- 运行：Windows 双击 `启动.bat`（或 `python serve.py`），浏览器打开 http://localhost:8000
- 结构：`js/main.js` 只负责框架，功能在 `js/modules/` 的各个子系统里，详见 `使用说明.txt`
- 新曲子：见下面「加新曲子」

## 怎么更新网站

网站由 GitHub Pages 直接从 `main` 分支发布：`main` 上有新提交，1～2 分钟后 https://e07777088.github.io/piano-practice/ 就是新版。
平板上联网打开一次会在后台更新，再打开（或刷新）一次就是新版。

**每次改了网页里的任何文件，推送前都要运行一次 `python tools/make_sw.py`**（重新生成 `sw.js` 离线缓存清单）。
忘了这一步，平板可能一直用旧缓存，看不到新曲子。

推送方式三选一：
- 不装任何东西：在 GitHub 网页上打开仓库 → Add file → Upload files，把改过的文件拖进对应文件夹，Commit。
- GitHub Desktop（图形界面）：克隆仓库，改文件，Commit to main，Push。
- 命令行：`git add -A`，`git commit -m "说明"`，`git push`。

## 加新曲子

一首曲子 = `songs/` 里两个文件 + 曲目列表里一行：

| 文件 | 作用 |
|---|---|
| `songs/<id>.json` | 下落音符、声音、小节、速度（网页练习用的数据） |
| `songs/<id>.svg` | 顶部五线谱条 |
| `songs/index.json` | 曲目列表，加一行 `{"id": "<id>", "title": "曲名"}` |

`<id>` 用英文小写，例如 `staygold`。

### 第 1 步：拿到 MusicXML（最费事的一步）

- 网上能找到 MusicXML 或 `.mscz`（MuseScore 文件）最好：用免费的 MuseScore 打开，导出 → MusicXML。
- 只有 MIDI：MuseScore 能导入 MIDI 再导出 MusicXML，但左右手分谱、节奏要自己对一遍。
- 只有 PDF 图片谱（比如虫虫钢琴）：目前没有靠得住的自动识谱，只能人工抄。
  可以在 MuseScore 里照着输入，或者照 `tools/scores/*.txt` 的文本格式抄（格式说明在 `tools/txt2xml.py` 开头），
  再运行 `python tools/txt2xml.py tools/scores/<id>.txt <id>.musicxml`。

钢琴谱要求：一个声部两行谱（上行右手、下行左手），或者两个声部。
三行谱（上面还有一行旋律）用文本格式的第 4 列，那一行网页自动弹、不练。

### 第 2 步：转换

```
pip install verovio music21        # 只需装一次（music21 只有文本格式才用）
python tools/xml2json.py <id>.musicxml songs/<id>.json "曲名"
python tools/xml2svg.py  <id>.musicxml songs/<id>.svg
```

`xml2json.py` 最后会打印小节数、音符数、时长、音域，先看一眼对不对。
谱上没写速度时默认 ♩=80，要改就在 MuseScore 里加速度记号，或在文本格式里写 `@tempo`。

### 第 3 步：加到列表、试一下、发布

1. `songs/index.json` 里加一行。
2. 本机试：双击 `启动.bat`，选新曲子，听一遍示范、对着谱看几个小节。
3. `python tools/make_sw.py`
4. 推送到 `main`（见上面「怎么更新网站」）。

