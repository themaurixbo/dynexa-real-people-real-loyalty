# DYNEXA — submission text (English)

**Name:** DYNEXA

**Tagline:** Business money you can approve, not just send: verified companies, two-person approval and policy checks, with a DXA token trading on Uniswap v4.

**Continuity:** continues "DYNEXA: Real People, Real Loyalty" from ETHOnline 2026 (https://ethglobal.com/showcase/dynexa-real-loyalty-p7vin).

## What it is

DYNEXA started as a loyalty app for small businesses in Bolivia: customers prove a purchase with a photo, an agent checks it, and the reward is paid. This week we turned it into something a company can trust with its money.

## What is new this week

- **We audited our own app and fixed what we found.** Nine ways to move money without permission (for example a negative POS charge, or one photo rewarded many times), plus later findings. Each has a test; 46 API tests pass. See `docs/hackathon-2026/SECURITY_REVIEW.md`.
- **Real sign-in and company accounts.** The server verifies the Privy token on every private call. Companies have roles (owner, admin, approver, operator), are separated from each other, and must be verified by a DYNEXA admin before they can spend. The audit log cannot be edited.
- **Suppliers, invoices, payment requests.** A supplier's wallet must be approved by a second person; changing it cancels open payments. An invoice stores only the document's SHA-256. A payment request is decided by fixed rules (chain, verified supplier, approved wallet, currency, per-payment and daily limits), is idempotent and moves through explicit states. **This prototype stops at "approved": it does not send the money.**
- **DXA token and a Uniswap v4 pool on Ethereum Sepolia.** Capped ERC-20 with role-gated issuance. We deployed it with a worthless test stablecoin, opened a v4 pool and executed one swap with a minimum-output guard: 5,000 DXA in, 474.602106 tUSD out, equal to the on-chain quote. Transactions: `docs/hackathon-2026/TRANSACTIONS.md`.

The app is live at https://realloyalty.dynexa.us with these changes.

## Built with

Next.js, Fastify, PostgreSQL, Privy, Foundry, viem, Uniswap v4 (PositionManager, V4Quoter, Universal Router, Permit2) on Ethereum Sepolia. Arc and World ID are used by the loyalty flows from ETHOnline.

## Sponsors

- **Uniswap:** v4 contracts used directly on Sepolia (pool, liquidity, quoted and guarded swap), plus a swap through the Trading API on the same pool (500 DXA in, 44.969405 tUSD out, equal to the quote). The API call runs from a script, not from the app. Feedback: `FEEDBACK.md`.
- ParticleCS / Bloxchain, ENS, Hedera: **not attempted.**

## Honest limits

Test tokens only; DXA has no redemption and 1 DXA = Bs 1 is a commercial reference, not a peg. Approved payments do not execute. No on-chain payment contract yet. Several open risks remain (one shared hot key, World ID signal not checked on the server); they are listed in the security review.

## Links

- Repo: https://github.com/themaurixbo/dynexa-real-people-real-loyalty
- Live app: https://realloyalty.dynexa.us
- Demo video: <add link>
