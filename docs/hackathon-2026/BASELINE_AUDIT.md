# Baseline audit — ETHGlobal Agentic Markets (Dec 3–10, 2026)

Audited Dec 3, 2026.

## Baseline

| | |
|---|---|
| Repository | `github.com/themaurixbo/dynexa-real-people-real-loyalty` |
| **Baseline commit** | `55018525932fc46a9e7251e671be4326c2627e53` (`main`, 2026-10-22) |
| Hackathon branch | `hackathon/agentic-markets-2026` |
| Previous event | ETHOnline 2026 — last commit before that deadline: `cea7ff3` (2026-09-12) |

Everything up to and including the baseline commit is **pre-existing work**.
Only commits after it on the hackathon branch are new.

Pre-existing work has two layers:

1. **ETHOnline 2026** (up to `cea7ff3`): consumer onboarding, campaigns, USDC
   payouts and GiftTokens on Arc testnet, World Selfie Check, AI evidence check.
2. **After ETHOnline, before this event** (`a611408`, `3f6f41b`, `0c5a9e7`,
   `5501852`; 28 files, +3288/−150): off-chain DYNEXA points, percentage rewards,
   POS "Cobrar" QR and in-app "PAGAR" scanner, Arc RPC migration, input
   validation.

History note: commit messages in this repository were edited and force-pushed
after ETHOnline (message text only). Commit hashes quoted in older material may
differ from today's.

## Stack (confirmed from code)

| Layer | Actual |
|---|---|
| Monorepo | pnpm 10.4.1, Node 22 |
| API | Fastify 5.12.3 + TypeScript (not NestJS) |
| Database | PostgreSQL + Drizzle 0.45.2 (not Prisma), 8 migrations at baseline |
| Web | Next.js 15.5.4 static export, React 19.1.1, Tailwind 4 |
| Contracts | Foundry 1.2.3, solc 0.8.28, OpenZeppelin 5.1.0 |
| Chain library | viem 2.56.3 |
| Wallets | Privy embedded wallets (3.40.0); Circle Agent Wallet via CLI |
| Identity / AI | World IDKit 4.2.3 (staging); OpenAI `gpt-4o-mini` vision |
| Hosting | Static web + pm2 API on a VPS |

There is no ERC-20 DXA token at baseline. "DYNEXA points" are a number in
PostgreSQL.

## Verified at baseline

| Check | Result |
|---|---|
| `tsc --noEmit` (api, web) | pass |
| `forge test` | 19 passed, 0 failed |
| Application tests | none existed |
| `GET /health`, `GET /campaigns` (live) | 200 |
| Circle agent session on the live server | **expired** — agent payouts and mints cannot run until re-login |

## Deployed contracts — Arc testnet (5042002), read on-chain Dec 3

| Contract | Address | Observed |
|---|---|---|
| CampaignTreasuryFactory | `0xD6854881284ffa154f92a9b9325Ee09774370e91` | `campaignCount() = 15` |
| GiftToken (ERC-1155) | `0xc9F3ABBd3D1f29391FA08158eD6AcfDA2990E192` | owner = business key, minter = agent wallet, `nextTokenId = 5` |
| Demo CampaignTreasury | `0x223675DD3599f5a933a67f9D7a4f1d78DC85F96b` | agent matches, `totalPaidOut = 1 USDC` |

Agent wallet `0x7b1727da37af0a0aadf55baa973f758c04764164` (9.977 USDC).
Business key `0x4A8cDdF2d6a4192E8c88D24c5A4EE7f01B793744` (17.848 USDC; zero ETH
on Sepolia, Base Sepolia and Unichain Sepolia). Explorer source verification is
recorded in `docs/DEPLOYMENTS.md` and was not re-checked in this audit.

## Working vs incomplete

| Module | State |
|---|---|
| Treasury + GiftToken contracts | Working, unit tested, deployed |
| Campaign create / fund / pause / close | Implemented; **no authentication** |
| Claim → policy → payout | Implemented; not re-run end to end today (agent session expired) |
| GiftToken POS redemption | Implemented; **no authentication** |
| P2P USDC / gift links | Implemented; theft and double-spend flaws (see security review) |
| DYNEXA points + POS charge | Implemented; minting and theft flaws (see security review) |
| Privy login, World check, camera flows | Deployed; need a real user session to verify |
| Privy business server wallet | Code exists; Privy does not allow it on Arc |
| Business accounts / roles / tenancy | **Missing** — a business is a name typed in a text box |
| Suppliers, invoices, B2B payments | Missing |
| DXA token, DEX, AI treasury agent, Bloxchain, ENS | Missing |

## Reusable

- `CampaignTreasury`: pattern for per-transaction cap, budget, replay key, pause.
- `evaluatePolicy` (pure function) as the model for the payment policy engine.
- `audit_events`, `blockchain_transactions`, `idempotency_keys` tables (the last
  is defined but unused).
- Privy onboarding, the evidence verifier, kill switch, visual system.

## Technical debt

- One hot key is deployer, business, escrow and GiftToken owner.
- Chain id 5042002 and other Arc assumptions are hard-coded in several routes and the web app.
- No test suite for the API at baseline; no CI; no rate limiting.
- `drizzle-kit migrate` fails on the server; migrations are applied by hand.

## Target architecture

**Ethereum Sepolia** for everything new. On Dec 3 contract code was confirmed
on-chain there for Uniswap v4 (PoolManager, PositionManager, Quoter, StateView,
Universal Router, Permit2), Bloxchain `BasicFactory` / `BasicAccount` /
`EngineBlox`, and ENSv2 `ETHRegistrar` / Universal Resolver. Arc stays for the
existing loyalty product. No bridge and no cross-chain atomicity is claimed.

Constraint found in the Bloxchain docs: they describe role, function-selector and
target allowlists and time locks, but **no amount or daily spending limits**. An
on-chain spending cap therefore needs our own payment contract, which the
governed account is allowed to call.

New modules: `DXAToken`, a governed payment contract; API modules for company
accounts and roles, suppliers, invoices, payment intents, DEX quoting, treasury
agent, ENS resolution; web views for payments, exchange, agent and governance.

## Milestones

1. Baseline, security fixes, DXA token, Uniswap v4 feasibility on a fork.
2. Authentication and company tenancy (closes the open critical findings).
3. Suppliers, invoices, payment intents with idempotent state machine.
4. Payment contract; DXA + test stablecoin + v4 pool on Sepolia; first real swap.
5. Uniswap Trading API quotes; Bloxchain governed account, allowed and rejected.
6. AI treasury agent over deterministic policy.
7. ENSv2 identity and recipient resolution; dashboard; demo and submission.

Hedera is left out unless 1–7 are done: DYNEXA has no Hedera history and a thin
integration would weaken the submission.

## Not verified

The event rules and prize pages refused automated reading (HTTP 403), and the
previous showcase page was not checked. Dates (Dec 3–10) come from search results.
Deadline time, video limits, Continuity rules and per-prize requirements must be
read by a team member before they are relied on.
