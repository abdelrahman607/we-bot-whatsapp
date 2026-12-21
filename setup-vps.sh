#!/bin/bash
# WA Bot — VPS setup script (Ubuntu/Debian)
# Usage: bash setup-vps.sh
set -e

echo "=== WA Bot VPS Setup ==="

# 1. Install Docker if missing
if ! command -v docker >/dev/null 2>&1; then
    echo ">> Installing Docker..."
    curl -fsSL https://get.docker.com | sh
fi

# 2. Install git if missing
if ! command -v git >/dev/null 2>&1; then
    echo ">> Installing git..."
    apt-get update -y && apt-get install -y git
fi

# 3. Get the code
APP_DIR=/opt/wa-bot
mkdir -p "$APP_DIR"
cd "$APP_DIR"

if [ -d .git ]; then
    echo ">> Updating code..."
    git pull
else
    echo ">> Cloning repo..."
    git clone https://github.com/abdelrahman607/we-bot-whatsapp.git .
fi

# 4. Create .env (only once)
if [ ! -f .env ]; then
    echo ">> Configuration:"
    read -p "Domain (e.g. bot.example.com): " DOMAIN
    if [ -z "$DOMAIN" ]; then
        echo "ERROR: domain is required"; exit 1
    fi
    DASH_PASS=$(openssl rand -hex 8)
    API_KEY=$(openssl rand -hex 16)
    cat > .env <<EOF
PORT=3000
DOMAIN=$DOMAIN
DASHBOARD_PASSWORD=$DASH_PASS
API_KEY=$API_KEY
EOF
    echo ""
    echo "=============================================="
    echo " SAVED CREDENTIALS (also in $APP_DIR/.env):"
    echo " Dashboard password: $DASH_PASS"
    echo " API key:            $API_KEY"
    echo "=============================================="
else
    echo ">> .env already exists, keeping it"
fi

# 5. Build & run
echo ">> Building and starting containers (first build takes a few minutes)..."
docker compose up -d --build

echo ""
echo "=== Done! ==="
echo "Dashboard: https://$(grep '^DOMAIN=' .env | cut -d= -f2)"
echo "Check logs: cd $APP_DIR && docker compose logs -f"
