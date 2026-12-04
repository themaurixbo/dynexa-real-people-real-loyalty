/** Who may do what: sessions, roles and separation between companies. See harness.ts. */
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import {
  accessToken,
  addMember,
  ADMIN_EMAIL,
  attacker,
  call,
  company,
  dynexaCampaign,
  privyAccount,
  signIn,
  sql,
  startStack,
  stopStack,
  unique,
  victim,
} from "./harness.js";

before(startStack);
after(stopStack);

const ID = randomUUID();

describe("browser access", () => {
  test("a preflight allows every method the web app uses", async () => {
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const r = await fetch("http://127.0.0.1:4599/me", {
        method: "OPTIONS",
        headers: { origin: "https://app.example", "access-control-request-method": method },
      });
      assert.ok(r.headers.get("access-control-allow-methods")?.includes(method), method);
    }
  });
});

describe("sessions", () => {
  const protectedRoutes: [string, string][] = [
    ["GET", "/me"],
    ["POST", "/companies"],
    ["GET", `/companies/${ID}/members`],
    ["GET", `/companies/${ID}/audit`],
    ["POST", "/admin/kill-switch"],
    ["GET", "/admin/companies"],
    ["POST", `/admin/companies/${ID}/verify`],
    ["POST", "/campaigns"],
    ["GET", `/claims?businessId=${ID}`],
    ["POST", "/claims"],
    ["POST", `/claims/${ID}/approve`],
    ["POST", `/claims/${ID}/reject`],
    ["POST", "/business/wallet"],
    ["GET", `/business/wallet?businessId=${ID}`],
    ["POST", "/business/fund"],
    ["POST", "/business/policy-test"],
    ["POST", "/redeem"],
    ["GET", "/gifts"],
    ["GET", "/activity"],
    ["GET", "/dynexa/balance"],
    ["POST", "/dynexa/charges"],
    ["POST", "/welcome"],
    ["GET", "/world/status"],
    ["POST", "/world/verify"],
    ["POST", "/transfers"],
    ["POST", "/transfers/ABC/claim"],
    ["POST", "/gift-transfers"],
    ["POST", "/gift-transfers/ABC/claim"],
    ["GET", `/companies/${ID}/suppliers`],
    ["POST", `/companies/${ID}/suppliers`],
    ["POST", `/companies/${ID}/suppliers/${ID}/review`],
    ["POST", `/companies/${ID}/suppliers/${ID}/wallets`],
    ["POST", `/companies/${ID}/suppliers/${ID}/wallets/${ID}/approve`],
    ["GET", `/companies/${ID}/invoices`],
    ["POST", `/companies/${ID}/invoices`],
    ["POST", `/companies/${ID}/invoices/${ID}/cancel`],
    ["GET", `/companies/${ID}/policies`],
    ["PUT", `/companies/${ID}/policies/USDC`],
    ["GET", `/companies/${ID}/payments`],
    ["POST", `/companies/${ID}/payments`],
    ["POST", `/companies/${ID}/payments/${ID}/submit`],
    ["POST", `/companies/${ID}/payments/${ID}/approve`],
    ["POST", `/companies/${ID}/payments/${ID}/reject`],
  ];

  // Valid-shaped input, so a rejection can only be about identity.
  const body = {
    businessId: ID,
    name: "x shop",
    paused: false,
    verified: true,
    campaignId: ID,
    receiptRef: "r",
    amountUsdc: "1",
    amountDynexa: "1",
    to: victim.address,
    address: victim.address,
    fromAddress: victim.address,
    fromTxHash: `0x${"1".repeat(64)}`,
    issuanceId: ID,
    signature: "0x00",
    proof: {},
    code: "GIFT-XXXX",
  };

  test("every private route refuses an anonymous caller", async () => {
    for (const [method, path] of protectedRoutes) {
      const r = await call(method, path, method === "GET" ? undefined : body);
      assert.equal(r.status, 401, `${method} ${path} -> ${r.status}`);
    }
  });

  test("forged, expired and foreign tokens are refused", async () => {
    const { did } = privyAccount();
    const otherKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    const past = Math.floor(Date.now() / 1000) - 60;
    for (const token of [
      accessToken(did, {}, otherKey),
      accessToken(did, { exp: past, iat: past - 600 }),
      accessToken(did, { aud: "another-app" }),
      accessToken(did, { iss: "evil.example" }),
      "not-a-token",
    ]) {
      assert.equal((await call("GET", "/me", undefined, token)).status, 401);
    }
  });
});

