/**
 * Security regression suite. Boots the real API against a throwaway Postgres
 * database and a local anvil chain, then attacks it the way an outsider would.
 * No live network is touched.
 *
 *   createdb dynexa_test
 *   DATABASE_URL=postgresql://localhost:5432/dynexa_test pnpm --filter @dynexa/api db:migrate
 *   pnpm --filter @dynexa/contracts build
 *   pnpm --filter @dynexa/api test
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import postgres from "postgres";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  http,
  parseAbi,
  toHex,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";

const DB = process.env.TEST_DATABASE_URL ?? "postgresql://localhost:5432/dynexa_test";
if (!/_(test|audit)$/.test(DB)) throw new Error("refusing to run against a non-test database");

const ANVIL_PORT = 8599;
const API_PORT = 4599;
const RPC = `http://127.0.0.1:${ANVIL_PORT}`;
const API = `http://127.0.0.1:${API_PORT}`;
const MNEMONIC = "test test test test test test test test test test test junk";
const [deployer, victim, attacker, friend] = [0, 1, 2, 3].map((i) =>
  mnemonicToAccount(MNEMONIC, { addressIndex: i }),
);

const chain = defineChain({
  id: 31337,
  name: "anvil",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 50 });
const wallet = (account: typeof deployer) =>
  createWalletClient({ account, chain, transport: http(RPC) });
const erc20 = parseAbi([
  "function mint(address,uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
]);

const root = resolve(import.meta.dirname, "../../..");
const sql = postgres(DB, { onnotice: () => {} });
let anvil: ChildProcess;
let server: ChildProcess;
let usdc: `0x${string}`;

async function waitFor(check: () => Promise<unknown>, label: string) {
  for (let i = 0; i < 150; i++) {
    try {
      await check();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

let seq = 0;
async function business() {
  const slug = `shop-${Date.now()}-${seq++}`;
  const [b] = await sql`insert into businesses (name, slug) values (${slug}, ${slug}) returning id`;
  return b.id as string;
}

async function person(address: string, balance = "0", verified = false) {
  const contact = `u${Date.now()}-${seq++}@example.com`;
  await sql`delete from wallets where lower(address) = ${address.toLowerCase()}`;
  const [u] = await sql`
    insert into users (privy_user_id, email, dynexa_balance)
    values (${contact}, ${contact}, ${balance}) returning id`;
  await sql`
    insert into wallets (owner_type, owner_id, address, chain_id, provider)
    values ('user', ${u.id}, ${address}, 31337, 'privy')`;
  if (verified) {
    await sql`
      insert into world_verifications (user_id, action, nullifier_hash)
      values (${u.id}, 'test', ${`n-${u.id}`})`;
  }
  return { id: u.id as string, contact, address };
}

const balanceOf = async (id: string) =>
  Number((await sql`select dynexa_balance from users where id = ${id}`)[0].dynexa_balance);

async function dynexaCampaign() {
  const [c] = await sql`
    insert into campaigns (business_id, name, status, reward_type, reward_mode, reward_percentage,
      total_budget_usdc, reward_per_user_usdc, max_per_tx_usdc, max_uses_per_human, qualify_condition)
    values (${await business()}, 'cashback', 'active', 'receipt', 'dynexa', 10, 0, 0, 0, 5, 'receipt')
    returning id`;
  return c.id as string;
}

async function createCharge(amount: string) {
  const r = await call("POST", "/dynexa/charges", {
    businessId: await business(),
    amountDynexa: amount,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body as { code: string; amountDynexa: string };
}

/** Same text the API expects a payer's wallet to sign. */
async function payBody(
  signer: typeof victim,
  charge: { code: string; amountDynexa: string },
  who: { contact: string; address: string },
) {
  const signature = await signer.signMessage({
    message: `DYNEXA payment\nCharge: ${charge.code}\nAmount: ${charge.amountDynexa} DYNEXA`,
  });
  return { contact: who.contact, address: who.address, signature };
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

before(async () => {
  // A fresh anvil replays the same tx hashes, so start from empty tables.
  await sql`truncate p2p_transfers, receipts, claims, pos_charges, dynexa_ledger, campaigns,
    wallets, users, businesses cascade`;

  anvil = spawn("anvil", ["--port", String(ANVIL_PORT), "--silent"], { stdio: "ignore" });
  await waitFor(() => pub.getBlockNumber(), "anvil");

  const artifact = JSON.parse(
    readFileSync(resolve(root, "packages/contracts/out/MockUSDC.sol/MockUSDC.json"), "utf8"),
  );
  const deployHash = await wallet(deployer).deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode.object,
  });
  usdc = (await pub.waitForTransactionReceipt({ hash: deployHash })).contractAddress!;
  for (const who of [victim.address, deployer.address]) {
    const hash = await wallet(deployer).writeContract({
      address: usdc,
      abi: erc20,
      functionName: "mint",
      args: [who, 1_000_000_000n],
    });
    await pub.waitForTransactionReceipt({ hash });
  }

  server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: resolve(root, "apps/api"),
    stdio: "ignore",
    // Every variable that could reach a real service is overridden here.
    env: {
      ...process.env,
      DATABASE_URL: DB,
      API_PORT: String(API_PORT),
      ARC_RPC_URL: RPC,
      ARC_CHAIN_ID: "31337",
      ARC_USDC_ADDRESS: usdc,
      DEPLOYER_PRIVATE_KEY: toHex(deployer.getHdKey().privateKey!),
      AGENT_SIGNER: "local",
      AGENT_WALLET_ADDRESS: "",
      VERIFIER_WALLET_ADDRESS: "",
      FACTORY_ADDRESS: "",
      GIFT_TOKEN_ADDRESS: "",
      OPENAI_API_KEY: "",
      PRIVY_APP_ID: "",
      PRIVY_APP_SECRET: "",
      WORLD_DEV_BYPASS: "0",
    },
  });
  await waitFor(() => fetch(`${API}/admin/kill-switch`), "api");
});

