@echo off
node "%~dp0setup.mjs" install
exit /b %errorlevel%
