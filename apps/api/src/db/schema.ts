import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * DYNEXA schema. Covers spec §10. USDC amounts are stored as numeric(20, 6)
 * strings — the on-chain source of truth is the contract; these rows are the
 * audit trail.
 */

const id = () => uuid("id").defaultRandom().primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const usdc = (name: string) => numeric(name, { precision: 20, scale: 6 });

export const memberRole = pgEnum("member_role", ["owner", "admin", "operator", "approver"]);
export const walletOwner = pgEnum("wallet_owner", ["user", "business", "campaign_agent"]);
export const campaignStatus = pgEnum("campaign_status", [
  "draft",
  "active",
  "paused",
  "closed",
]);
export const rewardType = pgEnum("reward_type", ["receipt", "selfie", "referral"]);
export const campaignCategory = pgEnum("campaign_category", ["shopping", "food", "events"]);
export const rewardMode = pgEnum("reward_mode", ["usdc", "gift", "dynexa"]);
export const claimStatus = pgEnum("claim_status", [
  "pending",
  "approved",
  "rejected",
  "paid",
  "failed",
]);
export const txStatus = pgEnum("tx_status", ["pending", "confirmed", "failed"]);
export const txKind = pgEnum("tx_kind", ["fund", "payout", "mint", "redeem", "close"]);
export const giftStatus = pgEnum("gift_status", ["minted", "redeemed", "expired"]);
export const redemptionStatus = pgEnum("redemption_status", ["success", "rejected"]);

// --- identity ---

export const businesses = pgTable("businesses", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  walletAddress: text("wallet_address"),
  privyWalletId: text("privy_wallet_id"),
  country: text("country"),
  taxId: text("tax_id"),
  // Set by a platform admin. Until then the company cannot spend platform funds
  // or issue DYNEXA points.
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  // Whoever creates a supplier wallet or a payment cannot also approve it.
  requireSecondPerson: boolean("require_second_person").notNull().default(true),
  createdAt: createdAt(),
});

export const users = pgTable("users", {
  id: id(),
  // Legacy key: the contact (email/phone) the account was first created with.
  privyUserId: text("privy_user_id").notNull().unique(),
  // The Privy DID from a verified access token. Only this proves identity.
  authId: text("auth_id").unique(),
  email: text("email"),
  // DYNEXA points: an off-chain loyalty balance, separate from real USDC.
  // Earned from percentage-reward campaigns, spent at a POS "Cobrar" charge.
  dynexaBalance: numeric("dynexa_balance", { precision: 20, scale: 2 }).notNull().default("0"),
  createdAt: createdAt(),
});

export const businessMembers = pgTable(
  "business_members",
  {
    id: id(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: memberRole("role").notNull().default("operator"),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.businessId, t.userId)],
);

export const wallets = pgTable(
  "wallets",
  {
    id: id(),
    ownerType: walletOwner("owner_type").notNull(),
    ownerId: uuid("owner_id").notNull(),
    address: text("address").notNull(),
    chainId: bigint("chain_id", { mode: "number" }).notNull(),
    provider: text("provider").notNull().default("privy"),
    // Set when Privy reports the wallet as linked to the signed-in user.
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.address, t.chainId), index("wallets_owner_idx").on(t.ownerType, t.ownerId)],
);

/** Membership offered to an email that has not signed in yet. */
export const memberInvites = pgTable(
  "member_invites",
  {
    id: id(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    email: text("email").notNull(),
    role: memberRole("role").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.businessId, t.email)],
);

// --- campaigns ---

export const campaigns = pgTable("campaigns", {
  id: id(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  description: text("description"),
  status: campaignStatus("status").notNull().default("draft"),
  rewardType: rewardType("reward_type").notNull().default("receipt"),
  rewardMode: rewardMode("reward_mode").notNull().default("usdc"),
  category: campaignCategory("category").notNull().default("shopping"),
  referenceImages: jsonb("reference_images").$type<string[]>().default([]),
  giftTransferable: boolean("gift_transferable").notNull().default(false),
  // rewardMode "dynexa" only: reward = invoice total (Bs) * this% — no on-chain
  // treasury, points are credited straight to the user's off-chain balance.
  rewardPercentage: numeric("reward_percentage", { precision: 5, scale: 2 }),
  treasuryAddress: text("treasury_address"),
  agentSignerAddress: text("agent_signer_address"),
  totalBudgetUsdc: usdc("total_budget_usdc").notNull(),
  rewardPerUserUsdc: usdc("reward_per_user_usdc").notNull(),
  maxPerTxUsdc: usdc("max_per_tx_usdc").notNull(),
  requiresApprovalAboveUsdc: usdc("requires_approval_above_usdc"),
  maxUsesPerHuman: bigint("max_uses_per_human", { mode: "number" }).notNull().default(1),
  maxParticipants: bigint("max_participants", { mode: "number" }),
  giftTokenId: bigint("gift_token_id", { mode: "number" }),
  qualifyCondition: text("qualify_condition"),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// --- verification & proof of purchase ---

export const worldVerifications = pgTable(
  "world_verifications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    action: text("action").notNull(),
    nullifierHash: text("nullifier_hash").notNull(),
    credentialType: text("credential_type"),
    verifiedAt: createdAt(),
  },
  (t) => [unique("world_action_nullifier_uq").on(t.action, t.nullifierHash)],
);

export const receipts = pgTable(
  "receipts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    merchant: text("merchant"),
    amount: numeric("amount", { precision: 20, scale: 2 }),
    currency: text("currency"),
    category: text("category"),
    externalRef: text("external_ref"),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }),
    receiptHash: text("receipt_hash").notNull().unique(),
    extracted: jsonb("extracted"),
    createdAt: createdAt(),
  },
  (t) => [index("receipts_user_campaign_idx").on(t.userId, t.campaignId)],
);

