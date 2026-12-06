# Uniswap integration

Status: **pool, one swap through the v4 contracts and one swap through the Trading API executed on Ethereum Sepolia (test tokens).**

## Network

Ethereum Sepolia (11155111). The Trading API lists it as a supported testnet.

| Contract | Address |
|---|---|
| PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| PositionManager | `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4` |
| V4Quoter | `0x68aFa8b853cAa7a2D40B0F6AEE5C4DbC147C8244` |
| StateView | `0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c` |
| Universal Router (original) | `0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b` |
| Universal Router 2.1.2 | `0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |

Source: https://developers.uniswap.org/docs/protocols/v4/deployments

## Fork evidence

`packages/contracts/test/DXAUniswapFork.t.sol`

```
SEPOLIA_RPC_URL=<rpc> forge test --match-contract DXAUniswapFork -vv
```

Dec 3, 2026: 2 passed. It deploys DXA and a MOCK USDC (no value), creates a v4
pool (fee 0.30%, tick spacing 60) with 100,000 DXA / 10,000 MOCK USDC of
full-range liquidity at an arbitrary test price of 0.10, quotes with V4Quoter and
swaps through the Universal Router.

| | |
|---|---|
| In | 5,000 DXA |
| Quoted and received | 474.602106 MOCK USDC |
| Minimum accepted (1%) | 469.856084 MOCK USDC |
| Minimum above quote | reverts, balance unchanged |

The shortfall against 500 is the 0.30% fee plus price impact on a shallow pool.
These are fork results; the live Sepolia result is below and in TRANSACTIONS.md.

## Scripts for the live run

`packages/contracts/script/Sepolia.s.sol`, driven by `script/sepolia.sh`:

```
script/sepolia.sh deploy   # DXA + test stablecoin, v4 pool, full-range liquidity
script/sepolia.sh swap     # on-chain quote, then one swap with a 1% minimum
```

The test stablecoin (`TestUSD`, "tUSD") has no value, is owner-mintable and is not
USDC. The wallet is a throwaway Sepolia key in an ignored local file.

Dec 5 rehearsal on a local fork (chain id 31337, nothing public): the same scripts
deployed, opened the pool and swapped 5,000 DXA for 474.602106 tUSD (minimum
469.856084). One bug found there: the starting price overflowed when the
18-decimal token was token1 (`a1 << 192`); fixed with `Math.mulDiv`.

Live run on Sepolia, Dec 5: done. Pool created and one swap executed through the
Universal Router with a minimum-output guard: 5,000 DXA in, 474.602106 tUSD out,
equal to the V4Quoter quote. Addresses and transaction links are in
[TRANSACTIONS.md](TRANSACTIONS.md). Two earlier deployment attempts failed for
gas (also listed there).

## Open

- Trading API key (server side only). Not confirmed in the docs: whether the API
  routes a newly created testnet v4 pool. This must be tested early.
- The scripts use the original Universal Router; the API builds calldata for 2.1.2.
- Quote expiry, price-deviation limit, allowance minimization, duplicate-request
  guard and circuit breaker in the API.
- `FEEDBACK.md` is written once the API has actually been used.
- The official feedback form and prize requirements: not yet read.
