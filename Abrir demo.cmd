@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js 22 ou superior. & pause & exit /b 1)
if not exist "node_modules\exceljs\package.json" (
  call npm ci
  if errorlevel 1 (echo Falha ao instalar dependencias. & pause & exit /b 1)
)
if not exist "dist\server\server\index.js" (
  call npm run build
  if errorlevel 1 (echo Falha ao compilar o projeto. & pause & exit /b 1)
)
if not exist "dist\web\index.html" (
  call npm run build
  if errorlevel 1 (echo Falha ao compilar a interface. & pause & exit /b 1)
)
if not defined PORT set PORT=8765
if not defined EVENT_HOST set EVENT_HOST=localhost
set SCHEME=http
if defined TLS_CERT set SCHEME=https
start "" "%SCHEME%://%EVENT_HOST%:%PORT%/"
node dist/server/server/index.js
pause
