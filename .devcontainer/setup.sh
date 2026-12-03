#!/usr/bin/env bash
# One-time Codespaces setup: create local .env files (never committed)
# and install dependencies for the server and the client.
set -e
cd "$(dirname "$0")/.."

echo "Setting up HamroArena server..."
cd server
cp -n .env.example .env
sed -i 's/^SEED_ON_BOOT=.*/SEED_ON_BOOT=true/' .env
sed -i 's/^ALLOW_MOCK_PAYMENTS=.*/ALLOW_MOCK_PAYMENTS=true/' .env
npm install

echo "Setting up HamroArena client..."
cd ../client
cp -n .env.example .env
npm install

echo ""
echo "HamroArena is ready."
echo "Start it with: Terminal -> Run Task -> Start HamroArena"
echo "Then open the forwarded port 5173 link to use the site."
