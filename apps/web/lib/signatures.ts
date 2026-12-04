// The exact strings the API expects a wallet to sign before it moves value.
// Keep in sync with apps/api/src/lib/signatures.ts.
export const payMessage = (code: string, amountDynexa: string) =>
  `DYNEXA payment\nCharge: ${code}\nAmount: ${amountDynexa} DYNEXA`;

export const depositMessage = (txHash: string, toContact?: string) =>
  `DYNEXA gift link\nDeposit: ${txHash}\nFor: ${toContact || "anyone with the link"}`;
