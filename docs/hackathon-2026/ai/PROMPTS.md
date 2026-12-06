# Prompts and planning artifacts

## Planning artifacts (in this repository)

| File | What it is |
|---|---|
| `docs/hackathon-2026/BASELINE_AUDIT.md` | Audit of the ETHOnline code before any change |
| `docs/hackathon-2026/SECURITY_REVIEW.md` | Findings, fixes and open risks |
| `docs/hackathon-2026/SPONSOR_MATRIX.md` | Which prizes were attempted and why |
| `docs/hackathon-2026/NEXT_STEPS.md` | Work not done |
| `docs/tokenomics/DXA_MONETARY_MODEL.md` | DXA monetary model |

## Prompts

### Dec 3, 2026: build brief

A long brief that asked for an autonomous engineering effort on the existing
project, under the name DYNEXA with the DXA token: Uniswap v4 pool and swap,
B2B supplier payments with approval states and an audit trail, a treasury
agent where a model proposes and a deterministic policy decides, and optional
Bloxchain, ENS and Hedera work. It set rules: verify before claiming, no real
money or mainnet without authorization, keep secrets on the server, no silent
mocks, small commits.

The verbatim text is not stored in this repository.

- [ ] Paste the original brief here, unchanged.

### Dec 6, 2026: positioning

```text
FINAL PRODUCT POSITIONING AND SUBMISSION

We accept your decision to prioritize Uniswap.
Do not implement additional sponsor integrations at the expense of the working submission.
However, we reject positioning DYNEXA as just another international crypto payment application.

NEW PROJECT NAME: DYNEXA REAL ECONOMY
Tagline: "From Real Loyalty to Real Economy."

CORE PRODUCT THESIS
DYNEXA is building an interconnected business economy where digital value distributed through
consumer loyalty can circulate among consumers, merchants, businesses and suppliers.
The loyalty infrastructure is not being replaced. It is the distribution layer of a broader
digital business currency ecosystem. The new Uniswap v4 integration introduces a permissionless
liquidity layer. The AI treasury agent is intended to become the intelligent orchestration layer.
B2B and international supplier settlement are commercial applications of this ecosystem.

PRODUCT LAYERS
1. VALUE DISTRIBUTION: consumer loyalty, DXA rewards and GiftTokens.
2. VALUE CIRCULATION: consumers, merchants and business transfers.
3. VALUE EXCHANGE: Uniswap v4 liquidity and DXA swaps.
4. INTELLIGENT ORCHESTRATION: AI-assisted treasury decisions.
5. COMMERCIAL SETTLEMENT: B2B payments and international suppliers.
Distinguish all implemented layers from future product capabilities.

IMPLEMENTATION TASKS
1. Preserve the existing repository and history.
2. Do not push commit e346cb0 if it removes the required AI usage disclosure.
3. Restore or revise AI_USAGE_DISCLOSURE.md. ETHGlobal explicitly requires transparency regarding
   AI-assisted development. Document the actual tools used, assisted files, human contributions and
   verification performed. Include prompts and planning artifacts as required by the event's AI usage
   rules. Do not invent human contributions.
4. Preserve the ETHOnline baseline commit 5501852.
5. Verify and document the exact changes developed during Agentic Markets.
6. Update README.md to reflect the new DYNEXA REAL ECONOMY positioning.
7. Verify the actual DXA contract, Uniswap v4 pool, testnet assets and successful swap.
8. Include transaction hashes, pool identifiers, explorer links and exact source code references.
9. Verify whether the treasury agent is actually connected to quoting, planning or execution.
   If not, describe its current limitations.
10. Complete FEEDBACK.md using genuine developer experience.
11. Prepare the official Uniswap feedback form answers for manual submission.
12. Prepare the final English submission copy and a 2-4 minute demo script.

DEMO STORY
A customer earns DXA through everyday commerce. The broader vision is for this value to circulate
between merchants and businesses. Show how our newly implemented Uniswap v4 liquidity integration
creates a technical foundation for exchanging that digital value. Demonstrate actual balances, actual
pool data, actual swap execution and blockchain evidence. If possible, show how the existing treasury
agent assists with this operation. Do not fabricate end-to-end supplier settlement if it has not been
implemented.

IMPORTANT
Do not claim that DXA is officially recognized as a Bolivian currency.
Do not claim guaranteed price stability.
Do not describe testnet liquidity as a live commercial market.
Do not fabricate adoption, transaction volumes, agent autonomy or sponsor integrations.
Our strongest story is the real evolution from loyalty infrastructure to an open, programmable
business economy.

FINAL MESSAGE
"We started by rewarding people. Now we are building the infrastructure to make that value move."
Start immediately. Prioritize a verified, coherent and submission-ready project.
```

Where the work diverged from this prompt: see "Honest limits" in the
[README](../../../README.md). In short, there is no treasury agent, and DXA is
not yet what loyalty rewards are paid in.
