import { getAccessToken } from "@privy-io/react-auth";

const BASE =
  process.env.NEXT_PUBLIC_API_URL ??
  (typeof window !== "undefined" && window.location.hostname === "realloyalty.dynexa.us"
    ? "https://apirealloyalty.dynexa.us"
    : "http://localhost:4000");

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  // A POST/PATCH with no body but a JSON content-type header is invalid JSON
  // as far as the server's concerned ("") — default to an empty object.
  const needsBody = init?.method && init.method !== "GET" && init.body === undefined;
  // The API takes identity from this token only.
  const token = typeof window !== "undefined" ? await getAccessToken().catch(() => null) : null;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    body: needsBody ? "{}" : init?.body,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `${res.status}`);
  return body as T;
}

export interface Campaign {
  id: string;
  businessId: string;
  name: string;
  category: "shopping" | "food" | "events";
  rewardMode: "usdc" | "gift" | "dynexa";
  rewardType: "receipt" | "selfie" | "referral";
  status: string;
  treasuryAddress: string | null;
  rewardPercentage: string | null;
  rewardPerUserUsdc: string;
  totalBudgetUsdc: string;
  maxPerTxUsdc: string;
  maxUsesPerHuman: number;
  maxParticipants: number | null;
  requiresApprovalAboveUsdc: string | null;
  qualifyCondition: string | null;
  startsAt: string | null;
  endsAt: string | null;
  referenceImages: string[];
  giftTransferable: boolean;
  onchainBalance?: string;
}

export interface Claim {
  id: string;
  campaignId: string;
  userId: string;
  status: "pending" | "approved" | "rejected" | "paid" | "failed";
  rejectionReason: string | null;
  cashAmountUsdc: string | null;
  invoiceAmountBs?: string | null;
  dynexaAmount?: string | null;
  createdAt: string;
  decidedAt: string | null;
  txHash?: string;
}

export interface ClaimResult {
  claimId: string;
  status: "paid" | "rejected" | "needs_approval";
  reason: string;
  reasonCodes: string[];
  amountUsdc?: string;
  dynexaAmount?: string;
  giftTokenId?: number | null;
  txHash?: string;
}

export interface ActivityItem {
  id: string;
  type:
    | "usdc_won"
    | "gift_won"
    | "gift_redeemed"
    | "usdc_sent"
    | "usdc_received"
    | "gift_sent"
    | "gift_received"
    | "dynexa_won"
    | "dynexa_spent";
  label: string;
  amountUsdc?: string;
  amountDynexa?: string;
  txHash?: string;
  at: string;
}

export interface TransferInfo {
  code: string;
  amountUsdc: string;
  note?: string | null;
  status: "pending" | "claimed" | "canceled";
}

export type Role = "owner" | "admin" | "operator" | "approver";

export interface Company {
  id: string;
  name: string;
  slug: string;
  role: Role;
  verified: boolean;
  requireSecondPerson: boolean;
}

export interface Me {
  userId: string;
  email: string | null;
  isPlatformAdmin: boolean;
  companies: Company[];
}

export interface Team {
  members: { userId: string; email: string | null; role: Role }[];
  invites: { id: string; email: string; role: Role }[];
}

export interface AdminCompany {
  id: string;
  name: string;
  country: string | null;
  taxId: string | null;
  verified: boolean;
}

export type Currency = "USDC" | "DXA";

export interface SupplierWallet {
  id: string;
  address: string;
  chainId: number;
  status: "proposed" | "approved" | "revoked";
  verificationNote: string | null;
}

export interface Supplier {
  id: string;
  name: string;
  country: string;
  taxId: string | null;
  kyb: "unverified" | "verified" | "rejected";
  kybNote: string | null;
  wallets: SupplierWallet[];
}

export interface Invoice {
  id: string;
  supplierId: string;
  supplierName: string;
  number: string;
  currency: Currency;
  amount: string;
  description: string | null;
  dueDate: string | null;
  documentHash: string | null;
  documentName: string | null;
  status: "open" | "payment_pending" | "paid" | "canceled";
}

export interface Payment {
  id: string;
  invoiceNumber: string;
  supplierName: string;
  currency: Currency;
  amount: string;
  toAddress: string;
  chainId: number;
  status: string;
  statusReason: string | null;
  checks: { code: string; ok: boolean; detail: string }[] | null;
  expiresAt: string;
}

export interface Policy {
  currency: Currency;
  maxPerPayment: string;
  dailyLimit: string;
  autoApproveUpTo: string;
}

