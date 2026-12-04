/** Suppliers, invoices and payment intents through the API. See harness.ts. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { addMember, call, company, type Person, sql, startStack, stopStack, unique } from "./harness.js";

before(startStack);
after(stopStack);

const SUPPLIER_WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const OTHER_WALLET = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";

/** An importer with an operator, an approver, a verified supplier and limits in USDC. */
async function importer(limits: object = { maxPerPayment: "2000", dailyLimit: "3000" }) {
  const shop = await company();
  const operator = await addMember(shop, "operator");
  const approver = await addMember(shop, "approver");
  const base = `/companies/${shop.id}`;
  const as = (who: Person) => ({
    get: (path: string) => call("GET", base + path, undefined, who.token),
    post: (path: string, body: object = {}, headers = {}) => call("POST", base + path, body, who.token, headers),
    put: (path: string, body: object) => call("PUT", base + path, body, who.token),
  });
  const owner = as(shop.owner);
  const op = as(operator);
  const ap = as(approver);

  const set = await owner.put("/policies/USDC", limits);
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const supplier = (await op.post("/suppliers", { name: unique("Pacific"), country: "Singapore" })).body;
  assert.equal(
    (await ap.post(`/suppliers/${supplier.id}/review`, { status: "verified", note: "registry checked" })).status,
    200,
  );
  const wallet = (await op.post(`/suppliers/${supplier.id}/wallets`, { address: SUPPLIER_WALLET })).body;
  const approveWallet = (id: string) =>
    ap.post(`/suppliers/${supplier.id}/wallets/${id}/approve`, { note: "confirmed by phone with the supplier" });
  assert.equal((await approveWallet(wallet.id)).status, 200);

  const invoice = async (amount: string, number = unique("INV")) => {
    const r = await op.post("/invoices", { supplierId: supplier.id, number, currency: "USDC", amount });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body as { id: string; number: string };
  };
  const draft = (invoiceId: string, key = unique("key")) =>
    op.post("/payments", { invoiceId }, { "idempotency-key": key });
  const submitted = async (amount: string) => {
    const inv = await invoice(amount);
    const intent = (await draft(inv.id)).body;
    const r = await op.post(`/payments/${intent.id}/submit`);
    return { invoice: inv, intent, result: r.body };
  };
  const invoiceStatus = async (id: string) =>
    (await sql`select status from invoices where id = ${id}`)[0].status as string;
  const paymentStatus = async (id: string) =>
    (await sql`select status from payment_intents where id = ${id}`)[0].status as string;

  return {
    shop, operator, approver, owner, op, ap, supplier, wallet, approveWallet,
    invoice, draft, submitted, invoiceStatus, paymentStatus,
  };
}

describe("suppliers and wallets", () => {
  test("whoever enters a supplier or a wallet cannot approve it", async () => {
    const c = await importer();
    const supplier = (await c.owner.post("/suppliers", { name: unique("Andes"), country: "Bolivia" })).body;
    const review = { status: "verified", note: "registry checked" };
    assert.equal((await c.owner.post(`/suppliers/${supplier.id}/review`, review)).status, 403);
    assert.equal((await c.ap.post(`/suppliers/${supplier.id}/review`, review)).status, 200);
    const wallet = (await c.owner.post(`/suppliers/${supplier.id}/wallets`, { address: OTHER_WALLET })).body;
    const path = `/suppliers/${supplier.id}/wallets/${wallet.id}/approve`;
    const note = { note: "confirmed by phone call" };
    assert.equal((await c.owner.post(path, note)).status, 403);
    assert.equal((await c.op.post(path, note)).status, 403, "operators never approve");
    assert.equal((await c.ap.post(path, {})).status, 400, "a verification note is required");
    assert.equal((await c.ap.post(path, note)).status, 200);
    assert.equal((await c.ap.post("/suppliers", { name: "x y", country: "Bolivia" })).status, 403);
  });

  test("bad addresses and other networks are refused", async () => {
    const c = await importer();
    const path = `/suppliers/${c.supplier.id}/wallets`;
    for (const body of [
      { address: "0x123" },
      { address: "0x0000000000000000000000000000000000000000" },
      { address: "0x70997970c51812dc3A010C7d01b50e0d17dc79C8" }, // broken checksum
      { address: OTHER_WALLET, chainId: 1 },
    ]) {
      assert.equal((await c.op.post(path, body)).status, 400, JSON.stringify(body));
    }
  });

  test("changing a supplier's wallet calls off payments aimed at the old one", async () => {
    const c = await importer();
    const { intent, invoice } = await c.submitted("500");
    const next = (await c.op.post(`/suppliers/${c.supplier.id}/wallets`, { address: OTHER_WALLET })).body;
    assert.equal((await c.approveWallet(next.id)).status, 200);
    assert.equal(await c.paymentStatus(intent.id), "rejected");
    assert.equal(await c.invoiceStatus(invoice.id), "open");
    const approved = await sql`select address from supplier_wallets
      where supplier_id = ${c.supplier.id} and status = 'approved'`;
    assert.deepEqual(approved.map((w) => w.address), [OTHER_WALLET]);
    assert.equal((await c.draft(invoice.id)).body.toAddress, OTHER_WALLET);
  });
});

