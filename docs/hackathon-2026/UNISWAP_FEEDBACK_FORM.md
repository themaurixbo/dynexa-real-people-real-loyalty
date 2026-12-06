# Answers for the official Uniswap builder feedback form

Prepared for manual submission. The form's exact questions were not visible, so
these are grouped by topic; paste each under the closest question. Ratings or
scores, if the form asks for them, are yours to give. Source of truth: `FEEDBACK.md`.

**What did you build?**
DYNEXA REAL ECONOMY: a loyalty and business-payments app. We deployed DXA (a
capped ERC-20) and a worthless test stablecoin on Ethereum Sepolia, opened a v4
pool (fee 0.30%, tick spacing 60, no hook) and swapped through the v4 contracts and
through the Trading API. Pool id `0xfa4fa4cb14bdbd590df6424fd3103ef36867866cdc7a24638586c5ad5805c349`.

**Which Uniswap products did you use?**
v4 PoolManager, PositionManager, V4Quoter, StateView, Universal Router (original and 2.1.2), Permit2, and the Trading API (`/quote`, `/swap`). Not used: UniswapX, hooks, the v3/v2 protocols.

**What worked well?**
- The Trading API found a custom v4 pool created minutes earlier (`protocols: ["V4"]`, `hooksOptions: "V4_NO_HOOKS"`) with no registration step.
- A 500 DXA swap quoted 44.969405 tUSD and delivered exactly that.
- The supported-chains page lists Ethereum Sepolia and the router for it.

**What was hard or unclear?**
1. `initializePool` returns `type(int24).max` instead of reverting when the pool already exists.
2. `sqrtPriceX96 = sqrt((amount1 << 192) / amount0)` overflows when token1 has 18 decimals and token0 has 6; the revert was a generic `MaximumAmountExceeded`. A worked mixed-decimals example would help.
3. Two-step approvals (ERC-20 to Permit2, then Permit2 to each spender): about five extra transactions for one pool and one swap.
4. Action codes are hand-encoded bytes; named constants in the periphery repo would prevent mistakes.
5. `quoteExactInputSingle` is not a view; it needs `eth_call`.
6. Two Universal Routers are listed for Sepolia; the Trading API used 2.1.2.
7. `/quote` and `/swap` returned success with empty `txFailureReasons` when the wallet held 1,000 DXA and we asked for 5,000. The transaction reverted on chain with `TRANSFER_FROM_FAILED`.
8. The `/quote` reference sends readers to an FAQ for supported chains; the current list is on a different page.

**What would you change or add?**
- A balance check in the quote simulation.
- A mixed-decimals example for pool initialisation.
- A Solidity library of action codes and encoders.

**Anything else?**
Everything ran on Sepolia with test tokens. Neither of our apps calls Uniswap yet; the swaps run from scripts in `packages/contracts/script`.
