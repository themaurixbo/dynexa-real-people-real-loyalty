#!/usr/bin/env bash
# DXA -> tUSD on Ethereum Sepolia through the Uniswap Trading API: quote, Permit2
# signature, /swap, then broadcast. Sepolia test wallet only (../../.env.sepolia).
# Without BROADCAST=1 it stops after /swap and sends nothing.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
export PATH="$PATH:$HOME/.foundry/bin"
set -a; . "$ROOT/.env.sepolia"; set +a
KEY="$(grep '^UNISWAP_API_KEY=' "$ROOT/.env" | head -1 | cut -d= -f2-)"
[ -n "$KEY" ] || { echo "UNISWAP_API_KEY missing in .env"; exit 1; }
DEP="$ROOT/packages/contracts/deployments/sepolia.json"
DXA=$(python3 -c "import json;print(json.load(open('$DEP'))['dxa'])")
TUSD=$(python3 -c "import json;print(json.load(open('$DEP'))['testUsd'])")
AMOUNT="${AMOUNT:-5000000000000000000000}"
API=https://trade-api.gateway.uniswap.org/v1
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
call() { curl -sS -m 40 -X POST "$API/$1" -H "x-api-key: $KEY" -H 'content-type: application/json' -H 'accept: application/json' -d @"$2"; }

cat > "$W/q.json" <<JSON
{"type":"EXACT_INPUT","amount":"$AMOUNT","tokenInChainId":11155111,"tokenOutChainId":11155111,
 "tokenIn":"$DXA","tokenOut":"$TUSD","swapper":"$SEPOLIA_DEPLOYER_ADDRESS",
 "protocols":["V4"],"hooksOptions":"V4_NO_HOOKS","routingPreference":"BEST_PRICE","slippageTolerance":1}
JSON
call quote "$W/q.json" > "$W/quote.json"
python3 - "$W" <<'PY'
import json, sys
w = sys.argv[1]
q = json.load(open(f"{w}/quote.json"))
assert q["routing"] == "CLASSIC", q
print("quote out:", q["quote"]["output"]["amount"], "min:", q["quote"]["output"]["minimumAmount"], "impact %:", q["quote"]["priceImpact"])
p = q["permitData"]
json.dump(q["quote"], open(f"{w}/quoteobj.json", "w"))
if p is None:
    print("no permit needed (a valid Permit2 allowance already exists)")
    open(f"{w}/nopermit", "w").write("1")
else:
    types = dict(p["types"])
    types["EIP712Domain"] = [{"name":"name","type":"string"},{"name":"chainId","type":"uint256"},{"name":"verifyingContract","type":"address"}]
    json.dump({"types": types, "primaryType": "PermitSingle", "domain": p["domain"], "message": p["values"]}, open(f"{w}/typed.json", "w"))
    json.dump(p, open(f"{w}/permit.json", "w"))
PY
if [ -f "$W/nopermit" ]; then
  python3 -c "import json;json.dump({'quote': json.load(open('$W/quoteobj.json'))}, open('$W/swapreq.json','w'))"
else
  SIG=$(cast wallet sign --private-key "$SEPOLIA_DEPLOYER_PRIVATE_KEY" --data --from-file "$W/typed.json")
  python3 - "$W" "$SIG" <<'PY'
import json, sys
w, sig = sys.argv[1], sys.argv[2]
json.dump({"quote": json.load(open(f"{w}/quoteobj.json")), "signature": sig, "permitData": json.load(open(f"{w}/permit.json"))}, open(f"{w}/swapreq.json", "w"))
PY
fi
call swap "$W/swapreq.json" > "$W/swap.json"
TO=$(python3 -c "import json;s=json.load(open('$W/swap.json'));print(s['swap']['to'])")
DATA=$(python3 -c "import json;s=json.load(open('$W/swap.json'));d=s['swap']['data'];assert d and d!='0x';print(d)")
echo "swap built: to=$TO data bytes=$(( (${#DATA}-2)/2 ))"
[ "${BROADCAST:-0}" = 1 ] || { echo "dry run: nothing sent"; exit 0; }
B0=$(cast call "$TUSD" "balanceOf(address)(uint256)" "$SEPOLIA_DEPLOYER_ADDRESS" --rpc-url "$SEPOLIA_RPC_URL" | awk '{print $1}')
cast send "$TO" "$DATA" --private-key "$SEPOLIA_DEPLOYER_PRIVATE_KEY" --gas-limit 1000000 --rpc-url "$SEPOLIA_RPC_URL" --json > "$W/tx.json"
python3 -c "import json;t=json.load(open('$W/tx.json'));print('tx',t['transactionHash'],'status',t['status'],'gasUsed',int(t['gasUsed'],16) if isinstance(t['gasUsed'],str) else t['gasUsed'])"
B1=$(cast call "$TUSD" "balanceOf(address)(uint256)" "$SEPOLIA_DEPLOYER_ADDRESS" --rpc-url "$SEPOLIA_RPC_URL" | awk '{print $1}')
echo "tUSD before $B0 after $B1 received $((B1 - B0))"
