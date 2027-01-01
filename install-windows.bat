@echo off
rem Builds Markdown Task on this PC and starts its installer.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is missing. Get it from nodejs.org, then run this file again. & goto failed)
where cargo >nul 2>nul || (echo Rust is missing. Install it from rustup.rs, then run this file again. & goto failed)
call npm ci --no-audit --no-fund || goto failed
call npm test || goto failed
rem Raycast exists only on the Mac, but the app expects the folder.
if not exist dist\raycast mkdir dist\raycast
call npx tauri build --bundles nsis || goto failed
for %%f in (src-tauri\target\release\bundle\nsis\*.exe) do start "" "%%f"
echo Done. Follow the installer that has been opened.
pause
exit /b 0
:failed
echo Nothing was installed.
pause
exit /b 1
