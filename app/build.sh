#!/bin/bash
# AgentOffice 앱 번들을 빌드한다. 인자 --run 이면 빌드 후 연다.
set -euo pipefail
cd "$(dirname "$0")"

swift build -c release

APP="build/Agent Office.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"

BIN_PATH=$(swift build -c release --show-bin-path)
cp "$BIN_PATH/AgentOffice" "$APP/Contents/MacOS/AgentOffice"
cp Info.plist "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"

codesign --force --deep -s - "$APP"

echo "built: $APP"

if [ "${1:-}" = "--run" ]; then
  open "$APP"
fi
