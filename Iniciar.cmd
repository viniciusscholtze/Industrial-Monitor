@echo off
chcp 65001 >nul
cd /d "%~dp0"
"ferramentas\node\node.exe" scripts\gerenciar.js iniciar
pause