// --- claim pipeline ---

export const claims = pgTable(
  "claims",
  {
    id: id(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    receiptId: uuid("receipt_id").references(() => receipts.id),
    worldVerificationId: uuid("world_verification_id").references(() => worldVerifications.id),
    status: claimStatus("status").notNull().default("pending"),
    rejectionReason: text("rejection_reason"),
    cashAmountUsdc: usdc("cash_amount_usdc"),
    giftTokenId: bigint("gift_token_id", { mode: "number" }),
    onchainClaimId: text("onchain_claim_id"),
    // rewardMode "dynexa" only
    invoiceAmountBs: numeric("invoice_amount_bs", { precision: 20, scale: 2 }),
    dynexaAmount: numeric("dynexa_amount", { precision: 20, scale: 2 }),
    referredByLinkId: uuid("referred_by_link_id"),
    createdAt: createdAt(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("claims_campaign_user_idx").on(t.campaignId, t.userId)],
);

// --- referrals ---

/** A referrer's shareable link for one campaign. Referred + referrer both get paid on a valid claim. */
export const referralLinks = pgTable("referral_links", {
  id: id(),
  campaignId: uuid("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  referrerUserId: uuid("referrer_user_id")
    .notNull()
    .references(() => users.id),
  code: text("code").notNull().unique(),
  createdAt: createdAt(),
});

export const aiDecisions = pgTable("ai_decisions", {
  id: id(),
  claimId: uuid("claim_id")
    .notNull()
    .references(() => claims.id),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  provider: text("provider").notNull(),
  input: jsonb("input").notNull(),
  output: jsonb("output").notNull(),
  eligible: boolean("eligible").notNull(),
  proposedAmountUsdc: usdc("proposed_amount_usdc"),
  riskScore: numeric("risk_score", { precision: 5, scale: 4 }),
  reasonCodes: text("reason_codes").array(),
  humanExplanation: text("human_explanation"),
  fallbackUsed: boolean("fallback_used").notNull().default(false),
  createdAt: createdAt(),
});

export const policyResults = pgTable("policy_results", {
  id: id(),
  claimId: uuid("claim_id")
    .notNull()
    .references(() => claims.id),
  passed: boolean("passed").notNull(),
  checks: jsonb("checks").notNull(),
  failureReason: text("failure_reason"),
  createdAt: createdAt(),
});

// --- money & tokens ---

export const blockchainTransactions = pgTable("blockchain_transactions", {
  id: id(),
  chainId: bigint("chain_id", { mode: "number" }).notNull(),
  hash: text("hash").notNull().unique(),
  kind: txKind("kind").notNull(),
  status: txStatus("status").notNull().default("pending"),
  fromAddress: text("from_address"),
  toAddress: text("to_address"),
  blockNumber: bigint("block_number", { mode: "number" }),
  raw: jsonb("raw"),
  createdAt: createdAt(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
});

export const payouts = pgTable("payouts", {
  id: id(),
  claimId: uuid("claim_id")
    .notNull()
    .references(() => claims.id),
  campaignId: uuid("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  toAddress: text("to_address").notNull(),
  amountUsdc: usdc("amount_usdc").notNull(),
  txId: uuid("tx_id").references(() => blockchainTransactions.id),
  status: txStatus("status").notNull().default("pending"),
  createdAt: createdAt(),
});

export const giftTokenIssuances = pgTable("gift_token_issuances", {
  id: id(),
  claimId: uuid("claim_id")
    .notNull()
    .references(() => claims.id),
  campaignId: uuid("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  tokenId: bigint("token_id", { mode: "number" }).notNull(),
  toAddress: text("to_address").notNull(),
  metadataUri: text("metadata_uri"),
  redemptionCode: text("redemption_code").unique(),
  txId: uuid("tx_id").references(() => blockchainTransactions.id),
  status: giftStatus("status").notNull().default("minted"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const redemptions = pgTable("redemptions", {
  id: id(),
  issuanceId: uuid("issuance_id")
    .notNull()
    .references(() => giftTokenIssuances.id),
  operatorUserId: uuid("operator_user_id").references(() => users.id),
  code: text("code").notNull(),
  status: redemptionStatus("status").notNull(),
  reason: text("reason"),
  txId: uuid("tx_id").references(() => blockchainTransactions.id),
  createdAt: createdAt(),
});

// --- peer-to-peer USDC gift links ---

export const p2pTransferStatus = pgEnum("p2p_transfer_status", [
  "pending",
  "claimed",
  "canceled",
]);
export const p2pTransferKind = pgEnum("p2p_transfer_kind", ["usdc", "gift"]);

/**
 * A customer sends USDC — or one of their own GiftTokens — to the DYNEXA
 * escrow wallet, gets a share link (e.g. WhatsApp), and a friend claims it
 * into their own wallet, created on the spot if they don't have one. Escrow
 * is the deployer/business key, same one that manages campaign treasuries.
 */
export const p2pTransfers = pgTable("p2p_transfers", {
  id: id(),
  code: text("code").notNull().unique(),
  kind: p2pTransferKind("kind").notNull().default("usdc"),
  fromUserId: uuid("from_user_id").references(() => users.id),
  fromAddress: text("from_address").notNull(),
  toUserId: uuid("to_user_id").references(() => users.id),
  toAddress: text("to_address"),
  toContact: text("to_contact"),
  amountUsdc: usdc("amount_usdc"),
  giftTokenId: bigint("gift_token_id", { mode: "number" }),
  giftIssuanceId: uuid("gift_issuance_id"),
  note: text("note"),
  status: p2pTransferStatus("status").notNull().default("pending"),
  fromTxHash: text("from_tx_hash").notNull().unique(),
  toTxHash: text("to_tx_hash"),
  createdAt: createdAt(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
});

// --- DYNEXA points (off-chain loyalty balance) ---

export const dynexaLedgerReason = pgEnum("dynexa_ledger_reason", ["claim_reward", "pos_redeem"]);
export const posChargeStatus = pgEnum("pos_charge_status", ["pending", "paid", "canceled"]);

/** One row per balance movement — the audit trail behind `users.dynexaBalance`. */
export const dynexaLedger = pgTable("dynexa_ledger", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  delta: numeric("delta", { precision: 20, scale: 2 }).notNull(),
  reason: dynexaLedgerReason("reason").notNull(),
  claimId: uuid("claim_id"),
  chargeId: uuid("charge_id"),
  createdAt: createdAt(),
});

/**
 * A business "Cobrar" request: pick an amount in DYNEXA, get a one-time QR.
 * The customer scans it in-app, confirms, and the amount moves off their
 * dynexaBalance — no chain involved, it's a closed-loop points spend.
 */
export const posCharges = pgTable("pos_charges", {
  id: id(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  code: text("code").notNull().unique(),
  amountDynexa: numeric("amount_dynexa", { precision: 20, scale: 2 }).notNull(),
  status: posChargeStatus("status").notNull().default("pending"),
  payerUserId: uuid("payer_user_id").references(() => users.id),
  createdAt: createdAt(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
});

// --- B2B: suppliers, invoices, payment intents ---

export const stableCurrency = pgEnum("b2b_currency", ["USDC", "DXA"]);
export const kybStatus = pgEnum("kyb_status", ["unverified", "verified", "rejected"]);
export const supplierWalletStatus = pgEnum("supplier_wallet_status", ["proposed", "approved", "revoked"]);
export const invoiceStatus = pgEnum("invoice_status", ["open", "payment_pending", "paid", "canceled"]);
export const paymentStatus = pgEnum("payment_status", [
  "draft",
  "submitted",
  "approval_required",
  "approved",
  "executing",
  "confirmed",
  "reconciled",
  "rejected",
  "failed",
  "expired",
]);
export const approvalDecision = pgEnum("approval_decision", ["approve", "reject"]);

const businessRef = () =>
  uuid("business_id")
    .notNull()
    .references(() => businesses.id);
const userRef = (name: string) => uuid(name).references(() => users.id);

/** A company's limits per currency. A currency with no row cannot be paid. */
export const treasuryPolicies = pgTable(
  "treasury_policies",
  {
    id: id(),
    businessId: businessRef(),
    currency: stableCurrency("currency").notNull(),
    maxPerPayment: usdc("max_per_payment").notNull(),
    dailyLimit: usdc("daily_limit").notNull(),
    autoApproveUpTo: usdc("auto_approve_up_to").notNull().default("0"),
    updatedBy: userRef("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.businessId, t.currency)],
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    businessId: businessRef(),
    name: text("name").notNull(),
    country: text("country").notNull(),
    taxId: text("tax_id"),
    // The company's own review of the supplier, not a regulatory certification.
    kyb: kybStatus("kyb").notNull().default("unverified"),
    kybNote: text("kyb_note"),
    kybBy: userRef("kyb_by"),
    createdBy: userRef("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.businessId, t.name)],
);

export const supplierWallets = pgTable(
  "supplier_wallets",
  {
    id: id(),
    businessId: businessRef(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    address: text("address").notNull(),
    chainId: bigint("chain_id", { mode: "number" }).notNull(),
    status: supplierWalletStatus("status").notNull().default("proposed"),
    addedBy: userRef("added_by").notNull(),
    decidedBy: userRef("decided_by"),
    // how the address was confirmed with the supplier
    verificationNote: text("verification_note"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("supplier_wallet_one_approved")
      .on(t.supplierId, t.chainId)
      .where(sql`${t.status} = 'approved'`),
  ],
);

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    businessId: businessRef(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    number: text("number").notNull(),
    currency: stableCurrency("currency").notNull(),
    amount: usdc("amount").notNull(),
    // Free text from outside the company: data to display, never instructions.
    description: text("description"),
    dueDate: date("due_date"),
    // sha-256 of the supporting document; the document itself is not stored
    documentHash: text("document_hash"),
    documentName: text("document_name"),
    status: invoiceStatus("status").notNull().default("open"),
    createdBy: userRef("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.supplierId, t.number), index("invoices_business_idx").on(t.businessId)],
);

export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: id(),
    businessId: businessRef(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    supplierWalletId: uuid("supplier_wallet_id")
      .notNull()
      .references(() => supplierWallets.id),
    // frozen at creation: what the approver sees is what may be paid
    toAddress: text("to_address").notNull(),
    chainId: bigint("chain_id", { mode: "number" }).notNull(),
    currency: stableCurrency("currency").notNull(),
    amount: usdc("amount").notNull(),
    status: paymentStatus("status").notNull().default("draft"),
    idempotencyKey: text("idempotency_key").notNull(),
    checks: jsonb("checks").$type<{ code: string; ok: boolean; detail: string }[]>(),
    statusReason: text("status_reason"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdBy: userRef("created_by").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.businessId, t.idempotencyKey),
    // an invoice has at most one payment that is still alive or already paid it
    uniqueIndex("payment_one_live_per_invoice")
      .on(t.invoiceId)
      .where(sql`${t.status} not in ('rejected', 'failed', 'expired')`),
  ],
);

export const paymentApprovals = pgTable(
  "payment_approvals",
  {
    id: id(),
    intentId: uuid("intent_id")
      .notNull()
      .references(() => paymentIntents.id),
    userId: userRef("user_id").notNull(),
    decision: approvalDecision("decision").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.intentId, t.userId)],
);

/** Single row, id "global". Kill switch stops every automatic payout platform-wide. */
export const platformSettings = pgTable("platform_settings", {
  id: text("id").primaryKey().default("global"),
  paused: boolean("paused").notNull().default(false),
});

// --- audit & idempotency ---

export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    businessId: uuid("business_id"),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    subjectType: text("subject_type"),
    subjectId: text("subject_id"),
    data: jsonb("data"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_subject_idx").on(t.subjectType, t.subjectId)],
);

export const idempotencyKeys = pgTable("idempotency_keys", {
  key: text("key").primaryKey(),
  scope: text("scope").notNull(),
  response: jsonb("response"),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).default(
    sql`now() + interval '24 hours'`,
  ),
});

// --- relations (query convenience only) ---

export const businessRelations = relations(businesses, ({ many }) => ({
  members: many(businessMembers),
  campaigns: many(campaigns),
}));

export const campaignRelations = relations(campaigns, ({ one, many }) => ({
  business: one(businesses, {
    fields: [campaigns.businessId],
    references: [businesses.id],
  }),
  claims: many(claims),
}));

export const claimRelations = relations(claims, ({ one, many }) => ({
  campaign: one(campaigns, { fields: [claims.campaignId], references: [campaigns.id] }),
  user: one(users, { fields: [claims.userId], references: [users.id] }),
  receipt: one(receipts, { fields: [claims.receiptId], references: [receipts.id] }),
  aiDecisions: many(aiDecisions),
  policyResults: many(policyResults),
  payouts: many(payouts),
}));
