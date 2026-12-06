# Demo video script (2 to 4 minutes, target 3:40)

Organizers: 2 to 4 minutes, at least 720p, audio but no music. Upload the file to
ETHGlobal. No sped-up footage and no phone recording. Record in your own voice.
Use fictional data. Do not run any flow you have not rehearsed.

Before recording: sign in with the owner email; sign in with a second email in a
private window as approver; open the tabs listed below.

| Time | Show | Say |
|---|---|---|
| 0:00 | Landing, then the live app | We started by rewarding people. DYNEXA is a loyalty app for small businesses in Bolivia. We are building the infrastructure to make that value move. |
| 0:25 | Business tab, existing campaigns (no claim) | Layer one, distribution, is live from ETHOnline: businesses fund campaigns, customers earn rewards. Today those are USDC, GiftTokens and DYNEXA points, not the DXA token. |
| 0:50 | `SECURITY_REVIEW.md`, `pnpm test` | Before adding money flows we audited our own app and fixed nine ways to move money without permission. 46 tests pass. |
| 1:15 | Sign in, company verified, DYNEXA admin tab | Companies have roles and a DYNEXA admin must verify them before they can spend. |
| 1:40 | Suppliers: propose wallet; switch to second account and approve | A supplier's wallet needs a second person. |
| 2:05 | Invoice, payment request, policy result | A payment request is decided by fixed rules, not by a model. It stops at approved: no money moves. |
| 2:35 | Etherscan: DXA token, pool id, StateView numbers (`VERIFICATION.md`) | Layer three is new: DXA has a Uniswap v4 pool on Ethereum Sepolia. These are test tokens and test liquidity. Here is the real balance and the real pool state. |
| 3:00 | The two swap transactions on Etherscan | Two swaps succeeded: 5,000 DXA through the v4 contracts, and 500 DXA through a swap built by the Uniswap Trading API. Each matched its quote. |
| 3:25 | `README.md` layers table | What is not built: the treasury agent, DXA as a loyalty reward, and an on-chain payment contract. That is the next step. |
| 3:40 | End | |

Tabs: live app (owner), live app (approver, private window), `SECURITY_REVIEW.md`,
terminal with `pnpm test`, Etherscan DXA address, Etherscan two swaps, README.