describe("invoices", () => {
  test("one number per supplier, and only the document's fingerprint is kept", async () => {
    const c = await importer();
    const file = Buffer.from("INV-2026-001 total 2000 USDC");
    const body = {
      supplierId: c.supplier.id,
      number: "INV-2026-001",
      currency: "USDC",
      amount: "2000",
      document: { name: "invoice.txt", base64: file.toString("base64") },
    };
    const first = await c.op.post("/invoices", body);
    assert.equal(first.body.documentHash, createHash("sha256").update(file).digest("hex"));
    assert.equal((await c.op.post("/invoices", body)).status, 409);
    const [row] = await sql`select * from invoices where id = ${first.body.id}`;
    assert.ok(!JSON.stringify(row).includes(file.toString("base64")));
    for (const amount of ["0", "-5", "1e6", "2,000"]) {
      assert.equal((await c.op.post("/invoices", { ...body, number: unique("n"), amount })).status, 400);
    }
  });

  test("another company cannot invoice against, read or pay this one's records", async () => {
    const c = await importer();
    const rival = await importer();
    const mine = await c.invoice("100");
    const cross = await rival.op.post("/invoices", {
      supplierId: c.supplier.id, number: "X", currency: "USDC", amount: "1",
    });
    assert.equal(cross.status, 404);
    assert.equal((await rival.draft(mine.id)).status, 404);
    const intent = (await c.draft(mine.id)).body;
    assert.equal((await rival.ap.post(`/payments/${intent.id}/approve`)).status, 404);
    assert.equal((await call("GET", `/companies/${c.shop.id}/payments`, undefined, rival.shop.owner.token)).status, 404);
    assert.deepEqual((await rival.op.get("/payments")).body, []);
  });
});

