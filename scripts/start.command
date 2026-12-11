#!/bin/bash
# Navigate to project root
cd "$(dirname "$0")/.."

# --- Load nvm if installed (needed for .command files which skip shell profile) ---
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

# --- Also check Homebrew paths ---
if [ -f "/opt/homebrew/bin/brew" ]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
elif [ -f "/usr/local/bin/brew" ]; then
    eval "$(/usr/local/bin/brew shellenv)"
fi

echo "============================================"
echo "  Urban Naari Order Tracker - Starting..."
echo "============================================"
echo

# Verify dependencies on every start (npm install is a fast no-op when in sync,
# and self-heals when package.json gained new deps since the last run)
if ! command -v npm &> /dev/null; then
    echo "[INFO] Node.js/npm not found. Running setup first..."
    echo
    bash "$(dirname "$0")/setup.command"
else
    echo "[INFO] Syncing dependencies..."
    npm install --no-audit --no-fund
    if [ $? -ne 0 ]; then
        echo "[ERROR] npm install failed. Run setup.command manually."
        echo
        read -p "Press Enter to exit..."
        exit 1
    fi
fi
if [ ! -f "node_modules/pdf-lib/package.json" ]; then
    echo "[ERROR] Dependencies still missing. Run setup.command first."
    echo
    read -p "Press Enter to exit..."
    exit 1
fi

# Check .env.local
if [ ! -f ".env.local" ]; then
    echo "[ERROR] .env.local not found. Run setup.command first."
    echo
    read -p "Press Enter to exit..."
    exit 1
fi

echo "[OK] All checks passed. Starting server..."
echo
echo "Dashboard will open at http://localhost:3000"
echo "Press Ctrl+C to stop the server."
echo

# Open browser (works on Mac and Linux)
if command -v open &> /dev/null; then
    (sleep 3 && open http://localhost:3000) &
elif command -v xdg-open &> /dev/null; then
    (sleep 3 && xdg-open http://localhost:3000) &
fi

# Start the dev server
npm run dev
