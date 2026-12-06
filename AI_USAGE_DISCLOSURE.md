# AI usage disclosure

Covers the Agentic Markets work (Dec 3-6, 2026) and, in the last section, the
ETHOnline baseline. Prompts and planning artifacts are in
[docs/hackathon-2026/ai/PROMPTS.md](docs/hackathon-2026/ai/PROMPTS.md).

## Tools

| Tool | Used for |
|---|---|
| Claude Code (Anthropic) | Almost all code written during Agentic Markets, the scripts, the tests and the documents listed below |
| GPT-4o-mini (OpenAI) | Product feature, not a development tool: reads proof-of-purchase images at runtime. It never sets an amount; a deterministic policy and the contract decide. |

## What the AI wrote or changed

- Baseline audit and security review (`docs/hackathon-2026/BASELINE_AUDIT.md`, `SECURITY_REVIEW.md`).
- Fixes for the money-moving flaws, with tests (`apps/api`, `apps/web`).
- Verified sign-in, company roles, suppliers, invoices and payment requests (`apps/api`, `apps/web`, migrations 0008 to 0010).
- `DXAToken.sol`, `TestUSD.sol`, the Sepolia scripts and the fork test (`packages/contracts`).
- The Trading API scripts (`packages/contracts/script/trading-api-*.sh`).
- The SSRF guard and the rate limit (`apps/api/src/lib/net.ts`, `limits.ts`).
- Every file under `docs/hackathon-2026/`, `FEEDBACK.md` and this file.
- Production deployment steps, run on the team's server with the team's authorization.

## What the people did

Only what is known from the session record:

- Mauricio Larrea set the goal and the constraints (the build brief), and decided the scope: Uniswap only, no Bloxchain, ENS or Hedera.
- Authorized each risky step: the production release, a Sepolia test wallet, funding it with test ETH, pushing code.
- Owns the third-party accounts (Privy, Uniswap developer account and API key, ETHGlobal, hosting) and put the API key in the local `.env` himself.
- Signed in to the live app and checked that company ownership activated.
- Records the demo video and completes the ETHGlobal and Uniswap forms.

Not claimed: hand-written code, manual line-by-line review of every file. If a team member did review or write specific files, add them here before submitting.

- [ ] Team confirms or corrects the list above.

## How it was checked

- 46 API tests pass (`pnpm --filter @dynexa/api test`, Dec 5). Foundry suite run on Dec 3-4; not re-run on Dec 6.
- Every on-chain claim was read back from Ethereum Sepolia: receipts, balances, pool id and pool state. See `docs/hackathon-2026/VERIFICATION.md`.
- Two deployment attempts and one swap reverted; they are listed in `TRANSACTIONS.md`.
- The production release was done with a database backup and a rollback path (`docs/hackathon-2026/DEPLOYMENT.md`).
- Not verified: real sign-in with every provider, gift mint and redeem, World verification on the new flows. Listed in `NEXT_STEPS.md`.

## ETHOnline baseline (commit `5501852` and earlier)

Built with Claude Code and Claude Design (screen mockups in `design-canvas-source/`
in the documentation folder). The ETHOnline disclosure said the team reviewed and
tested the results and verified the Arc testnet steps; that text is preserved in
the git history of this file.
