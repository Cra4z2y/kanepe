@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22 veya ustu gerekli: https://nodejs.org & pause & exit /b 1)
node server/index.js || pause