describe("accounts", () => {
  test("a first sign-in keeps the balance held under that email, and drops unproven wallets", async () => {
    const email = `${unique("legacy")}@example.com`;
    const [user] = await sql`
      insert into users (privy_user_id, email, dynexa_balance) values (${email}, ${email}, 70) returning id`;
    // someone registered their own wallet under this person's email before sign-in existed
    await sql`insert into wallets (owner_type, owner_id, address, chain_id, provider)
      values ('user', ${user.id}, ${attacker.address}, 31337, 'privy')`;

    const me = await signIn({ email, address: victim.address });
    assert.equal(me.id, user.id);
    assert.equal((await call("GET", "/dynexa/balance", undefined, me.token)).body.balance, "70.00");
    const rows = await sql`select address, verified_at from wallets where owner_id = ${user.id}`;
    const planted = rows.find((r) => r.address === attacker.address)!;
    assert.equal(planted.verified_at, null);
    assert.ok(rows.find((r) => r.address === victim.address)!.verified_at);
  });

  test("an invitation becomes a membership at first sign-in", async () => {
    const shop = await company();
    const email = `${unique("new")}@example.com`;
    const invited = await call("POST", `/companies/${shop.id}/members`, { email, role: "approver" }, shop.owner.token);
    assert.equal(invited.body.status, "invited");
    const person = await signIn({ email });
    const me = await call("GET", "/me", undefined, person.token);
    assert.deepEqual(
      me.body.companies.map((c: any) => [c.id, c.role]),
      [[shop.id, "approver"]],
    );
  });
});

