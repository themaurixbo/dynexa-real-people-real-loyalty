# Feedback for Uniswap

Written Dec 5, 2026 after deploying a DXA / test-stablecoin pool on Ethereum
Sepolia with the v4 contracts directly (PositionManager, V4Quoter, Universal
Router, Permit2). **We did not use the Trading API**, so this covers only the
contracts and their docs. We did not complete the official builder feedback form.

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
   The docs do not say which one the Trading API targets.

Separate from Uniswap: on Sepolia today a 7 KB contract creation needed about
10M gas while Foundry's local estimate said about 2M, so two deployments reverted
before we multiplied the estimate. That is a network cost change, not a v4 issue,
but it hit the same workflow.
