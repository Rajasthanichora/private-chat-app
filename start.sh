#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  echo "Installing local dependencies..."
  npm install --no-audit --no-fund
fi

echo "Starting Private Local Chat..."
(sleep 1 && (xdg-open "http://localhost:3000" 2>/dev/null || open "http://localhost:3000" 2>/dev/null || true)) &
node server.js
