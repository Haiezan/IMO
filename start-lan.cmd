@echo off
cd /d "%~dp0"
python lan.py
if errorlevel 1 pause
