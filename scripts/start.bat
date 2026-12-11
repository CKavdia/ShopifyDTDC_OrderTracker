@echo off
:: Navigate to project root
cd /d "%~dp0.."

echo ============================================
echo   Urban Naari Order Tracker - Starting...
echo ============================================
echo.

:: Verify dependencies on every start (npm install is a fast no-op when in sync,
:: and self-heals when package.json gained new deps since the last run)
where npm >nul 2>nul
if %errorlevel% neq 0 (
    echo [INFO] Node.js/npm not found. Running setup first...
    echo.
    call "%~dp0setup.bat"
) else (
    echo [INFO] Syncing dependencies...
    call npm install --no-audit --no-fund
    if %errorlevel% neq 0 (
        echo [ERROR] npm install failed. Run setup.bat manually.
        pause
        exit /b 1
    )
)
if not exist "node_modules\pdf-lib\package.json" (
    echo [ERROR] Dependencies still missing. Run setup.bat first.
    pause
    exit /b 1
)

:: Check .env.local
if not exist ".env.local" (
    echo [ERROR] .env.local not found. Run setup.bat first.
    pause
    exit /b 1
)

echo [OK] All checks passed. Starting server...
echo.
echo Dashboard will open at http://localhost:3000
echo Press Ctrl+C to stop the server.
echo.

:: Open browser after short delay
start "" http://localhost:3000

:: Start the dev server
call npm run dev
