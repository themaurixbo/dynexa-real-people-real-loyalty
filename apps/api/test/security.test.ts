/** Security regression suite: attacks the running API the way an outsider would. See harness.ts. */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { encodeFunctionData } from "viem";
import {
  attacker,
  call,
  company,
  deployer,
  dynexaCampaign,
  erc20,
  friend,
  type Person,
  pub,
  signIn,
  sql,
  startStack,
  stopStack,
  usdc,
  victim,
  wallet,
} from "./harness.js";

let seq = 0;
const balanceOf = async (id: string) =>
  Number((await sql`select dynexa_balance from users where id = ${id}`)[0].dynexa_balance);

const person = (address: string, balance = "0", human = false) => signIn({ address, balance, human });

async function createCharge(amount: string) {
  const shop = await company({ verified: true });
  const r = await call("POST", "/dynexa/charges", { businessId: shop.id, amountDynexa: amount }, shop.owner.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body as { code: string; amountDynexa: string };
}

/** Same text the API expects a payer's wallet to sign. */
async function payBody(signer: typeof victim, charge: { code: string; amountDynexa: string }, address: string) {
  const signature = await signer.signMessage({
    message: `DYNEXA payment\nCharge: ${charge.code}\nAmount: ${charge.amountDynexa} DYNEXA`,
  });
  return { address, signature };
}

const depositSignature = (signer: typeof victim, txHash: string) =>
  signer.signMessage({ message: `DYNEXA gift link\nDeposit: ${txHash}\nFor: anyone with the link` });

async function deposit(from: typeof victim, units: bigint) {
  const hash = await wallet(from).sendTransaction({
    to: usdc,
    data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [deployer.address, units] }),
  });
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}

const usdcOf = (a: `0x${string}`) =>
  pub.readContract({ address: usdc, abi: erc20, functionName: "balanceOf", args: [a] });

before(startStack);
after(stopStack);

describe("DYNEXA points", () => {
  test("a charge with a negative amount cannot be created", async () => {
    const shop = await company({ verified: true });
    const r = await call("POST", "/dynexa/charges", { businessId: shop.id, amountDynexa: "-1000000" }, shop.owner.token);
    assert.equal(r.status, 400);
  });

  test("the rightful owner can pay once", async () => {
    const me = await person(victim.address, "25");
    const charge = await createCharge("10");
    const r = await call("POST", `/dynexa/charges/${charge.code}/pay`, await payBody(victim, charge, me.address), me.token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await balanceOf(me.id), 15);
  });

  test("a stranger cannot spend someone else's points", async () => {
    const me = await person(victim.address, "50");
    const thief = await person(attacker.address);
    const charge = await createCharge("50");
    const path = `/dynexa/charges/${charge.code}/pay`;
    // no session
    assert.equal((await call("POST", path, await payBody(victim, charge, me.address))).status, 401);
    // own session, someone else's wallet
    assert.equal((await call("POST", path, await payBody(attacker, charge, me.address), thief.token)).status, 403);
    // own session and wallet, no balance
    assert.equal((await call("POST", path, await payBody(attacker, charge, thief.address), thief.token)).status, 400);
    assert.equal(await balanceOf(me.id), 50);
  });

  test("a stolen session alone cannot spend: the wallet must sign", async () => {
    const me = await person(victim.address, "50");
    const charge = await createCharge("50");
    const r = await call("POST", `/dynexa/charges/${charge.code}/pay`, await payBody(attacker, charge, me.address), me.token);
    assert.equal(r.status, 401);
    assert.equal(await balanceOf(me.id), 50);
  });

  test("concurrent payments cannot overdraw a balance", async () => {
    const me = await person(victim.address, "10");
    const charges = [];
    for (let i = 0; i < 12; i++) charges.push(await createCharge("10"));
    const requests = await Promise.all(
      charges.map(async (c) => ({ path: `/dynexa/charges/${c.code}/pay`, body: await payBody(victim, c, me.address) })),
    );
    const results = await Promise.all(requests.map((r) => call("POST", r.path, r.body, me.token)));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(await balanceOf(me.id), 0);
  });
});

