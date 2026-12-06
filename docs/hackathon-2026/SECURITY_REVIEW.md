# Security review

Reviewed Dec 3–4, 2026 against baseline `5501852`. Not an audit.

**The live deployment runs the baseline and has not been patched.** The fixes
below exist only on the hackathon branch.

## Fixed on this branch

| # | Severity | Flaw at baseline | Fix | Evidence |
|---|---|---|---|---|
| S1 | Critical | A POS charge could carry a negative amount; paying it created points | Positive, two-decimal amounts only | test |
| S2 | Critical | Knowing a person's email was enough to spend their points | Payer signs with their wallet; payer is derived from that wallet | test |
| S3 | High | Concurrent payments could overdraw a balance | One transaction with conditional updates | test |
| S4 | Critical | Typed text with no image was approved as proof | An image is required | test |
| S5 | High | The same photo could be rewarded repeatedly (the duplicate key was chosen by the client) | Key is the hash of the evidence, reserved before paying | test |
| S6 | Critical | Anyone could register another sender's escrow deposit and claim it | Depositor signs the deposit | test |
| S7 | High | One deposit could produce several claim links | Unique `from_tx_hash` | test |
| S8 | High | A link claimed concurrently could pay twice | Status flips before money moves | code review; the race did not reproduce locally |
| S9 | High | A reverted transaction was recorded as successful | Receipt status is required | code review |
| S10 | Critical | No authentication on business and admin endpoints (kill switch, campaigns, funding, approvals, charges, business wallet) | Privy access token verified on the server; company membership and role; spending needs a company verified by a platform admin | test |
| S11 | Critical | Gift redemption codes were readable by address and redemption was open | Codes only for the holder; only the issuing company redeems | test (listing) |
| S12 | High | Identity was a `contact` string sent by the client | Identity and wallets come from the verified account; unproven wallets lose standing | test |
| S13 | Low | Balances and activity readable by address | Only the caller's own | code review |
| S14 | High | Two approvals of one held claim could both pay | The claim is taken before paying | test |
| S15 | Medium | Two simultaneous welcome requests could mint two gifts | Per-user lock | code review |
| S16 | Medium | The verifier fetched any URL a user supplied, including internal addresses | https only, default port, no credentials; refuses internal addresses at connection time and after redirects; size and time caps | test |
| S17 | Medium | Unlimited claims, each costing a model call and a verifier fee | 6 claims per account per 10 minutes and 300 per hour overall (in memory, one process) | test (counter) |

The suite in `apps/api/test/` runs the real API against a throwaway database, a
local anvil chain and a loopback stand-in for Privy; tokens are signed with a
per-run key and verified by the same code as production. On Dec 3, 7 of the 9
first money tests failed at baseline. On Dec 5 all 46 tests passed (security,
access control, policy, supplier payments).

S5 matches exact bytes only: a second photo of the same receipt is not detected.

## Open

| # | Severity | Finding |
|---|---|---|
| O4 | High | The World proof's signal is not checked against the wallet on the server |
| O5 | High | One hot key in `.env` is deployer, business, escrow and token owner. Since S10 only admin-verified companies can spend from it, but any of them can spend all of it |
| O7 | Medium | Per-person claim limit can be raced |
| O8 | Low | Rate limiting covers claims only; other routes are unlimited |
| O10 | Medium | Balances, wallets and claims created before sign-in existed were not audited for abuse of S1–S12 |
| O11 | Low | The second-person rule stops one account, not one person holding two; an owner can switch it off (audited) |

Not yet verified: a real Privy sign-in against these changes. The project's Privy
credentials do return a token verification key (checked Dec 4).

See [DEPLOYMENT.md](DEPLOYMENT.md) before releasing.
