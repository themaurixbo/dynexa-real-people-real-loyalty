import { publicClient } from "./chain.js";

/**
 * Anything that moves a user's value needs a signature from the wallet that owns
 * it — an email or an address in the request body proves nothing. The web app
 * builds the same strings (apps/web/lib/signatures.ts).
 */
export const payMessage = (code: string, amountDynexa: string) =>
  `DYNEXA payment\nCharge: ${code}\nAmount: ${amountDynexa} DYNEXA`;

export const depositMessage = (txHash: string, toContact?: string) =>
  `DYNEXA gift link\nDeposit: ${txHash}\nFor: ${toContact || "anyone with the link"}`;

export async function signedBy(address: string, message: string, signature: string) {
  try {
    // handles both EOAs and ERC-1271 smart accounts
    return await publicClient.verifyMessage({
      address: address as `0x${string}`,
      message,
      signature: signature as `0x${string}`,
    });
  } catch {
    return false;
  }
}
