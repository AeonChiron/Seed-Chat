@echo off
rem Starts Seed Chat on this PC only. Close the window that opens to stop it.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
