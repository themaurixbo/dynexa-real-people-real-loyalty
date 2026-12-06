# New during Agentic Markets

Everything here was added after baseline `5501852`.

| Date | Change | Where | Verification |
|---|---|---|---|
| Dec 3 | Baseline audit, security review, monetary model, sponsor matrix | `docs/` | — |
| Dec 3 | Fixes for nine money-moving flaws; payments and gift links require a wallet signature | `apps/api`, `apps/web` | 9 security tests, typecheck, web build |
| Dec 3 | `DXAToken` ERC-20: capped, role-gated issuance | `packages/contracts` | 12 unit tests |
| Dec 3 | Uniswap v4 DXA / MOCK USDC pool and swap on a Sepolia fork | `packages/contracts/test` | 2 fork tests |
| Dec 4 | Verified sign-in, company accounts with roles, platform verification of companies, append-only audit log | `apps/api`, `apps/web` | access-control tests |
| Dec 4 | Suppliers with review and second-person wallet approval; invoices with document fingerprint; per-currency limits; idempotent payment intents up to `approved` | `apps/api`, `apps/web` | policy and API tests; screens checked locally against the test API with a test token |
| Dec 4 | Fix: browsers could not send PUT, PATCH or DELETE (editing a campaign failed cross-origin) | `apps/api` | preflight test |
| Dec 5 | Verifier refuses internal addresses; claims rate-limited | `apps/api` | 3 tests |
| Dec 5 | DXA, test stablecoin, Uniswap v4 pool and one swap on Ethereum Sepolia | `packages/contracts` | chain receipts, see TRANSACTIONS.md |

Live since Dec 4: the API and web changes (the hackathon branch is deployed at
realloyalty.dynexa.us). Contracts are on Sepolia only, with test tokens.
