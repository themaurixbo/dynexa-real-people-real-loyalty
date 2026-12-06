# On-chain record

Everything here is on **Ethereum Sepolia (11155111)**, a test network. The tokens
have no value. Every row was checked against the chain after the script ran (all
receipts status 1; balances read back). Run Dec 5, 2026.

Test wallet (liquidity provider and swapper): `0x7c3FafCB7Bd43817970718e8da3056D68481B9c4`

| Contract | Address |
|---|---|
| DXAToken | [`0x2Eb375527e9a4b7f503E7c28600f2E40A2E0FC50`](https://sepolia.etherscan.io/address/0x2Eb375527e9a4b7f503E7c28600f2E40A2E0FC50) |
| TestUSD (tUSD, no value, not USDC) | [`0xD915E4de0cD4c2d1B29Cbd3fe015e60Ae2A2181c`](https://sepolia.etherscan.io/address/0xD915E4de0cD4c2d1B29Cbd3fe015e60Ae2A2181c) |

Uniswap v4 pool: tUSD / DXA, fee 0.30%, tick spacing 60, no hook. Starting price
0.10 tUSD per DXA, an arbitrary test value and not an exchange rate. It sits in
Uniswap's PoolManager (`0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`).

## Deployment and liquidity

| Step | Transaction |
|---|---|
| Deploy DXAToken (cap 10,000,000) | [`0xa55eb5e5…26faea`](https://sepolia.etherscan.io/tx/0xa55eb5e568dcac3fd70d84301b5aca323d53a10ae5f7dbd8dbddad5ef726faea) |
| Deploy TestUSD | [`0x9497f0a2…fafc02`](https://sepolia.etherscan.io/tx/0x9497f0a2b29893b6eda6ac8dbffb4bd4240822c4b427544c61368cf72ffafc02) |
| Issue 105,000 DXA to the test wallet | [`0xc0e328b6…b2ca96`](https://sepolia.etherscan.io/tx/0xc0e328b636e93ebfa95907ea8903cf0beb12325d2ce134c1dd7b060eb3b2ca96) |
| Mint 10,000 tUSD to the test wallet | [`0x0171050e…36bdc4`](https://sepolia.etherscan.io/tx/0x0171050e867249b722d106214a876e7a224bf656ec20cc8daff262b76736bdc4) |
| Create the pool (fee 0.30%, spacing 60) | [`0xe3cf36ba…57b54f`](https://sepolia.etherscan.io/tx/0xe3cf36ba28fdb1953186b81f0009749594edb684c33373b64af5097bb257b54f) |
| Approve DXA to Permit2 | [`0x9defd813…dbfbc8`](https://sepolia.etherscan.io/tx/0x9defd81388936b3fdab8a239540e6cd9ef747c243a96c508ddf45f9f18dbfbc8) |
| Permit2 allowance for DXA to PositionManager | [`0x60fe099c…b5d2c4`](https://sepolia.etherscan.io/tx/0x60fe099c1f4d86ba321ff4dbdf6c9f7759b09e227fff24abac9e0bf817b5d2c4) |
| Approve tUSD to Permit2 | [`0x8bee4ae6…5b802e`](https://sepolia.etherscan.io/tx/0x8bee4ae696bfa45c1c148626f5e6b4ac91d9776d1d972850d54228ff6c5b802e) |
| Permit2 allowance for tUSD to PositionManager | [`0x544b25dc…1cdfae`](https://sepolia.etherscan.io/tx/0x544b25dcc54f0bcb20c05514407e6a3cef9fa962d7c6b80c4bc9c382c01cdfae) |
| Add full-range liquidity (99,000 DXA / 9,900 tUSD) | [`0xe78e693e…ad89c6`](https://sepolia.etherscan.io/tx/0xe78e693ec7992f9c2b3eee3e35f1b2150276daafa662920f19b2b08553ad89c6) |

## Swap

Quote from V4Quoter before sending: 474.602106 tUSD for 5,000 DXA. Minimum accepted
469.856084 (1% below the quote).

| Step | Transaction |
|---|---|
| Approve DXA to Permit2 | [`0x9f658873…c78b1c`](https://sepolia.etherscan.io/tx/0x9f658873ce315ff1c169eece274f8b93d1d1642ad568cf19da92d75eeec78b1c) |
| Permit2 allowance for DXA to Universal Router | [`0xb7286d0c…9847ba`](https://sepolia.etherscan.io/tx/0xb7286d0cfa618369688b56aab0823bdb756797db28d6d4208cd0f9e4cd9847ba) |
| Swap 5,000 DXA, minimum 469.856084 tUSD | [`0xfbcf54b9…b084a3`](https://sepolia.etherscan.io/tx/0xfbcf54b9cbd95f6444f5337b43ea5cfffd20f266f4eb2080fcd241cbd2b084a3) |

Result read back from the chain: the test wallet went from 6,000 to 1,000 DXA and
from 100 to 574.602106 tUSD, so it received exactly the quote.

## Swap through the Uniswap Trading API

Script: `packages/contracts/script/trading-api-swap.sh` (quote, Permit2 signature,
`/swap`, broadcast; test wallet only). The API chose a one-hop v4 route through the
DXA / tUSD pool above and built the call for its Universal Router 2.1.2
(`0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3`).

| Attempt | Transaction | Result |
|---|---|---|
| 5,000 DXA | [`0x43186174…da56`](https://sepolia.etherscan.io/tx/0x431861740a1ba15d53d0d32a16a6549403591354db0525fcccf21ce3d25dda56) | Reverted: the wallet held only 1,000 DXA (`TRANSFER_FROM_FAILED`) |
| 500 DXA, minimum 44.519710 tUSD | [`0x1640536e…8001`](https://sepolia.etherscan.io/tx/0x1640536e846e1e94352aa2cd25e4059bb6ebbed196f8e4e5b0b25a22f8c68001) | Success: received 44.969405 tUSD, equal to the API quote |

Read back from the chain: tUSD balance went from 574.602106 to 619.571511.

## Failed attempts

Two earlier attempts to deploy `DXAToken` ran out of gas and reverted
([first](https://sepolia.etherscan.io/tx/0x24b85ffb6f364ee16b4c356c35f033922ab081eb7aa2c18897d4b929b1bca9c9),
[second](https://sepolia.etherscan.io/tx/0x12793210ec8448d9b8a12996007a382fdde41fd528552d8abbb2de1a7a3f8df4)).
Forge estimated about 2M gas; the network needed about 10M for this contract.
The script now multiplies the estimate by 8. Nothing else was affected, and the
addresses above are from the third attempt.

## Not on chain

No Bloxchain account, ENS name or Hedera transaction exists. The payment-approval
flow in the app does not send funds. 
