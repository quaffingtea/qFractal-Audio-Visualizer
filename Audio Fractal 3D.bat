@echo off
cd /d "%~dp0"
if exist "%~dp0ffmpeg.exe" set "FFMPEG=%~dp0ffmpeg.exe"
cargo run --release --offline -- --3d
if errorlevel 1 pause
