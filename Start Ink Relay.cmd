@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 goto neednode
where npm.cmd >nul 2>&1
if errorlevel 1 goto neednode
node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=14)?0:1)"
if errorlevel 1 goto neednode
node -e "process.exit(process.cwd().includes('#')?1:0)"
if errorlevel 1 (
  echo The web build cannot run in a path containing #. Extract Ink Relay to a different folder.
  goto finisherror
)
if not exist node_modules\vite\package.json (
  echo [1/3] Installing dependencies from package-lock.json...
  call npm ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 goto failed
)
if not exist dist\index.html (
  echo [2/3] Building the local whiteboard...
  call npm run build
  if errorlevel 1 goto failed
)
if not exist bin\InkRelay.exe (
  echo [3/3] Compiling the Windows tray app...
  call scripts\build-tray.cmd
  if errorlevel 1 goto failed
)
if /i "%~1"=="--prepare" exit /b 0
start "" "%~dp0bin\InkRelay.exe"
exit /b 0
:neednode
echo Install Node.js 22.14+ with npm from https://nodejs.org/ and run this file again.
echo Node.js 24 is recommended.
goto finisherror
:failed
echo Ink Relay setup failed. See the error above and README.zh-CN.md.
:finisherror
if /i not "%~1"=="--prepare" pause
exit /b 1
