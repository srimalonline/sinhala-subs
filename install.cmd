@echo off
rem Installs Sinhala Subs into Premiere Pro for this Windows user (no admin rights).
rem Copies the panel to AppData\Roaming\Adobe\CEP\extensions and turns on PlayerDebugMode,
rem which Premiere needs to load an unsigned panel.
setlocal
set "HERE=%~dp0"
set "DEST=%APPDATA%\Adobe\CEP\extensions\lk.srimal.sinhalasubs"
for %%v in (9 10 11 12 13) do reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
if exist "%DEST%" rmdir /s /q "%DEST%"
mkdir "%DEST%"
robocopy "%HERE%." "%DEST%" /E /NFL /NDL /NJH /NJS /NP /XD .git docs test tools vendor /XF .debug install.sh install.cmd >nul
if %ERRORLEVEL% GEQ 8 (echo Copy failed. & pause & exit /b 1)
echo Installed at %DEST%
echo Restart Premiere Pro, then Window ^> Extensions ^> Sinhala Subs.
echo For the styled render and the fast preview, install ffmpeg:  winget install ffmpeg
pause
