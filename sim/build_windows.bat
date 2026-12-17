@echo off
REM Build the Tappy Heroes hub window simulator on Windows (MSVC + vcpkg SDL2).
REM Prerequisites: cmake, a C++17 toolchain, and SDL2 (e.g. vcpkg install sdl2:x64-windows)

setlocal
cd /d "%~dp0\.."

if "%VCPKG_ROOT%"=="" (
  echo Set VCPKG_ROOT to your vcpkg install, or pass -DCMAKE_PREFIX_PATH to cmake.
)

cmake -S sim -B sim\build -DCMAKE_BUILD_TYPE=Release %*
if errorlevel 1 exit /b 1
cmake --build sim\build --config Release -j
if errorlevel 1 exit /b 1

echo.
echo Run: sim\build\Release\tappyheroes_hub_sim.exe
echo      or: sim\build\tappyheroes_hub_sim.exe
endlocal
