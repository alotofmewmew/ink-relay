@echo off
setlocal
cd /d "%~dp0.."
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo Windows .NET Framework compiler unavailable. Use npm start for the browser version.
  exit /b 1
)
if not exist bin mkdir bin
"%CSC%" /nologo /target:winexe /codepage:65001 /out:bin\InkRelay.exe scripts\Tray.cs
exit /b %errorlevel%
