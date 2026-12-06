# DYNEXA REAL ECONOMY: submission text (English)

**Name:** DYNEXA REAL ECONOMY

**Tagline:** From Real Loyalty to Real Economy.

**Short description (max 100):** Loyalty value that can move: company payments with approvals, and DXA on a Uniswap v4 pool.

**Continuity:** continues "DYNEXA: Real People, Real Loyalty" from ETHOnline 2026 (https://ethglobal.com/showcase/dynexa-real-loyalty-p7vin). Baseline commit `5501852`.

## Description

DYNEXA started at ETHOnline as a loyalty app for small businesses in Bolivia: a customer proves a purchase, an agent checks it, and the reward is paid. Our direction is a business economy where value handed out as loyalty can circulate among customers, merchants, businesses and suppliers. Loyalty is how value gets distributed; this week we built the first pieces of what sits after it.

What exists today, layer by layer:

1. **Distribution (live):** loyalty campaigns paid in USDC, GiftTokens or off-chain DYNEXA points. Not yet in DXA.
2. **Circulation (partial):** customers can send USDC or a GiftToken to a friend and pay merchants at the POS.
3. **Exchange (new, testnet):** DXA, a capped ERC-20, has a Uniswap v4 pool on Ethereum Sepolia and two successful swaps.
4. **Orchestration (not built):** there is no treasury agent yet. Our two agents check evidence and pay rewards; they do not touch Uniswap.
5. **Settlement (partial, new):** companies with roles, verified suppliers, invoices and payment requests decided by fixed rules. Requests stop at "approved"; no money moves.

## What is new this week

- We audited our own app and fixed nine ways to move money without permission, plus an SSRF in the proof verifier. 46 API tests pass.
- Server-verified sign-in; company roles and platform verification; append-only audit log.
- Suppliers with second-person wallet approval; invoices with a SHA-256 fingerprint; idempotent payment requests.
- DXA token, a worthless test stablecoin and a v4 pool on Sepolia: 5,000 DXA swapped for 474.602106 tUSD through the v4 contracts, and 500 DXA for 44.969405 tUSD through a swap built by the Uniswap Trading API, both equal to their quotes.

Evidence: [VERIFICATION.md](VERIFICATION.md) and [TRANSACTIONS.md](TRANSACTIONS.md). The API and web changes are live at https://realloyalty.dynexa.us.

## How it's made

Next.js, Fastify, PostgreSQL, Privy, Foundry, viem. Uniswap v4 PositionManager, V4Quoter, Universal Router and Permit2 on Ethereum Sepolia, then the Trading API on the same pool (`protocols: V4`, no hooks). Neither app calls Uniswap yet; the swaps run from scripts in `packages/contracts/script`. Hacky parts: Sepolia needed about 5x Foundry's gas estimate to create contracts, and sqrtPriceX96 overflowed with mixed decimals until we used mulDiv.

## Sponsors

- **Uniswap:** v4 contracts and the Trading API, on Ethereum Sepolia. Feedback in `FEEDBACK.md`.
- Bloxchain, ENS and Hedera: not attempted.

## Limits

Test tokens only; the pool is test liquidity, not a market. 1 DXA = Bs 1 is our own commercial reference: DXA is not an official currency, has no price guarantee and cannot be redeemed. Approved payments do not execute and there is no on-chain payment contract. Open risks are listed in the security review.

## Links

- Repo: https://github.com/themaurixbo/dynexa-real-people-real-loyalty
- Live app: https://realloyalty.dynexa.us
- AI usage: `AI_USAGE_DISCLOSURE.md`
- Demo video: <upload to ETHGlobal>
