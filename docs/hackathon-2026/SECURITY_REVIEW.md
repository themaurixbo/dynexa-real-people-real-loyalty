# Security review

Reviewed Dec 3, 2026 against baseline `5501852`. Not an audit.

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

`apps/api/test/security.test.ts` runs the real API against a throwaway database
and a local anvil chain. At baseline 7 of its 9 active tests failed. With the
fixes all 9 passed on five consecutive runs; 2 are TODOs for open findings.

S5 matches exact bytes only: a second photo of the same receipt is not detected.

## Open

| # | Severity | Finding |
|---|---|---|
| O1 | Critical | No authentication on business and admin endpoints: kill switch, create / fund / pause / close campaign, approve / reject claim, create charge, business wallet. Anyone can spend the business key's funds. |
| O2 | Critical | `GET /gifts?address=` returns redemption codes and `POST /redeem` is open: anyone can burn anyone's gift |
| O3 | High | User identity is a `contact` string sent by the client; claims, World binding and the welcome gift trust it |
| O4 | High | The World proof's signal is not checked against the wallet on the server |
| O5 | High | One hot key in `.env` is deployer, business, escrow and token owner |
| O6 | Medium | The verifier fetches arbitrary URLs supplied by users (SSRF) |
| O7 | Medium | Per-person claim limit can be raced |
| O8 | Medium | No rate limiting; each claim costs a model call and a verifier fee |
| O9 | Low | Balances and activity are readable by address |

O1–O3 are closed by authenticated company and user accounts, the next milestone.

## Before deploying these fixes

- Apply migration `0008` (unique deposit hash). The live table had no duplicates
  on Dec 3.
- API and web must ship together: the web app now signs payments and gift links.
- Wallet-signature prompts in the Privy UI still need a test with a real login.
