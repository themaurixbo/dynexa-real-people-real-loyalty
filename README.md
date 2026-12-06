# DYNEXA REAL ECONOMY

*From Real Loyalty to Real Economy.*

DYNEXA started as a loyalty app for small businesses in Latin America. The goal now is a business economy where the value handed out as loyalty can circulate among customers, merchants, businesses and suppliers. Loyalty stays as the way value is distributed; this repository adds the first pieces of what comes after it.

Live app: https://realloyalty.dynexa.us · Continues "DYNEXA: Real People, Real Loyalty" from ETHOnline 2026.

## The five layers, and where each stands

| Layer | Status | Evidence |
|---|---|---|
| 1. Value distribution (loyalty, GiftTokens) | **Built at ETHOnline, live.** Rewards are paid in USDC, GiftTokens or off-chain DYNEXA points. They are **not** paid in the DXA token yet. | [Docs from ETHOnline](#ethonline-baseline) |
| 2. Value circulation (customers, merchants, businesses) | **Partly.** Customers can send USDC or a GiftToken to a friend, and customers pay merchants at the POS. DXA does not circulate between merchants. | `apps/api/src/routes/transfers.ts`, `dynexa.ts` |
| 3. Value exchange (Uniswap v4) | **Built on Ethereum Sepolia with test tokens**, run from scripts. Not connected to the app. | [VERIFICATION.md](docs/hackathon-2026/VERIFICATION.md), [TRANSACTIONS.md](docs/hackathon-2026/TRANSACTIONS.md) |
| 4. Intelligent orchestration (AI treasury agent) | **Not built.** The code has a reward agent and an evidence verifier; neither quotes, plans or executes swaps. | [VERIFICATION.md](docs/hackathon-2026/VERIFICATION.md#treasury-agent) |
| 5. Commercial settlement (B2B, suppliers) | **Partly.** Companies, roles, suppliers, invoices and policy-checked payment requests work up to "approved". No money moves. | `apps/api/src/payments/`, `docs/hackathon-2026/SECURITY_REVIEW.md` |

## What was built during Agentic Markets (Dec 3-6, 2026)

Baseline: commit `5501852`, the last ETHOnline commit. Everything below is after it. Itemised list: [NEW_FEATURES.md](docs/hackathon-2026/NEW_FEATURES.md).

- **Security.** We audited our own app and fixed nine ways to move money without permission, then an SSRF in the proof verifier, then added rate limits to claims. 46 API tests pass.
- **Access control.** Server-verified sign-in, company roles (owner, admin, approver, operator), company verification by a platform admin, append-only audit log.
- **Supplier payments.** Suppliers with second-person wallet approval, invoices with a SHA-256 fingerprint, payment requests decided by fixed rules and idempotent.
- **DXA and Uniswap v4 on Ethereum Sepolia.** A capped ERC-20, a worthless test stablecoin, a v4 pool (fee 0.30%, no hook), and two swaps that succeeded: one through the v4 contracts and one built by the Uniswap Trading API.

| | |
|---|---|
| DXA | [`0x2Eb375527e9a4b7f503E7c28600f2E40A2E0FC50`](https://sepolia.etherscan.io/address/0x2Eb375527e9a4b7f503E7c28600f2E40A2E0FC50) |
| tUSD (test) | [`0xD915E4de0cD4c2d1B29Cbd3fe015e60Ae2A2181c`](https://sepolia.etherscan.io/address/0xD915E4de0cD4c2d1B29Cbd3fe015e60Ae2A2181c) |
| Pool id | `0xfa4fa4cb14bdbd590df6424fd3103ef36867866cdc7a24638586c5ad5805c349` |
| Swap by contract | [`0xfbcf54b9…b084a3`](https://sepolia.etherscan.io/tx/0xfbcf54b9cbd95f6444f5337b43ea5cfffd20f266f4eb2080fcd241cbd2b084a3): 5,000 DXA for 474.602106 tUSD |
| Swap by Trading API | [`0x1640536e…8001`](https://sepolia.etherscan.io/tx/0x1640536e846e1e94352aa2cd25e4059bb6ebbed196f8e4e5b0b25a22f8c68001): 500 DXA for 44.969405 tUSD |

## Honest limits

- Test tokens only. The pool is test liquidity, not a market.
- 1 DXA = Bs 1 is a commercial reference of ours. DXA is not recognised as a currency, has no price guarantee and cannot be redeemed.
- No treasury agent. Neither app calls Uniswap; the swaps ran from scripts.
- Approved payment requests do not send money. There is no on-chain payment contract.
- Bloxchain, ENS and Hedera were not attempted.
- Open security risks (one shared hot key, World ID signal not checked on the server, rate limits only on claims) are in [SECURITY_REVIEW.md](docs/hackathon-2026/SECURITY_REVIEW.md).

## Documents

[VERIFICATION.md](docs/hackathon-2026/VERIFICATION.md) · [TRANSACTIONS.md](docs/hackathon-2026/TRANSACTIONS.md) · [UNISWAP_INTEGRATION.md](docs/hackathon-2026/UNISWAP_INTEGRATION.md) · [FEEDBACK.md](FEEDBACK.md) · [SUBMISSION_EN.md](docs/hackathon-2026/SUBMISSION_EN.md) · [DEMO_SCRIPT.md](docs/hackathon-2026/DEMO_SCRIPT.md) · [AI_USAGE_DISCLOSURE.md](AI_USAGE_DISCLOSURE.md) · [NEXT_STEPS.md](docs/hackathon-2026/NEXT_STEPS.md)

---

<a id="ethonline-baseline"></a>
# ETHOnline baseline (Sep 2026)

## OUR MOTIVATION AS LATINS ;)

We are excited to be here at ETHOnline 2026 because we believe our idea/ project  has what it takes to stand among the hackathon’s best. We are solving a problem that may seem simple, but is deeply frustrating and familiar to millions of people across Latin America.

In Latin America, we love giving and receiving gifts. Rewards create emotion, bring people closer to their favorite brands and make an ordinary purchase feel special. But today, receiving a reward often becomes a headache. We forget vouchers, lose paper coupons, fill our wallets with gift cards, discover that a benefit has expired, or collect points and miles for years without ever having enough for even a small gift.

That is why we are building DYNEXA: to make rewards easy to receive, impossible to lose and actually worth using.

DYNEXA is being built in Latin America, but this is a problem shared by people everywhere.

# Dynexa Real People, Real Loyalty
An AI-powered loyalty platform that enables businesses to deliver USDC and branded rewards to verified customers through secure, policy-controlled wallets.

## DYNEXA: Real Loyalty for Real People

DYNEXA helps businesses create loyalty campaigns funded with USDC. Customers can join with a familiar login, receive an embedded wallet, verify they are real people and earn useful rewards without dealing with seed phrases, gas or crypto complexity.

For ETHOnline 2026 we built DYNEXA from scratch with Privy, Arc and World. A
business funds a campaign, sets spending limits, and picks how customers prove
they qualify — a purchase receipt, a selfie with the product, or referring a
friend. AI evaluates the proof; a deterministic policy engine and the on-chain
contract decide whether it pays, never the AI. GiftTokens are redeemable at the
point of sale, and both USDC and GiftTokens can be sent peer-to-peer by link.

## What we built

- **Three ways to qualify**: purchase receipt (photo or a pasted social-post
  link), consumption selfie (live camera, not a file picker), and referrals
  (the referrer and the new customer both get paid, in two separate
  transactions).
- **AI proposes, the chain decides**: vision model checks the evidence and
  gives a specific reason either way ("the invoice total is X, below the Y
  required") — it never sets or approves an amount. An 8-check deterministic
  policy engine and the smart contract enforce the real limits.
- **Real human uniqueness**: World Selfie Check gates the welcome gift; the
  per-person limit is counted by the verified World identity, not by account,
  so a second sign-up can't dodge it.
- **Seedless wallets**: Privy creates an embedded wallet on Arc the moment a
  customer signs in with email or phone — no seed phrase, ever.
- **Business control**: real on-chain balance per campaign (not an internal
  counter), a "NO FUNDS" warning, a manual-approval queue for large claims, a
  full decision history with the real transaction link, and a kill switch that
  pauses every automatic payout platform-wide.
- **GiftTokens and P2P**: branded ERC-1155 gifts with a flip card, QR code and
  redemption at the point of sale; USDC or a GiftToken can be sent to a friend
  by link (WhatsApp-ready) or delivered straight to their wallet if they
  already use DYNEXA.

## Status

Live: **[realloyalty.dynexa.us](https://realloyalty.dynexa.us)** (frontend) ·
**apirealloyalty.dynexa.us** (backend). Contracts verified on ArcScan.

The live server runs the real Circle Agent Wallet (`AGENT_SIGNER=circle`), AI
vision verification, and real World Selfie Check — everything above is live,
not mocked. Tx hashes in [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) and the
demo walkthrough in [DEMO_SCRIPT.md](DEMO_SCRIPT.md).

Still connecting: the Privy **business** server wallet — the code and its
spending policy are built and deployed, but Privy's server wallets only
transact on a preset chain list that doesn't include Arc yet (see
[FEEDBACK_PRIVY.md](FEEDBACK_PRIVY.md)), so business-side funding uses a
direct key for now. The consumer side (embedded wallet, no seed phrase) is
fully live.

## Docs

- [DEMO_SCRIPT.md](DEMO_SCRIPT.md) — 4-minute walkthrough, what to click and say
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — working plan and cut order
- [SPIKES.md](SPIKES.md) — Arc / Privy / World research and open blockers
- [PREEXISTING_WORK.md](PREEXISTING_WORK.md) — greenfield compliance disclosure
- [docs/adr/0001-stack-and-structure.md](docs/adr/0001-stack-and-structure.md) — stack decisions

## Stack

TypeScript monorepo (pnpm). Next.js + Tailwind web, Node API, PostgreSQL +
Drizzle, Foundry contracts, viem. See the ADR for details.

Copy `.env.example` to `.env` before running anything.


