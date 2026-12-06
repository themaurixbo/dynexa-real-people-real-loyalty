# Feedback for Uniswap

Written Dec 5-6, 2026 after deploying a DXA / test-stablecoin pool on Ethereum
Sepolia with the v4 contracts directly (PositionManager, V4Quoter, Universal
Router, Permit2), and then quoting and swapping on that pool through the Trading
API. We did not complete the official builder feedback form.

What was hard, in the order we hit it:

1. **Silent no-op on an existing pool.** `initializePool` returns
   `type(int24).max` instead of reverting when the pool exists, so a leftover pool
   at a different price would quietly win. We guard against it in the fork test by
   asserting on the return value; the live run created a fresh pool, so we did not
   hit it on Sepolia.
2. **Price math across different decimals.** Computing `sqrtPriceX96` as
   `sqrt((amount1 << 192) / amount0)` overflows `uint256` when token1 is the
   18-decimal token and token0 is a 6-decimal one. Our rehearsal passed with the
   opposite ordering and failed with this one, with only a generic
   `MaximumAmountExceeded` revert. A worked example with mixed decimals, using
   `mulDiv`, would have saved time.
3. **Two-step approvals.** ERC-20 approve to Permit2, then Permit2 approve to each
   spender (PositionManager, Universal Router). It is documented and worked once
   we scripted it, but it is five extra transactions for one pool and one swap.
   (We did not test what error a missing allowance gives.)
4. **Action byte codes.** MINT_POSITION, SETTLE_PAIR, SWAP_EXACT_IN_SINGLE,
   SETTLE_ALL and TAKE_ALL are hand-encoded bytes. A Solidity library of named
   constants and encoders in the periphery repo would remove a class of mistakes.
5. **Quoter is not a view.** `quoteExactInputSingle` has to be called with
   `eth_call`; from a broadcast script it would be sent as a transaction.
6. **Which router.** Sepolia lists an original Universal Router and a 2.1.2 one.
   The Trading API built its swap for 2.1.2 (`0x7E4f6c5e…43f3`), not the router we
   used by hand. The docs say so in the supported-chains table, but only if you
   read it.

Trading API, Dec 6:

7. **It found a pool we created minutes earlier.** `protocols: ["V4"]` with
   `hooksOptions: "V4_NO_HOOKS"` returned a one-hop route through our custom
   DXA / tUSD pool on Sepolia (fee 3000, no hook). No registration step was needed.
8. **The quote did not warn about a missing balance.** We asked for 5,000 DXA while
   the wallet held 1,000. `/quote` and `/swap` both succeeded with an empty
   `txFailureReasons`, and the transaction reverted on chain with
   `TRANSFER_FROM_FAILED`. A balance check in the simulation would have caught it.
9. **Quote and result matched.** A 500 DXA swap quoted 44.969405 tUSD and the
   wallet received exactly that. Price impact was 4.86% for 5,000 DXA and 0.78%
   for 500 DXA, which is the thin pool, not an API problem.
10. **Chain list lives in two places.** The `/quote` reference sends you to an FAQ
    for supported chains; the current list is on the "Supported Chains & Tokens"
    page. The two are easy to confuse.

Separate from Uniswap: on Sepolia today a 7 KB contract creation needed about
10M gas while Foundry's local estimate said about 2M, so two deployments reverted
before we multiplied the estimate. That is a network cost change, not a v4 issue,
but it hit the same workflow.
