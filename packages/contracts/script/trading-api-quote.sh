#!/usr/bin/env bash
# Asks the Uniswap Trading API for a DXA -> tUSD quote on Ethereum Sepolia.
# Reads UNISWAP_API_KEY from the repo .env. Read-only: nothing is signed or sent.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
KEY="$(grep '^UNISWAP_API_KEY=' "$ROOT/.env" | head -1 | cut -d= -f2-)"
[ -n "$KEY" ] || { echo "UNISWAP_API_KEY missing in .env"; exit 1; }
DXA=$(python3 -c "import json;print(json.load(open('$ROOT/packages/contracts/deployments/sepolia.json'))['dxa'])")
TUSD=$(python3 -c "import json;print(json.load(open('$ROOT/packages/contracts/deployments/sepolia.json'))['testUsd'])")
SWAPPER="${SWAPPER:-0x7c3FafCB7Bd43817970718e8da3056D68481B9c4}"
AMOUNT="${AMOUNT:-5000000000000000000000}"
BODY=$(cat <<JSON
{"type":"EXACT_INPUT","amount":"$AMOUNT","tokenInChainId":11155111,"tokenOutChainId":11155111,
 "tokenIn":"$DXA","tokenOut":"$TUSD","swapper":"$SWAPPER",
 "protocols":["V4"],"hooksOptions":"V4_NO_HOOKS","routingPreference":"BEST_PRICE","slippageTolerance":1}
JSON
)
curl -sS -m 30 -w '\nHTTP %{http_code}\n' -X POST https://trade-api.gateway.uniswap.org/v1/quote \
  -H "x-api-key: $KEY" -H 'content-type: application/json' -H 'accept: application/json' -d "$BODY"
