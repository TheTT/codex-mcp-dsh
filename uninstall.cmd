@echo off
node "%~dp0setup.mjs" uninstall
exit /b %errorlevel%
