@echo off
chcp 65001 >nul
cd /d "%~dp0"
where python >nul 2>nul && (python serve.py & goto :eof)
where py >nul 2>nul && (py serve.py & goto :eof)
echo 没有找到 Python，请先安装 Python（python.org），安装时勾选 Add to PATH。
pause