const post = <T = unknown>(path: string, body: object = {}, headers?: Record<string, string>) =>
  req<T>(path, { method: "POST", body: JSON.stringify(body), headers });

export const b2b = {
  suppliers: (c: string) => req<Supplier[]>(`/companies/${c}/suppliers`),
  createSupplier: (c: string, body: { name: string; country: string; taxId?: string }) =>
    post(`/companies/${c}/suppliers`, body),
  reviewSupplier: (c: string, s: string, status: "verified" | "rejected", note: string) =>
    post(`/companies/${c}/suppliers/${s}/review`, { status, note }),
  addWallet: (c: string, s: string, address: string) =>
    post(`/companies/${c}/suppliers/${s}/wallets`, { address }),
  decideWallet: (c: string, s: string, w: string, decision: "approve" | "revoke", note?: string) =>
    post(`/companies/${c}/suppliers/${s}/wallets/${w}/${decision}`, { note }),
  invoices: (c: string) => req<Invoice[]>(`/companies/${c}/invoices`),
  createInvoice: (c: string, body: Record<string, unknown>) => post(`/companies/${c}/invoices`, body),
  cancelInvoice: (c: string, i: string) => post(`/companies/${c}/invoices/${i}/cancel`),
  policies: (c: string) => req<Policy[]>(`/companies/${c}/policies`),
  setPolicy: (c: string, currency: Currency, limits: Omit<Policy, "currency">) =>
    req(`/companies/${c}/policies/${currency}`, { method: "PUT", body: JSON.stringify(limits) }),
  payments: (c: string) => req<Payment[]>(`/companies/${c}/payments`),
  draftPayment: (c: string, invoiceId: string, key: string) =>
    post<{ id: string; status: string }>(`/companies/${c}/payments`, { invoiceId }, { "idempotency-key": key }),
  paymentAction: (c: string, p: string, action: "submit" | "approve" | "reject") =>
    post<{ status: string; reason?: string }>(`/companies/${c}/payments/${p}/${action}`),
};