after(async () => {
  server?.kill();
  anvil?.kill();
  await sql.end();
});

describe("DYNEXA points", () => {
  test("a charge with a negative amount cannot be created", async () => {
    const r = await call("POST", "/dynexa/charges", {
      businessId: await business(),
      amountDynexa: "-1000000",
    });
    assert.equal(r.status, 400);
  });

  test("the rightful owner can pay once", async () => {
    const me = await person(victim.address, "25");
    const charge = await createCharge("10");
    const r = await call("POST", `/dynexa/charges/${charge.code}/pay`, await payBody(victim, charge, me));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await balanceOf(me.id), 15);
  });

  test("knowing someone's email is not enough to spend their points", async () => {
    const me = await person(victim.address, "50");
    const charge = await createCharge("50");
    const r = await call(
      "POST",
      `/dynexa/charges/${charge.code}/pay`,
      await payBody(attacker, charge, { contact: me.contact, address: attacker.address }),
    );
    assert.notEqual(r.status, 200);
    assert.equal(await balanceOf(me.id), 50);
  });

  test("concurrent payments cannot overdraw a balance", async () => {
    const me = await person(victim.address, "10");
    const charges = await Promise.all(Array.from({ length: 12 }, () => createCharge("10")));
    const requests = await Promise.all(
      charges.map(async (c) => ({ path: `/dynexa/charges/${c.code}/pay`, body: await payBody(victim, c, me) })),
    );
    const results = await Promise.all(requests.map((r) => call("POST", r.path, r.body)));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(await balanceOf(me.id), 0);
  });
});

describe("claims", () => {
  const claim = (campaignId: string, me: { contact: string; address: string }, extra: object) =>
    call("POST", "/claims", {
      campaignId,
      contact: me.contact,
      customerAddress: me.address,
      receiptRef: `r-${Date.now()}-${seq++}`,
      invoiceAmountBs: "100",
      ...extra,
    });

  test("text alone is not proof of purchase", async () => {
    const me = await person(victim.address, "0", true);
    const r = await claim(await dynexaCampaign(), me, { evidenceText: "hello" });
    assert.notEqual(r.body.status, "paid");
    assert.equal(await balanceOf(me.id), 0);
  });

  test("the same photo cannot be rewarded twice", async () => {
    const me = await person(victim.address, "0", true);
    const campaign = await dynexaCampaign();
    const photo = `data:image/jpeg;base64,${Buffer.from(`receipt-${Date.now()}`).toString("base64")}`;
    const first = await claim(campaign, me, { evidenceUrl: photo });
    assert.equal(first.body.status, "paid", JSON.stringify(first.body));
    const second = await claim(campaign, me, { evidenceUrl: photo });
    assert.notEqual(second.body.status, "paid");
    assert.equal(await balanceOf(me.id), 10);
  });
});

describe("gift links (USDC escrow)", () => {
  const link = async (signer: typeof victim, from: string, hash: string, units = "5") =>
    call("POST", "/transfers", {
      fromAddress: from,
      amountUsdc: units,
      fromTxHash: hash,
      signature: await depositSignature(signer, hash),
    });

  test("someone else's deposit cannot be turned into your own link", async () => {
    const hash = await deposit(victim, 5_000_000n);
    const r = await link(attacker, victim.address, hash);
    assert.notEqual(r.status, 200);
  });

  test("one deposit yields one link, even under concurrency", async () => {
    const hash = await deposit(victim, 5_000_000n);
    await Promise.all([1, 2, 3, 4].map(() => link(victim, victim.address, hash)));
    const rows = await sql`select code from p2p_transfers where from_tx_hash = ${hash}`;
    assert.equal(rows.length, 1);
  });

  test("a link pays out once, even under concurrency", async () => {
    const hash = await deposit(victim, 5_000_000n);
    const created = await link(victim, victim.address, hash);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const beforeBalance = await usdcOf(friend.address);
    await Promise.all(
      [1, 2, 3, 4].map(() =>
        call("POST", `/transfers/${created.body.code}/claim`, { address: friend.address }),
      ),
    );
    assert.equal((await usdcOf(friend.address)) - beforeBalance, 5_000_000n);
  });
});

// Business and admin endpoints have no authentication yet. These stay as
// visible, failing TODOs until company accounts land.
describe("business endpoints", () => {
  test("the kill switch requires an authenticated admin", { todo: "company auth" }, async () => {
    const r = await call("POST", "/admin/kill-switch", { paused: false });
    assert.equal(r.status, 401);
  });

  test("gift redemption codes are not readable by strangers", { todo: "user auth" }, async () => {
    const r = await call("GET", `/gifts?address=${victim.address}`);
    assert.equal(r.status, 401);
  });
});
