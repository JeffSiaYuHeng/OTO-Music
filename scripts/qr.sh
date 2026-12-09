#!/usr/bin/env bash
# Print a scannable QR code and the access URLs for OTO Music.
#
# Usage:  ./scripts/qr.sh            # auto-detect Tailscale + LAN addresses
#         ./scripts/qr.sh --no-token  # print URLs without the access token
#
# The token is read from .settings.json, which is never committed.
set -euo pipefail

cd "$(dirname "$0")/.." || exit 1

PORT="${PORT:-3400}"
WITH_TOKEN=1
[[ "${1:-}" == "--no-token" ]] && WITH_TOKEN=0

if [[ ! -f .settings.json ]]; then
  echo "No .settings.json yet — start the server once so it can generate a token." >&2
  exit 1
fi

TOKEN=$(python3 -c 'import json;print(json.load(open(".settings.json")).get("accessToken",""))')
if [[ -z "$TOKEN" ]]; then
  echo "No access token in .settings.json." >&2
  exit 1
fi

url_for() {
  local host="$1"
  if [[ "$WITH_TOKEN" == "1" ]]; then
    printf 'http://%s:%s/?key=%s' "$host" "$PORT" "$TOKEN"
  else
    printf 'http://%s:%s/' "$host" "$PORT"
  fi
}

# Collect candidate addresses. Tailscale first: it is the one that works from
# anywhere, whereas the LAN address only works on the same network.
HOSTS=()
if command -v tailscale >/dev/null 2>&1; then
  TS=$(tailscale ip -4 2>/dev/null | head -1) || true
  [[ -n "${TS:-}" ]] && HOSTS+=("$TS")
fi
if command -v ip >/dev/null 2>&1; then
  LAN=$(ip -4 route get 1.1.1.1 2>/dev/null | grep -oP 'src \K[\d.]+' | head -1) || true
  [[ -n "${LAN:-}" ]] && HOSTS+=("$LAN")
fi
HOSTS+=("127.0.0.1")

echo
for host in "${HOSTS[@]}"; do
  url=$(url_for "$host")
  label="local"
  [[ "$host" != "127.0.0.1" ]] && label="network"

  echo "  $label: $url"
  if command -v qrencode >/dev/null 2>&1 && [[ "$host" != "127.0.0.1" ]]; then
    qrencode -t ANSIUTF8 -m 1 "$url" | sed 's/^/    /'
  fi
  echo
done

echo "  Scan the code, or open the URL once — the token is stored in the browser"
echo "  session and stripped from the address bar afterwards."
