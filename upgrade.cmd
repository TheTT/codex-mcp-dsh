@echo off
node "%~dp0setup.mjs" upgrade
exit /b %errorlevel%
