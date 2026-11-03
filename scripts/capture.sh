#!/bin/bash
# 데모 시나리오를 헤드리스 크로미엄으로 렌더해 .evidence 에 캡처를 남긴다. 캡처가 비면 실패.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT=${PORT:-8765}
SHELL_BIN=$(ls -d ~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell 2>/dev/null | sort | tail -1)
[ -x "$SHELL_BIN" ] || { echo "chrome-headless-shell 없음"; exit 1; }
if ! curl -sf "http://localhost:$PORT/" >/dev/null; then
  PORT=$PORT node server/index.js >/dev/null 2>&1 & SRV=$!; trap 'kill $SRV' EXIT; sleep 1
fi
mkdir -p .evidence
OUT=".evidence/office-demo-$(date +%Y%m%d-%H%M%S).png"
"$SHELL_BIN" --headless --disable-gpu --use-angle=swiftshader --enable-unsafe-swiftshader --hide-scrollbars \
  --window-size=1440,900 --virtual-time-budget=9000 --screenshot="$OUT" "http://localhost:$PORT/?demo=1" 2>/dev/null
SIZE=$(stat -f%z "$OUT"); echo "captured $OUT ($SIZE bytes)"
[ "$SIZE" -gt 30000 ]
