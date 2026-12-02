#!/usr/bin/env bash
# Builds the self-contained Windows package: publish/MicroLIMS-Lite-win-x64.zip
# Usage: scripts/publish.sh [runtime]   (default win-x64; use linux-x64 to test on Linux)
set -euo pipefail
RID="${1:-win-x64}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/publish/MicroLIMS-Lite-$RID"

echo "==> Building web interface"
(cd "$ROOT/frontend" && npm ci --no-audit --no-fund && npm test && npm run build)

echo "==> Publishing server ($RID)"
rm -rf "$OUT"
dotnet publish "$ROOT/backend/MicroLimsLite.Api/MicroLimsLite.Api.csproj" -c Release -r "$RID" --self-contained true \
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -o "$OUT"

cp "$ROOT/packaging/"* "$OUT/"
if [[ "$RID" == win-* ]]; then rm -f "$OUT/start.sh"; else rm -f "$OUT/"*.bat; chmod +x "$OUT/start.sh"; fi

echo "==> Zipping"
(cd "$ROOT/publish" && rm -f "MicroLIMS-Lite-$RID.zip" && zip -qr "MicroLIMS-Lite-$RID.zip" "MicroLIMS-Lite-$RID")
echo "Done: $ROOT/publish/MicroLIMS-Lite-$RID.zip"