describe("claims", () => {
  const claim = (campaignId: string, me: Person, extra: object) =>
    call(
      "POST",
      "/claims",
      { campaignId, customerAddress: me.address, receiptRef: `r-${Date.now()}-${seq++}`, invoiceAmountBs: "100", ...extra },
      me.token,
    );
  const cashback = async () => dynexaCampaign((await company({ verified: true })).id);

  test("text alone is not proof of purchase", async () => {
    const me = await person(victim.address, "0", true);
    const r = await claim(await cashback(), me, { evidenceText: "hello" });
    assert.notEqual(r.body.status, "paid");
    assert.equal(await balanceOf(me.id), 0);
  });

  test("the same photo cannot be rewarded twice", async () => {
    const me = await person(victim.address, "0", true);
    const campaign = await cashback();
    const photo = `data:image/jpeg;base64,${Buffer.from(`receipt-${Date.now()}`).toString("base64")}`;
    const first = await claim(campaign, me, { evidenceUrl: photo });
    assert.equal(first.body.status, "paid", JSON.stringify(first.body));
    const second = await claim(campaign, me, { evidenceUrl: photo });
    assert.notEqual(second.body.status, "paid");
    assert.equal(await balanceOf(me.id), 10);
  });
});

describe("unverified companies", () => {
  test("their campaigns pay nothing", async () => {
    const me = await person(victim.address, "0", true);
    const campaign = await dynexaCampaign((await company()).id);
    const photo = `data:image/jpeg;base64,${Buffer.from(`unverified-${Date.now()}`).toString("base64")}`;
    const r = await call(
      "POST",
      "/claims",
      { campaignId: campaign, receiptRef: "x", invoiceAmountBs: "100", evidenceUrl: photo },
      me.token,
    );
    assert.equal(r.body.status, "rejected", JSON.stringify(r.body));
    assert.equal(await balanceOf(me.id), 0);
  });
});

describe("gift links (USDC escrow)", () => {
  const link = (me: Person, signature: string, hash: string) =>
    call("POST", "/transfers", { fromAddress: me.address, amountUsdc: "5", fromTxHash: hash, signature }, me.token);

  test("someone else's deposit cannot be turned into your own link", async () => {
    const owner = await person(victim.address);
    const thief = await person(attacker.address);
    const hash = await deposit(victim, 5_000_000n);
    // claiming to be the depositor
    const asVictim = await call(
      "POST",
      "/transfers",
      { fromAddress: owner.address, amountUsdc: "5", fromTxHash: hash, signature: await depositSignature(attacker, hash) },
      thief.token,
    );
    assert.equal(asVictim.status, 403);
    // claiming the deposit as one's own
    const asSelf = await link(thief, await depositSignature(attacker, hash), hash);
    assert.equal(asSelf.status, 400);
  });

  test("one deposit yields one link, even under concurrency", async () => {
    const me = await person(victim.address);
    const hash = await deposit(victim, 5_000_000n);
    const signature = await depositSignature(victim, hash);
    await Promise.all([1, 2, 3, 4].map(() => link(me, signature, hash)));
    const rows = await sql`select code from p2p_transfers where from_tx_hash = ${hash}`;
    assert.equal(rows.length, 1);
  });

  test("a link pays out once, even under concurrency", async () => {
    const me = await person(victim.address);
    const pal = await person(friend.address);
    const hash = await deposit(victim, 5_000_000n);
    const created = await link(me, await depositSignature(victim, hash), hash);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const beforeBalance = await usdcOf(friend.address);
    await Promise.all(
      [1, 2, 3, 4].map(() => call("POST", `/transfers/${created.body.code}/claim`, { address: pal.address }, pal.token)),
    );
    assert.equal((await usdcOf(friend.address)) - beforeBalance, 5_000_000n);
  });
});
