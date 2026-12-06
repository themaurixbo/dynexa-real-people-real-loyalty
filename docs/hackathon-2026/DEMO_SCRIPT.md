# Demo video script

Requirements from the organizers' Dec 4 email: 2 to 4 minutes (anything else is
rejected), at least 720p, audio but no music. Earlier ETHGlobal events also barred
sped-up footage and phone recordings; read the Judging & Submission Guidelines.
Record in your own voice, no text-to-speech, and keep it under 3:45.

| Time | Show | Say |
|---|---|---|
| 0:00 | Landing, then production URL | DYNEXA is a loyalty and business-payments app we built for ETHOnline. This week we made it safe enough to move a company's money. |
| 0:25 | `pnpm test` output, SECURITY_REVIEW table | We audited our own app and found nine ways to move money without permission, such as a negative POS charge or one photo rewarded many times. All are fixed and covered by tests; 46 tests pass. |
| 1:00 | Sign in, create a company, platform admin verifies it | Sign-in is now verified on the server. A company is created, then DYNEXA verifies it before it can spend. |
| 1:30 | Supplier, wallet proposed, second person approves | A supplier's wallet must be approved by a second person. Changing it cancels open payments. |
| 2:00 | Invoice, payment request, seven policy checks, approval | An invoice becomes a payment request. A fixed set of rules, not a model, decides: limits, verified supplier, approved wallet. Approval is recorded; this prototype does not send the money. |
| 2:45 | Etherscan: pool, swap transaction | DXA, our points token, has a real Uniswap v4 pool on Sepolia. This swap came with a minimum-output guard. (Test tokens, no value.) |
| 3:20 | NEXT_STEPS | Not done: the payment contract, Bloxchain, ENS, the AI treasury agent. |
| 3:40 | End | |

Before recording: sign in once with the owner email, add a second account as
approver, and use only fictional data.
