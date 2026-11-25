#!/usr/bin/env bash
# Daily AI insight batch (docs/intent/ai-insights.md). cron runs this at 22:00 UTC = 07:00 KST (OCI-1 clock is UTC).
# Needs the user's Claude Code login (claude -p uses the subscription). Writes only to the private data dir.
set -euo pipefail
umask 077  # private data dir and logs: owner only
export PATH="$HOME/.npm-global/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export AI_DATA_DIR="${AI_DATA_DIR:-$HOME/.local/share/cs-study/ai-insights}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$AI_DATA_DIR/logs"
cd "$REPO"
exec node scripts/ai-batch.mjs >> "$AI_DATA_DIR/logs/cron.log" 2>&1
