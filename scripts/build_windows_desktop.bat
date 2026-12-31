@echo off
setlocal
REM Build the four HEETLAK Windows desktop apps as standalone EXEs.
REM Run from the repository root on Windows 10/11 with Python 3.12 installed.
cd /d "%~dp0.."

python -m pip install --upgrade pip
python -m pip install -r requirements.txt

python -m unittest tests.test_desktop_core tests.test_desktop_services tests.test_desktop_printing
if errorlevel 1 exit /b 1

if not exist "dist\windows" mkdir "dist\windows"

for %%A in (supermarket restaurant pharmacy admin) do (
  python -m PyInstaller --noconfirm --clean --onefile --windowed ^
    --name HEETLAK-%%A-Desk ^
    --distpath "dist\windows" ^
    --workpath "build\pyinstaller\%%A" ^
    --specpath "build\pyinstaller\%%A" ^
    "apps\%%A\main.py"
  if errorlevel 1 exit /b 1
)

echo.
echo Built EXEs in dist\windows:
dir /b "dist\windows\*.exe"
echo.
echo Next: compile installer\HEETLAK-Desk-Suite.iss with Inno Setup 6 (ISCC.exe).
endlocal