export const api = {
  health: () => req<{ ok: boolean; agent: string; escrow: string; giftToken: string | null }>("/health"),
  campaigns: () => req<Campaign[]>("/campaigns"),
  me: () => req<Me>("/me"),
  createCompany: (body: { name: string; country?: string; taxId?: string }) =>
    req<{ id: string; name: string }>("/companies", { method: "POST", body: JSON.stringify(body) }),
  team: (companyId: string) => req<Team>(`/companies/${companyId}/members`),
  addMember: (companyId: string, email: string, role: Role) =>
    req<{ status: "added" | "invited" }>(`/companies/${companyId}/members`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    }),
  removeMember: (companyId: string, userId: string) =>
    req(`/companies/${companyId}/members/${userId}`, { method: "DELETE", body: "{}" }),
  removeInvite: (companyId: string, inviteId: string) =>
    req(`/companies/${companyId}/invites/${inviteId}`, { method: "DELETE", body: "{}" }),
  setSecondPerson: (companyId: string, requireSecondPerson: boolean) =>
    req(`/companies/${companyId}`, { method: "PATCH", body: JSON.stringify({ requireSecondPerson }) }),
  adminCompanies: () => req<AdminCompany[]>("/admin/companies"),
  verifyCompany: (companyId: string, verified: boolean) =>
    req(`/admin/companies/${companyId}/verify`, { method: "POST", body: JSON.stringify({ verified }) }),
  assignOwner: (companyId: string, email: string) =>
    req(`/admin/companies/${companyId}/members`, {
      method: "POST",
      body: JSON.stringify({ email, role: "owner" }),
    }),
  createCampaign: (body: Record<string, unknown>) =>
    req<{ campaign: Campaign; treasury: string; txHash: string }>("/campaigns", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  fund: (id: string, amountUsdc: string) =>
    req<{ txHash: string; balance: string }>(`/campaigns/${id}/fund`, {
      method: "POST",
      body: JSON.stringify({ amountUsdc }),
    }),
  pause: (id: string, paused: boolean) =>
    req<{ txHash: string }>(`/campaigns/${id}/pause`, {
      method: "POST",
      body: JSON.stringify({ paused }),
    }),
  close: (id: string) => req<{ txHash: string }>(`/campaigns/${id}/close`, { method: "POST" }),
  editCampaign: (id: string, body: Record<string, unknown>) =>
    req<Campaign>(`/campaigns/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  referralLink: (campaignId: string, address: string) =>
    req<{ code: string }>(`/campaigns/${campaignId}/referral-link`, {
      method: "POST",
      body: JSON.stringify({ address }),
    }),
  referralLinkInfo: (code: string) =>
    req<{ code: string; campaignId: string; campaignName: string }>(`/referral-links/${code}`),
  claim: (body: Record<string, unknown>) =>
    req<ClaimResult>("/claims", { method: "POST", body: JSON.stringify(body) }),
  claims: (businessId: string, status?: string) => {
    const q = new URLSearchParams({ businessId });
    if (status) q.set("status", status);
    return req<Claim[]>(`/claims?${q}`);
  },
  approveClaim: (id: string) => req<{ status: string; txHash: string }>(`/claims/${id}/approve`, { method: "POST" }),
  rejectClaim: (id: string, reason?: string) =>
    req<{ status: string; reason: string }>(`/claims/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  killSwitch: () => req<{ paused: boolean }>("/admin/kill-switch"),
  setKillSwitch: (paused: boolean) =>
    req<{ paused: boolean }>("/admin/kill-switch", { method: "POST", body: JSON.stringify({ paused }) }),
  redeem: (code: string) =>
    req<{ status: string; reason?: string; txHash?: string }>("/redeem", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  gifts: () =>
    req<
      {
        id: string;
        tokenId: number;
        code: string;
        status: string;
        campaignId: string;
        campaignName: string;
        transferable: boolean;
      }[]
    >("/gifts"),
  welcome: (address: string) =>
    req<{
      granted?: boolean;
      alreadyGranted?: boolean;
      needsVerification?: boolean;
      tokenId?: number;
      code?: string;
      txHash?: string;
    }>("/welcome", { method: "POST", body: JSON.stringify({ address }) }),
  worldSession: () =>
    req<{
      appId: string;
      action: string;
      environment: string;
      rpContext: {
        rp_id: string;
        nonce: string;
        created_at: number;
        expires_at: number;
        signature: string;
      };
    }>("/world/session"),
  worldStatus: () => req<{ verified: boolean }>("/world/status"),
  worldVerify: (address: string, proof: unknown) =>
    req<{ verified: boolean; error?: string }>("/world/verify", {
      method: "POST",
      body: JSON.stringify({ address, proof }),
    }),
  createTransfer: (body: {
    fromAddress: string;
    toContact?: string;
    amountUsdc: string;
    fromTxHash: string;
    signature: string;
    note?: string;
  }) =>
    req<{ code: string; amountUsdc: string; autoDelivered?: { toAddress: string; txHash: string } }>(
      "/transfers",
      { method: "POST", body: JSON.stringify(body) },
    ),
  getTransfer: (code: string) => req<TransferInfo>(`/transfers/${code}`),
  claimTransfer: (code: string, address: string) =>
    req<{ status: string; amountUsdc: string; txHash: string }>(`/transfers/${code}/claim`, {
      method: "POST",
      body: JSON.stringify({ address }),
    }),
  createGiftTransfer: (body: {
    issuanceId: string;
    fromAddress: string;
    fromTxHash: string;
    signature: string;
    toContact?: string;
    note?: string;
  }) =>
    req<{ code: string; autoDelivered?: { toAddress: string; txHash: string } }>("/gift-transfers", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getGiftTransfer: (code: string) =>
    req<{ code: string; note?: string; status: string; campaignName: string }>(`/gift-transfers/${code}`),
  claimGiftTransfer: (code: string, address: string) =>
    req<{ status: string; txHash: string }>(`/gift-transfers/${code}/claim`, {
      method: "POST",
      body: JSON.stringify({ address }),
    }),
  activity: () => req<ActivityItem[]>("/activity"),
  dynexaBalance: () => req<{ balance: string }>("/dynexa/balance"),
  createDynexaCharge: (businessId: string, amountDynexa: string) =>
    req<{ code: string; amountDynexa: string; businessName: string }>("/dynexa/charges", {
      method: "POST",
      body: JSON.stringify({ businessId, amountDynexa }),
    }),
  getDynexaCharge: (code: string) =>
    req<{ code: string; amountDynexa: string; status: string; businessName: string }>(
      `/dynexa/charges/${code}`,
    ),
  payDynexaCharge: (code: string, address: string, signature: string) =>
    req<{ status: string; amountDynexa: string }>(`/dynexa/charges/${code}/pay`, {
      method: "POST",
      body: JSON.stringify({ address, signature }),
    }),
};

export const explorerTx = (hash: string) => `https://explorer.testnet.arc.io/tx/${hash}`;
