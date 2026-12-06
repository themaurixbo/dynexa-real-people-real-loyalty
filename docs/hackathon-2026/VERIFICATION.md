# Verification

Checked on Dec 6, 2026 by reading Ethereum Sepolia (chain 11155111) and the repository.
Nothing here is audited. Tokens are test tokens with no value.

## On-chain facts read back

| Item | Value |
|---|---|
| DXA token | `0x2Eb375527e9a4b7f503E7c28600f2E40A2E0FC50` · symbol DXA · 18 decimals · name on chain "Dynexas" · 5,969 bytes of code |
| DXA supply / cap | 105,000 DXA minted / 10,000,000 DXA cap |
| Test stablecoin | `0xD915E4de0cD4c2d1B29Cbd3fe015e60Ae2A2181c` · tUSD · 6 decimals · name "DYNEXA Test USD (no value)" |
| Pool id | `0xfa4fa4cb14bdbd590df6424fd3103ef36867866cdc7a24638586c5ad5805c349` |
| Pool key | currency0 DXA, currency1 tUSD, fee 3000, tick spacing 60, no hook |
| Pool id check | recomputed as keccak256(abi.encode(currency0, currency1, fee, tickSpacing, hooks)); equals the id the Trading API returned |
| Pool state now (StateView) | tick -300430, liquidity 31306548835666955, about 0.0898 tUSD per DXA |
| Swap by contract | [`0xfbcf54b9…b084a3`](https://sepolia.etherscan.io/tx/0xfbcf54b9cbd95f6444f5337b43ea5cfffd20f266f4eb2080fcd241cbd2b084a3) status 1, block 12279985, 5,000 DXA in, 474.602106 tUSD out |
| Swap by Trading API | [`0x1640536e…8001`](https://sepolia.etherscan.io/tx/0x1640536e846e1e94352aa2cd25e4059bb6ebbed196f8e4e5b0b25a22f8c68001) status 1, block 12283060, 500 DXA in, 44.969405 tUSD out |
| Reverted attempt | [`0x43186174…da56`](https://sepolia.etherscan.io/tx/0x431861740a1ba15d53d0d32a16a6549403591354db0525fcccf21ce3d25dda56) status 0, block 12283055, wallet held 1,000 DXA and asked for 5,000 |
| Test wallet now | 500 DXA and 619.571511 tUSD |

All hashes of the deployment steps are in [TRANSACTIONS.md](TRANSACTIONS.md).

## Where the code is

| What | File |
|---|---|
| DXA token | `packages/contracts/src/DXAToken.sol` (12 unit tests in `test/DXAToken.t.sol`) |
| Test stablecoin | `packages/contracts/src/TestUSD.sol` |
| Pool, liquidity and swap on Sepolia | `packages/contracts/script/Sepolia.s.sol`, run by `script/sepolia.sh` |
| Fork test of the same flow | `packages/contracts/test/DXAUniswapFork.t.sol` |
| Swap through the Trading API | `packages/contracts/script/trading-api-swap.sh`, quote only: `trading-api-quote.sh` |
| Payment policy | `apps/api/src/payments/policy.ts` |
| Company access control | `apps/api/src/lib/auth.ts`, `apps/api/src/routes/companies.ts` |

## What the app does and does not do with Uniswap and DXA

- Neither `apps/api` nor `apps/web` calls Uniswap or the Trading API. Both swaps were
  run from scripts with the test wallet.
- DXA appears in the app only as a currency choice on invoices and payment requests.
  Rewards in the loyalty flows are paid in USDC, GiftTokens or off-chain DYNEXA
  points, not in the DXA token.
- Payment requests stop at "approved". Nothing in the app moves DXA or USDC for them.

## Treasury agent

There is no treasury agent. The code has two agents from ETHOnline: the reward
agent (`apps/api/src/agent/reward-agent.ts`), which pays a reward after the
evidence check and the deterministic policy pass, and the evidence verifier
(`verifier.ts`). Neither quotes, plans or executes swaps. The word "treasury" in
the app refers to the per-campaign USDC contract on Arc.

## What changed during Agentic Markets

Baseline is commit `5501852` (the last ETHOnline commit). Since then: 17 commits,
78 files, 13,695 lines added and 538 removed, most of the volume being generated
migration snapshots. Itemised in [NEW_FEATURES.md](NEW_FEATURES.md). Test status on
Dec 5: 46 API tests pass. The Foundry suite was run on Dec 3-4 (31 tests then); it
was not re-run on Dec 6.
