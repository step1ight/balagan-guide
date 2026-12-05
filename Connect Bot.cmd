@echo off
cd /d "%~dp0"
if not exist "node_modules\@tgcloud\cli\package.json" (
  call npm.cmd ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 exit /b 1
)
call npm.cmd run login
if errorlevel 1 exit /b 1
call npm.cmd run deploy
if errorlevel 1 exit /b 1
echo.
echo Mini App setup finished. Keep the published HTTPS address for BotFather.
pause
