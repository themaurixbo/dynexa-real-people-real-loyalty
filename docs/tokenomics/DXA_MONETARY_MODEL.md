# DXA monetary model

Status: design for a testnet prototype. **No DXA has been deployed or issued.
Redemption does not exist.**

## Token

`packages/contracts/src/DXAToken.sol`

- ERC-20 "Dynexas" (DXA), 18 decimals, immutable supply cap set at deployment.
- No transfer fee, blocklist, rebase, pause on transfers or upgrade proxy.
- Issuance only by `MINTER_ROLE`, each time against a unique off-chain reference.
- A guardian can pause issuance, never transfers.
- Role admin is a different account from the issuer; admin handover is delayed.
- Holders can burn their own balance. Nobody can burn someone else's without an
  allowance.

## Five different numbers

| | Meaning | Source |
|---|---|---|
| Reference value | 1 DXA = Bs 1, a commercial accounting value inside DYNEXA | business policy; not on-chain |
| FX rate | BOB per USD | needs a named source and a timestamp; none is configured yet |
| Reserve | stablecoin held by the treasury | on-chain balance |
| Market price | what a swap would actually execute at | live quote against pool liquidity |
| Redemption liability | what the issuer is obliged to pay back | **zero: no redemption is offered** |

The reference value is not a price, a peg or a guarantee. The market price can be
far from it, and with thin liquidity a large swap moves it a lot.

## Reserves

Coverage ratio = reserve in USD ÷ (circulating DXA ÷ BOB-per-USD).

A USD reserve against a BOB reference carries exchange-rate risk in both
directions. A stablecoin balance alone does not show that DXA could be redeemed
at Bs 1. No figure shown by DYNEXA is audited.

The dashboard must show issued, circulating, treasury-held, reserve, coverage,
liability and market quote, each with its source, and refuse to compute coverage
when the FX rate is missing or stale.

## Not done

Legal review, issuer entity, redemption policy, reserve custody, FX source,
reserve dashboard. Production issuance stays disabled until the team authorizes
it.
