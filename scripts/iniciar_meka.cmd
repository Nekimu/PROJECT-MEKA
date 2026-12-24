@echo off
rem Arranca MEKA Core y los canales (Telegram) en esta ventana. Ciérrala para apagar MEKA.
rem Doble clic, o desde una terminal: scripts\iniciar_meka.cmd   (añade "core" para solo el núcleo)
title MEKA Core
cd /d "%~dp0.."

if not exist "venv\Scripts\python.exe" (
  echo No encuentro el entorno virtual en venv\. Sigue el inicio rapido del README.
  pause
  exit /b 1
)

rem Ollama (el cerebro local): si no esta corriendo, se abre minimizado
tasklist /FI "IMAGENAME eq ollama.exe" 2>nul | find /I "ollama.exe" >nul
if errorlevel 1 (
  where ollama >nul 2>nul && start "Ollama" /min ollama serve
)

rem Token completo para la isla (app de Go): .env, o el generado en data\api_token. No se muestra.
if not defined MEKA_API_TOKEN (
  for /f "usebackq delims=" %%T in (`"venv\Scripts\python.exe" -m core.tokens 2^>nul`) do set "MEKA_API_TOKEN=%%T"
)

"venv\Scripts\python.exe" run.py %*
echo.
echo MEKA se ha detenido.
pause