describe("payment intents", () => {
  test("the happy path stops at approved, with a second person and a full trail", async () => {
    const c = await importer();
    const { intent, invoice, result } = await c.submitted("800");
    assert.equal(result.status, "approval_required", JSON.stringify(result));
    assert.equal(intent.toAddress, SUPPLIER_WALLET);
    assert.equal(intent.chainId, 11155111);
    assert.equal((await c.op.post(`/payments/${intent.id}/approve`)).status, 403, "operators cannot approve");
    const ok = await c.ap.post(`/payments/${intent.id}/approve`, { note: "goods received" });
    assert.equal(ok.body.status, "approved", JSON.stringify(ok.body));
    assert.equal((await c.ap.post(`/payments/${intent.id}/approve`)).status, 409);
    // nothing claims the money moved
    assert.equal(await c.invoiceStatus(invoice.id), "payment_pending");
    const trail = await sql`select action from audit_events where subject_id = ${intent.id} order by created_at`;
    assert.deepEqual(trail.map((t) => t.action).sort(), [
      "payment.approval_required", "payment.approved", "payment.drafted", "payment.submitted",
    ]);
  });

  test("preparing a payment and approving it takes two people", async () => {
    const c = await importer();
    const inv = await c.invoice("100");
    const intent = (await c.owner.post("/payments", { invoiceId: inv.id }, { "idempotency-key": unique("k") })).body;
    await c.owner.post(`/payments/${intent.id}/submit`);
    assert.equal((await c.owner.post(`/payments/${intent.id}/approve`)).status, 403);
    assert.equal((await c.ap.post(`/payments/${intent.id}/approve`)).status, 200);
  });

  test("retries are safe and an invoice cannot be paid twice", async () => {
    const c = await importer();
    const invoice = await c.invoice("100");
    const key = unique("key");
    const retries = await Promise.all([1, 2, 3, 4].map(() => c.draft(invoice.id, key)));
    assert.equal(new Set(retries.map((r) => r.body.id)).size, 1, JSON.stringify(retries.map((r) => r.body)));
    assert.equal((await c.draft(invoice.id)).status, 409);
    assert.equal((await c.draft((await c.invoice("5")).id, key)).status, 409, "key reused elsewhere");
    assert.equal((await c.op.post("/payments", { invoiceId: invoice.id })).status, 400, "key required");

    const other = await c.invoice("100");
    const rivals = await Promise.all([1, 2, 3, 4].map(() => c.draft(other.id)));
    assert.equal(rivals.filter((r) => r.status === 200).length, 1);
  });

  test("the request cannot choose the amount or the destination", async () => {
    const c = await importer();
    const invoice = await c.invoice("100");
    const r = await c.op.post(
      "/payments",
      { invoiceId: invoice.id, amount: "1999", toAddress: OTHER_WALLET },
      { "idempotency-key": unique("k") },
    );
    assert.equal(r.status, 400);
  });

  test("over the limit, an unknown currency or an unreviewed supplier is rejected", async () => {
    const c = await importer();
    const big = await c.submitted("2000.01");
    assert.equal(big.result.status, "rejected");
    assert.equal(await c.invoiceStatus(big.invoice.id), "open", "a rejected invoice can be paid again");

    const dxa = (await c.op.post("/invoices", {
      supplierId: c.supplier.id, number: unique("D"), currency: "DXA", amount: "800",
    })).body;
    const intent = (await c.draft(dxa.id)).body;
    const r = await c.op.post(`/payments/${intent.id}/submit`);
    assert.equal(r.body.status, "rejected");
    assert.match(r.body.reason, /DXA/);

    const pending = await c.submitted("10");
    await c.ap.post(`/suppliers/${c.supplier.id}/review`, { status: "rejected", note: "failed re-check" });
    assert.equal(await c.paymentStatus(pending.intent.id), "rejected");
  });

  test("the daily limit holds even when payments are submitted at once", async () => {
    const c = await importer();
    const intents = [];
    for (let i = 0; i < 6; i++) intents.push((await c.draft((await c.invoice("1000")).id)).body);
    const results = await Promise.all(intents.map((i) => c.op.post(`/payments/${i.id}/submit`)));
    assert.equal(results.filter((r) => r.body.status === "approval_required").length, 3);
    assert.equal(results.filter((r) => r.body.status === "rejected").length, 3);
  });

  test("a lowered limit blocks an approval that was waiting", async () => {
    const c = await importer();
    const { intent } = await c.submitted("800");
    await c.owner.put("/policies/USDC", { maxPerPayment: "500", dailyLimit: "3000" });
    assert.equal((await c.ap.post(`/payments/${intent.id}/approve`)).status, 409);
    assert.equal(await c.paymentStatus(intent.id), "approval_required");
  });

  test("malformed limits are refused, not crashed on", async () => {
    const c = await importer();
    for (const limits of [
      { maxPerPayment: "abc", dailyLimit: "10" },
      { maxPerPayment: "10", dailyLimit: "5" },
      { maxPerPayment: "10", dailyLimit: "20", autoApproveUpTo: "11" },
    ]) {
      assert.equal((await c.owner.put("/policies/USDC", limits)).status, 400, JSON.stringify(limits));
    }
  });

  test("small payments pass on their own only when the owner allows it", async () => {
    const c = await importer({ maxPerPayment: "2000", dailyLimit: "3000", autoApproveUpTo: "50" });
    assert.equal((await c.submitted("50")).result.status, "approved");
    assert.equal((await c.submitted("51")).result.status, "approval_required");
    const limits = { maxPerPayment: "9000", dailyLimit: "9000", autoApproveUpTo: "9000" };
    assert.equal((await c.ap.put("/policies/USDC", limits)).status, 403);
    assert.equal((await c.op.put("/policies/USDC", limits)).status, 403);
  });

  test("a lapsed payment cannot be approved and frees its invoice", async () => {
    const c = await importer();
    const { intent, invoice } = await c.submitted("100");
    await sql`update payment_intents set expires_at = now() - interval '1 minute' where id = ${intent.id}`;
    assert.equal((await c.ap.post(`/payments/${intent.id}/approve`)).status, 409);
    assert.equal(await c.paymentStatus(intent.id), "expired");
    assert.equal(await c.invoiceStatus(invoice.id), "open");
    assert.equal((await c.draft(invoice.id)).status, 200);
  });

  test("calling a payment off releases the invoice", async () => {
    const c = await importer();
    const { intent, invoice } = await c.submitted("100");
    const r = await c.ap.post(`/payments/${intent.id}/reject`, { reason: "wrong goods" });
    assert.equal(r.status, 200);
    assert.equal(await c.invoiceStatus(invoice.id), "open");
    assert.equal((await c.ap.post(`/payments/${intent.id}/approve`)).status, 409);
  });
});
