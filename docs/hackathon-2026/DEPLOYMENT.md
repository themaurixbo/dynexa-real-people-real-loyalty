# Deploying the hackathon branch

Status: **deployed on Dec 4, 2026** (migrations 0008 to 0010, API and web together). On Dec 6 the web build was redeployed with the point-of-sale screens translated to English. Steps below are kept as the release record.

This release changes who may call the API, so the API and the web app must ship
together.

## Steps

1. Back up the database.
2. Add `PLATFORM_ADMIN_EMAILS` to the server's `.env`. With it empty nobody can
   verify companies or use the kill switch.
3. `pnpm --filter @dynexa/api db:migrate` — applies `0008` (unique deposit hash),
   `0009` (accounts, append-only audit log) and `0010` (suppliers and payments).
4. Release the API and the web build.
5. Sign in as a platform admin, open Business → DYNEXA admin, then for every
   existing company: add its owner and verify it.

## What changes for existing data

- Existing companies have no members and are unverified. Until step 5, their
  campaigns reject claims and their points of sale cannot charge.
- A person's account is matched by their verified email or phone at the next
  sign-in; balances are kept.
- Wallets count only after that sign-in confirms them. Referral rewards for
  someone who has not signed in again are not paid.
- The "DYNEXA" company needs an owner before welcome gifts can be redeemed.

## Check after release

- Sign in with a real account (customer and business). This has not been done
  yet: sign-in was tested with a test key.
- Pay a POS charge and send a gift link: both now ask the wallet to sign.
