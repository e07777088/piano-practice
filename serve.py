"""本地小服务器（只用 Python 自带库）。双击 启动.bat 即可，不需要另外安装任何东西。
电脑上用 http://localhost:8000 打开（localhost 算“安全来源”，以后麦克风/MIDI 也能用）。
同一 Wi-Fi 下的平板可以用终端里显示的 http://192.168.x.x:8000 看画面（这种地址不能用麦克风）。"""
import functools, http.server, mimetypes, os, socket, sys, webbrowser, threading

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
BASE = os.path.dirname(os.path.abspath(__file__))
# Windows 注册表有时把 .js 认成 text/plain，浏览器就拒绝加载模块，这里强制改正
for ext, t in {'.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
               '.css': 'text/css', '.mp3': 'audio/mpeg', '.html': 'text/html'}.items():
    mimetypes.add_type(t, ext)

class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.json': 'application/json', '.mp3': 'audio/mpeg'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *a): pass

def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(('10.255.255.255', 1)); ip = s.getsockname()[0]; s.close(); return ip
    except Exception:
        return None

srv = http.server.ThreadingHTTPServer(('0.0.0.0', PORT), functools.partial(H, directory=BASE))
print(f'钢琴练习网页已启动\n  电脑:  http://localhost:{PORT}')
ip = lan_ip()
if ip: print(f'  平板(同一 Wi-Fi, 只能看画面/听示范): http://{ip}:{PORT}')
print('关闭这个窗口即停止。')
threading.Timer(0.8, lambda: webbrowser.open(f'http://localhost:{PORT}/')).start()
try: srv.serve_forever()
except KeyboardInterrupt: pass
