@echo off
setlocal DisableDelayedExpansion
rem Use installed runtimes only. No setup or global configuration changes.
set "NODE_BIN=node.exe"
set "BUNDLED="
for /f "delims=" %%R in ('powershell.exe -NoProfile -NonInteractive -Command "(Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object -Property Version -Descending | Select-Object -First 1).InstallLocation"') do set "BUNDLED=%%R\dependencies"
where.exe node.exe >nul 2>nul
if errorlevel 1 if defined BUNDLED set "NODE_BIN=%BUNDLED%\node\bin\node.exe"
if /i "%~1"=="test" goto :python
if /i "%~1"=="solve" goto :python
if /i "%~1"=="evaluate" goto :evaluate
"%NODE_BIN%" "%~dp0cli.cjs" %*
exit /b %errorlevel%
:python
if not defined PM_PYTHON if defined VIRTUAL_ENV set "PM_PYTHON=%VIRTUAL_ENV%\Scripts\python.exe"
if not defined PM_PYTHON if defined BUNDLED set "PM_PYTHON=%BUNDLED%\python\python.exe"
if not defined PM_PYTHON set "PM_PYTHON=python.exe"
if /i "%~1"=="solve" goto :solve
if /i "%~2"=="--full" goto :full
"%NODE_BIN%" "%~dp0test-all.cjs"
exit /b %errorlevel%
:full
"%NODE_BIN%" "%~dp0test-all.cjs" --full
exit /b %errorlevel%
:solve
"%PM_PYTHON%" -B "%~dp0maintenance\solver.py"
exit /b %errorlevel%
:evaluate
set "PM_PYTHON="
"%NODE_BIN%" "%~dp0evaluate.cjs"
exit /b %errorlevel%
