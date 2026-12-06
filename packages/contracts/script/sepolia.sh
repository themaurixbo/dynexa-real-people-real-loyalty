#!/usr/bin/env bash
# Deploys DXA + a worthless test stablecoin, opens a Uniswap v4 pool and runs one
# guarded swap. Reads the test wallet from ../../.env.sepolia (never committed).
#   script/sepolia.sh deploy     step 1: contracts, pool, liquidity
#   script/sepolia.sh swap       step 2: quote, then swap with a 1% minimum
# RPC defaults to Sepolia; point RPC at a local fork to rehearse.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin"
set -a; . ../../.env.sepolia; set +a
RPC="${RPC:-$SEPOLIA_RPC_URL}"
QUOTER=0x68aFa8b853cAa7a2D40B0F6AEE5C4DbC147C8244
OUT="${OUT:-deployments/sepolia.json}"
mkdir -p "$(dirname "$OUT")"
CHAIN=$(cast chain-id --rpc-url "$RPC")

case "${1:-}" in
deploy)
  forge script script/Sepolia.s.sol:Deploy --rpc-url "$RPC" --broadcast --slow --gas-estimate-multiplier 800 -vv
  python3 - "$CHAIN" "$OUT" <<'PY'
import json, sys
chain, out = sys.argv[1], sys.argv[2]
tx = json.load(open(f"broadcast/Sepolia.s.sol/{chain}/run-latest.json"))["transactions"]
find = lambda n: next(t for t in tx if t.get("contractName") == n and t["transactionType"] == "CREATE")
json.dump({
  "chainId": int(chain),
  "dxa": find("DXAToken")["contractAddress"],
  "testUsd": find("TestUSD")["contractAddress"],
  "txs": [{"function": t.get("function") or t.get("contractName"), "hash": t["hash"]} for t in tx],
}, open(out, "w"), indent=2)
print(open(out).read())
PY
  ;;
swap)
  DXA_ADDRESS=$(python3 -c "import json;print(json.load(open('$OUT'))['dxa'])")
  TUSD_ADDRESS=$(python3 -c "import json;print(json.load(open('$OUT'))['testUsd'])")
  AMOUNT="${SWAP_DXA_WEI:-5000000000000000000000}"   # 5,000 DXA
  ZERO_FOR_ONE=$(python3 -c "print('true' if int('$DXA_ADDRESS',16) < int('$TUSD_ADDRESS',16) else 'false')")
  C0=$DXA_ADDRESS; C1=$TUSD_ADDRESS
  if [ "$ZERO_FOR_ONE" = false ]; then C0=$TUSD_ADDRESS; C1=$DXA_ADDRESS; fi
  QUOTE=$(cast call "$QUOTER" "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))(uint256,uint256)" \
    "(($C0,$C1,3000,60,0x0000000000000000000000000000000000000000),$ZERO_FOR_ONE,$AMOUNT,0x)" --rpc-url "$RPC" | head -1 | awk '{print $1}')
  MIN=$(python3 -c "print($QUOTE * 99 // 100)")
  echo "quoted $QUOTE  minimum $MIN (tUSD, 6 decimals)"
  export DXA_ADDRESS TUSD_ADDRESS SWAP_DXA_WEI=$AMOUNT SWAP_MIN_OUT=$MIN
  forge script script/Sepolia.s.sol:Swap --rpc-url "$RPC" --broadcast --slow --gas-estimate-multiplier 800 -vv
  python3 - "$CHAIN" "$OUT" "$QUOTE" "$MIN" "$AMOUNT" <<'PY'
import json, sys
chain, out, quote, mn, amt = sys.argv[1:]
d = json.load(open(out))
tx = json.load(open(f"broadcast/Sepolia.s.sol/{chain}/run-latest.json"))["transactions"]
d["swap"] = {"amountInDxaWei": amt, "quotedOutTusd": quote, "minimumOutTusd": mn,
             "txs": [{"function": t.get("function"), "hash": t["hash"]} for t in tx]}
json.dump(d, open(out, "w"), indent=2)
print(json.dumps(d["swap"], indent=2))
PY
  ;;
*) echo "usage: $0 deploy|swap"; exit 1;;
esac
