#!/usr/bin/env bash
# Keeps the AI insight admin server up on OCI-1 (no sudo here, so cron instead of systemd — same as brain-watchdog).
# Binds to the Tailscale address only. Never 0.0.0.0.
set -euo pipefail
umask 077  # private data dir and logs: owner only
export PATH="$HOME/.npm-global/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export HOST="${ADMIN_HOST:-100.111.173.69}"
export PORT="${ADMIN_PORT:-8792}"
export AI_DATA_DIR="${AI_DATA_DIR:-$HOME/.local/share/cs-study/ai-insights}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$AI_DATA_DIR/logs"
if ss -ltn "sport = :$PORT" 2>/dev/null | grep -Fq "$HOST:$PORT"; then exit 0; fi
cd "$REPO"
nohup node server/admin.mjs >> "$AI_DATA_DIR/logs/admin.log" 2>&1 &
