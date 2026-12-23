@echo off
rem Builds Markdown Task on Windows and starts its installer. Needs Node.js 22+, Rust and the Visual Studio Build Tools (C++).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is missing: https://nodejs.org & pause & exit /b 1)
where cargo >nul 2>nul || (echo Rust is missing: https://rustup.rs & pause & exit /b 1)
call npm ci --no-audit --no-fund || (echo The dependencies could not be loaded. & pause & exit /b 1)
call npm test || (echo A test failed. & pause & exit /b 1)
call npm run build:raycast || (echo The Raycast extension could not be built. & pause & exit /b 1)
call npx tauri build --bundles nsis || (echo The app could not be built. & pause & exit /b 1)
for %%f in ("src-tauri\target\release\bundle\nsis\*-setup.exe") do start "" "%%f"
pause
