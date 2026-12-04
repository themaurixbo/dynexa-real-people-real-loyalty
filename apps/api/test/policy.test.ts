/** The payment rules on their own: no database, no chain. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fromMicro, toMicro } from "../src/payments/money.js";
import { evaluatePayment, type PaymentFacts } from "../src/payments/policy.js";

const facts: PaymentFacts = {
  amount: "800",
  currency: "USDC",
  chainId: 11155111,
  allowedChainId: 11155111,
  supplierVerified: true,
  walletApproved: true,
  walletMatches: true,
  policy: { maxPerPayment: "2000", dailyLimit: "3000", autoApproveUpTo: "0" },
  committedToday: "0",
};
const verdict = (over: Partial<PaymentFacts>) => evaluatePayment({ ...facts, ...over });
const failing = (over: Partial<PaymentFacts>) => verdict(over).checks.filter((c) => !c.ok).map((c) => c.code);

describe("payment policy", () => {
  test("asks for approval unless automatic approval covers the amount", () => {
    assert.equal(verdict({}).outcome, "approval_required");
    const auto = { maxPerPayment: "2000", dailyLimit: "3000", autoApproveUpTo: "800" };
    assert.equal(verdict({ policy: auto }).outcome, "approved");
    assert.equal(verdict({ policy: auto, amount: "800.000001" }).outcome, "approval_required");
  });

  test("limits are inclusive and exact to the last unit", () => {
    assert.equal(verdict({ amount: "2000" }).outcome, "approval_required");
    assert.deepEqual(failing({ amount: "2000.000001" }), ["WITHIN_PAYMENT_LIMIT"]);
    assert.equal(verdict({ committedToday: "2200" }).outcome, "approval_required");
    assert.deepEqual(failing({ committedToday: "2200.000001" }), ["WITHIN_DAILY_LIMIT"]);
  });

  test("refuses anything it cannot vouch for", () => {
    assert.deepEqual(failing({ chainId: 1 }), ["CHAIN_ALLOWED"]);
    assert.deepEqual(failing({ supplierVerified: false }), ["SUPPLIER_VERIFIED"]);
    assert.deepEqual(failing({ walletApproved: false }), ["WALLET_APPROVED"]);
    assert.deepEqual(failing({ walletMatches: false }), ["WALLET_UNCHANGED"]);
    assert.deepEqual(failing({ policy: null }), ["CURRENCY_ALLOWED"]);
    assert.equal(verdict({ policy: null }).outcome, "rejected");
  });

  test("amounts convert without floating point", () => {
    assert.equal(toMicro("0.1") + toMicro("0.2"), toMicro("0.3"));
    assert.equal(fromMicro(toMicro("999999999999.999999")), "999999999999.999999");
    assert.equal(fromMicro(toMicro("800.000000")), "800");
  });
});
