import { z } from "zod";

/** Amounts travel as decimal strings and are compared as integer micro-units. */
export const amountString = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,6})?$/, "Amount must be a number like 800 or 800.50")
  .refine((v) => /[1-9]/.test(v), "Amount must be above 0");

const DECIMAL = /^\d{1,12}(\.\d{1,6})?$/;
export const limitString = z.string().regex(DECIMAL, "Limit must be a number like 0 or 5000");

/** a <= b. Malformed input passes here: its own field rule already reports it. */
export const atMost = (a: string, b: string) =>
  !DECIMAL.test(a) || !DECIMAL.test(b) || toMicro(a) <= toMicro(b);

export function toMicro(value: string): bigint {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0").slice(0, 6));
}

export function fromMicro(value: bigint): string {
  const fraction = (value % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${value / 1_000_000n}${fraction ? `.${fraction}` : ""}`;
}
