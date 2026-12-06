# Next steps

1. Payment contract on chain with a per-payment cap and a recipient allowlist; execute approved payments only through it and wait for the receipt before marking confirmed.
2. Trading API behind the server (today it is a script) with quote expiry, a price-deviation limit and a circuit breaker.
3. Governed account (Bloxchain) for the treasury, with one allowed and one rejected transaction.
4. ENS identity that changes whether a payment is allowed (fail closed).
5. Treasury agent that proposes and the deterministic policy decides.
6. Replace the single hot key; check the World ID signal on the server; rate-limit every route.
7. Legal review, reserve and redemption policy for DXA before any real value.
