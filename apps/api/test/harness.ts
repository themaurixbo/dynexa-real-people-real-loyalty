/**
 * Boots the real API against a throwaway Postgres database and a local anvil
 * chain. No live service is contacted: Privy is replaced by a loopback server
 * that serves the accounts the tests create, and access tokens are signed with a
 * key generated for the run, which the API verifies exactly as it verifies
 * Privy's.
 *
 *   createdb dynexa_test
 *   DATABASE_URL=postgresql://localhost:5432/dynexa_test pnpm --filter @dynexa/api db:migrate
 *   pnpm --filter @dynexa/contracts build
 *   pnpm --filter @dynexa/api test
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import postgres from "postgres";
import { createPublicClient, createWalletClient, defineChain, http, parseAbi, toHex } from "viem";
import { mnemonicToAccount } from "viem/accounts";

const DB = process.env.TEST_DATABASE_URL ?? "postgresql://localhost:5432/dynexa_test";
if (!/_(test|audit)$/.test(DB)) throw new Error("refusing to run against a non-test database");

const ANVIL_PORT = 8599;
const API_PORT = 4599;
const RPC = `http://127.0.0.1:${ANVIL_PORT}`;
const API = `http://127.0.0.1:${API_PORT}`;
const APP_ID = "dynexa-test-app";
export const ADMIN_EMAIL = "admin@dynexa.test";

const MNEMONIC = "test test test test test test test test test test test junk";
export const [deployer, victim, attacker, friend] = [0, 1, 2, 3].map((i) =>
  mnemonicToAccount(MNEMONIC, { addressIndex: i }),
);

const chain = defineChain({
  id: 31337,
  name: "anvil",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
export const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 50 });
export const wallet = (account: typeof deployer) =>
  createWalletClient({ account, chain, transport: http(RPC) });
export const erc20 = parseAbi([
  "function mint(address,uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
]);

const root = resolve(import.meta.dirname, "../../..");
export const sql = postgres(DB, { onnotice: () => {} });
export let usdc: `0x${string}`;
let anvil: ChildProcess;
let server: ChildProcess;
let privy: Server;

const keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
const accounts = new Map<string, object[]>();

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");

export function accessToken(
  did: string,
  overrides: Record<string, unknown> = {},
  key = keys.privateKey,
) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "ES256", typ: "JWT" })}.${b64({
    iss: "privy.io",
    aud: APP_ID,
    sub: did,
    sid: randomUUID(),
    iat: now,
    exp: now + 600,
    ...overrides,
  })}`;
  const signature = createSign("SHA256").update(body).sign({ key, dsaEncoding: "ieee-p1363" });
  return `${body}.${signature.toString("base64url")}`;
}

export async function call(method: string, path: string, body?: unknown, token?: string, headers = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

let seq = 0;
export const unique = (prefix: string) => `${prefix}-${Date.now()}-${seq++}`;

export interface Person {
  id: string;
  did: string;
  email: string;
  address: string;
  token: string;
}

/** An account as Privy would report it. Nothing exists in DYNEXA until it signs in. */
export function privyAccount(opts: { email?: string; address?: string } = {}) {
  const did = `did:privy:${unique("u")}`;
  const email = opts.email ?? `${unique("u")}@example.com`;
  const linked: object[] = [{ type: "email", address: email }];
  if (opts.address) {
    linked.push({ type: "wallet", address: opts.address, chain_type: "ethereum", wallet_client_type: "privy" });
  }
  accounts.set(did, linked);
  return { did, email, token: accessToken(did) };
}

export async function signIn(
  opts: { email?: string; address?: string; balance?: string; human?: boolean } = {},
): Promise<Person> {
  const account = privyAccount(opts);
  const me = await call("GET", "/me", undefined, account.token);
  assert.equal(me.status, 200, JSON.stringify(me.body));
  const id = me.body.userId as string;
  if (opts.balance) await sql`update users set dynexa_balance = ${opts.balance} where id = ${id}`;
  if (opts.human) {
    await sql`insert into world_verifications (user_id, action, nullifier_hash)
      values (${id}, 'test', ${`n-${id}`})`;
  }
  return { id, address: opts.address ?? "", ...account };
}

/** A company with its owner signed in. */
export async function company(opts: { verified?: boolean } = {}) {
  const owner = await signIn();
  const created = await call("POST", "/companies", { name: unique("Shop") }, owner.token);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const id = created.body.id as string;
  if (opts.verified) await sql`update businesses set verified_at = now() where id = ${id}`;
  return { id, owner, name: created.body.name as string };
}

export async function addMember(c: { id: string; owner: Person }, role: string) {
  const person = await signIn();
  const r = await call("POST", `/companies/${c.id}/members`, { email: person.email, role }, c.owner.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return person;
}

export async function dynexaCampaign(businessId: string) {
  const [c] = await sql`
    insert into campaigns (business_id, name, status, reward_type, reward_mode, reward_percentage,
      total_budget_usdc, reward_per_user_usdc, max_per_tx_usdc, max_uses_per_human, qualify_condition)
    values (${businessId}, 'cashback', 'active', 'receipt', 'dynexa', 10, 0, 0, 0, 5, 'receipt')
    returning id`;
  return c.id as string;
}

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

export async function startStack() {
  // A fresh anvil replays the same tx hashes, so start from empty tables.
  await sql`truncate payment_approvals, payment_intents, invoices, supplier_wallets, suppliers,
    treasury_policies, member_invites, audit_events, p2p_transfers, receipts, claims, pos_charges, dynexa_ledger,
    campaigns, wallets, users, businesses, platform_settings cascade`;

  privy = createServer((req, res) => {
    const did = decodeURIComponent((req.url ?? "").replace("/api/v1/users/", ""));
    const linked = accounts.get(did);
    res.writeHead(linked ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(linked ? { id: did, created_at: 1, linked_accounts: linked } : { error: "no" }));
  });
  await new Promise<void>((r) => privy.listen(0, "127.0.0.1", r));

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
    stdio: process.env.TEST_API_LOG ? "inherit" : "ignore",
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
      PRIVY_APP_ID: APP_ID,
      PRIVY_APP_SECRET: "test-secret",
      PRIVY_AUTHORIZATION_KEY: "",
      PRIVY_BUSINESS_POLICY_ID: "",
      PRIVY_API_URL: `http://127.0.0.1:${(privy.address() as AddressInfo).port}`,
      PRIVY_VERIFICATION_KEY: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
      PLATFORM_ADMIN_EMAILS: ADMIN_EMAIL,
      PAYMENT_CHAIN_ID: "11155111",
      WORLD_DEV_BYPASS: "0",
    },
  });
  await waitFor(() => fetch(`${API}/health`), "api");
}

export async function stopStack() {
  server?.kill();
  anvil?.kill();
  privy?.close();
  privy?.closeAllConnections();
  await sql.end();
}
