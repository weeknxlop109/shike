@echo off
rem Shike launcher: same as powershell -NoProfile -ExecutionPolicy Bypass -File tools\serve.ps1
rem (ASCII only on purpose: cmd.exe reads this file in the ANSI code page)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
if errorlevel 1 pause
