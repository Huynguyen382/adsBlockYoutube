#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
WEB_EXT_DIR="${ROOT_DIR}/release/safari/web-extension"
OUT_DIR="${ROOT_DIR}/release/safari/xcode-project"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "[ERROR] Apple Xcode (xcrun safari-web-extension-converter) chi chay tren macOS."
  echo "Neu ban dung Windows, hay cai qua app Userscripts tren App Store theo huong dan trong safari/INSTALL-IPHONE.md."
  exit 1
fi

if [[ ! -d "${WEB_EXT_DIR}" ]]; then
  echo "[INFO] Dang tao thu muc release/safari/web-extension..."
  node "${ROOT_DIR}/scripts/build-safari.js"
fi

rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

xcrun safari-web-extension-converter "${WEB_EXT_DIR}" \
  --project-location "${OUT_DIR}" \
  --app-name "YouTube Premium Shield" \
  --bundle-identifier "com.ytpremium.shield.safari" \
  --ios-only \
  --swift \
  --no-open \
  --force

echo "[OK] Da tao Xcode project tai: ${OUT_DIR}/YouTube Premium Shield"
echo "Mo file .xcodeproj trong Xcode, chon Apple ID o muc Signing & Capabilities, cam iPhone va bam Run."