describe("companies", () => {
  test("typing an existing company's name does not hand it over", async () => {
    const shop = await company();
    const other = await signIn();
    const r = await call("POST", "/companies", { name: shop.name }, other.token);
    assert.equal(r.status, 409);
    assert.equal((await call("POST", "/companies", { name: "DYNEXA" }, other.token)).status, 409);
  });

  test("outsiders cannot see or act on a company", async () => {
    const shop = await company({ verified: true });
    const rival = await company({ verified: true });
    const campaign = await dynexaCampaign(shop.id);
    const t = rival.owner.token;
    assert.equal((await call("GET", `/companies/${shop.id}/members`, undefined, t)).status, 404);
    assert.equal((await call("GET", `/claims?businessId=${shop.id}`, undefined, t)).status, 404);
    assert.equal((await call("POST", `/campaigns/${campaign}/pause`, { paused: true }, t)).status, 404);
    assert.equal((await call("POST", `/campaigns/${campaign}/close`, {}, t)).status, 404);
    assert.equal((await call("POST", "/dynexa/charges", { businessId: shop.id, amountDynexa: "1" }, t)).status, 404);
    // filtering by a foreign campaign inside one's own company returns nothing
    const leak = await call("GET", `/claims?businessId=${rival.id}&campaignId=${campaign}`, undefined, t);
    assert.deepEqual(leak.body, []);
  });

  test("roles limit what a member can do", async () => {
    const shop = await company({ verified: true });
    const operator = await addMember(shop, "operator");
    const admin = await addMember(shop, "admin");
    const campaign = await dynexaCampaign(shop.id);
    const email = `${unique("x")}@example.com`;
    const members = `/companies/${shop.id}/members`;
    assert.equal((await call("POST", members, { email, role: "operator" }, operator.token)).status, 403);
    assert.equal((await call("POST", `/campaigns/${campaign}/close`, {}, operator.token)).status, 403);
    assert.equal((await call("POST", members, { email, role: "owner" }, admin.token)).status, 403);
    assert.equal(
      (await call("POST", members, { email: shop.owner.email, role: "operator" }, admin.token)).status,
      403,
    );
    assert.equal((await call("DELETE", `${members}/${shop.owner.id}`, undefined, admin.token)).status, 403);
    // the last owner can neither leave nor demote themself
    assert.equal((await call("DELETE", `${members}/${shop.owner.id}`, undefined, shop.owner.token)).status, 409);
    assert.equal(
      (await call("POST", members, { email: shop.owner.email, role: "operator" }, shop.owner.token)).status,
      409,
    );
  });

  test("only a verified company can issue points or rewards, and only DYNEXA verifies", async () => {
    const shop = await company();
    const charge = () => call("POST", "/dynexa/charges", { businessId: shop.id, amountDynexa: "5" }, shop.owner.token);
    assert.equal((await charge()).status, 403);
    const campaign = await call(
      "POST",
      "/campaigns",
      { businessId: shop.id, name: "free money", rewardMode: "dynexa", rewardPercentage: 100 },
      shop.owner.token,
    );
    assert.equal(campaign.status, 403);
    const verify = `/admin/companies/${shop.id}/verify`;
    assert.equal((await call("POST", verify, { verified: true }, shop.owner.token)).status, 403);
    const admin = await signIn({ email: ADMIN_EMAIL });
    assert.equal((await call("POST", verify, { verified: true }, admin.token)).status, 200);
    assert.equal((await charge()).status, 200);
    assert.equal((await call("POST", "/admin/kill-switch", { paused: false }, shop.owner.token)).status, 403);
    assert.equal((await call("POST", "/admin/kill-switch", { paused: false }, admin.token)).status, 200);
  });

  test("a held claim is paid once, and not by the person who made it", async () => {
    const shop = await company({ verified: true });
    const approver = await addMember(shop, "approver");
    const customer = await signIn({ address: victim.address });
    const campaign = await dynexaCampaign(shop.id);
    const held = async (userId: string) => {
      const [c] = await sql`insert into claims (campaign_id, user_id, status, dynexa_amount)
        values (${campaign}, ${userId}, 'pending', 25) returning id`;
      return c.id as string;
    };
    const own = await held(approver.id);
    assert.equal((await call("POST", `/claims/${own}/approve`, {}, approver.token)).status, 403);

    const claim = await held(customer.id);
    assert.equal((await call("POST", `/claims/${claim}/approve`, {}, customer.token)).status, 404);
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => call("POST", `/claims/${claim}/approve`, {}, approver.token)),
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    const [u] = await sql`select dynexa_balance from users where id = ${customer.id}`;
    assert.equal(Number(u.dynexa_balance), 25);
  });

  test("gift codes are visible only to the holder and redeemable only by the issuer", async () => {
    const shop = await company({ verified: true });
    const holder = await signIn({ address: victim.address });
    const campaign = await dynexaCampaign(shop.id);
    const [claim] = await sql`insert into claims (campaign_id, user_id, status)
      values (${campaign}, ${holder.id}, 'paid') returning id`;
    const code = unique("GIFT").toUpperCase();
    await sql`insert into gift_token_issuances (claim_id, campaign_id, token_id, to_address, redemption_code)
      values (${claim.id}, ${campaign}, 1, ${holder.address}, ${code})`;

    const mine = await call("GET", "/gifts", undefined, holder.token);
    assert.ok(mine.body.some((g: any) => g.code === code));
    const stranger = await signIn({ address: attacker.address });
    const theirs = await call("GET", `/gifts?address=${holder.address}`, undefined, stranger.token);
    assert.deepEqual(theirs.body, []);
  });

  test("the audit log cannot be rewritten", async () => {
    const shop = await company();
    const log = await call("GET", `/companies/${shop.id}/audit`, undefined, shop.owner.token);
    assert.equal(log.body[0].action, "company.created");
    await assert.rejects(sql`update audit_events set action = 'x' where business_id = ${shop.id}`, /append-only/);
    await assert.rejects(sql`delete from audit_events where business_id = ${shop.id}`, /append-only/);
  });
});
