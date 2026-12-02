@echo off
title FinAIOS Launcher
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel% neq 0 (
  echo Python 3.11+ is required to run FinAIOS. Please install Python from https://www.python.org/downloads/
  pause
  exit /b 1
)
python launch.py
pause
