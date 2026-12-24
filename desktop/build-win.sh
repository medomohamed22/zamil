#!/usr/bin/env bash
# Build the Windows installer and ZIP (dist/). On Linux it needs wine (wine64 + wine32) and xvfb;
# a clean environment, because wine breaks on some variables.
set -euo pipefail
cd "$(dirname "$0")"
node --test test/*.test.js >/dev/null
if [[ "$(uname)" == Linux ]]; then
  env -i PATH="$PATH" HOME="$HOME" LANG=C.UTF-8 LC_ALL=C.UTF-8 HTTPS_PROXY="${HTTPS_PROXY:-}" SSL_CERT_FILE="${SSL_CERT_FILE:-}" NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-}" WINEDEBUG=-all WINEPREFIX="${WINEPREFIX:-/tmp/zamil-wine}" \
    xvfb-run -a npx electron-builder --win nsis zip --x64
else
  npx electron-builder --win nsis zip --x64
fi
