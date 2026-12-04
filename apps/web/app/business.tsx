"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { api, type Campaign, type Claim, type Company, type Me } from "../lib/api";
import { AdminPanel, CreateCompany, TeamPanel } from "./company";
import { InvoicesPanel, PaymentsPanel, SuppliersPanel } from "./payments";
import { fileToDataUrl } from "../lib/image";
import { Card, Logo, TxLink } from "./ui";
import { TrackLoader, type TrackStep } from "./loader";

const CATEGORIES = ["shopping", "food", "events"] as const;
const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  shopping: "Shopping",
  food: "Food",
  events: "Events",
};

export function BusinessApp() {
  const { ready, authenticated, login } = usePrivy();
  if (!ready) return <p style={{ color: "var(--muted)" }}>Loading…</p>;
  if (!authenticated) {
    return (
      <Card style={{ maxWidth: 420 }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>Company sign-in</div>
        <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 14, lineHeight: 1.5 }}>
          Campaigns, point of sale, suppliers and payments belong to your company. Sign in to open it.
        </p>
        <button className="btn-primary" onClick={login}>
          Continue with email or phone
        </button>
      </Card>
    );
  }
  return <Dashboard />;
}

const TABS = {
  campaigns: "Campaigns",
  create: "New campaign",
  approvals: "Approvals",
  history: "History",
  pos: "POS",
  suppliers: "Suppliers",
  invoices: "Invoices",
  payments: "Payments",
  team: "Team",
  admin: "DYNEXA admin",
} as const;
type Tab = keyof typeof TABS;

function Dashboard() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [killSwitch, setKillSwitchOn] = useState(false);
  const [tab, setTab] = useState<Tab>("campaigns");

  const loadMe = useCallback(async () => {
    try {
      setMe(await api.me());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  const refresh = useCallback(() => {
    api.campaigns().then(setCampaigns).catch(() => {});
    api.killSwitch().then((r) => setKillSwitchOn(r.paused)).catch(() => {});
  }, []);
  useEffect(() => {
    setCompanyId(localStorage.getItem("dynexa_company"));
    loadMe();
    refresh();
  }, [loadMe, refresh]);

  const company: Company | undefined =
    me?.companies.find((c) => c.id === companyId) ?? me?.companies[0];
  const mine = useMemo(() => campaigns.filter((c) => c.businessId === company?.id), [campaigns, company?.id]);
  const mineIds = useMemo(() => mine.map((c) => c.id), [mine]);

  function choose(id: string) {
    setCompanyId(id);
    localStorage.setItem("dynexa_company", id);
  }

  async function toggleKillSwitch() {
    try {
      setKillSwitchOn((await api.setKillSwitch(!killSwitch)).paused);
    } catch (e) {
      alert((e as Error).message);
    }
  }

  if (!me) {
    return error ? (
      <p style={{ color: "#ff8a8a" }}>
        {error}{" "}
        <button className="btn-ghost" onClick={loadMe}>
          Retry
        </button>
      </p>
    ) : (
      <p style={{ color: "var(--muted)" }}>Loading your companies…</p>
    );
  }

  const tabs = (Object.keys(TABS) as Tab[]).filter((t) => t !== "admin" || me.isPlatformAdmin);

  if (!company || adding) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <CreateCompany
          onCancel={company ? () => setAdding(false) : undefined}
          onCreated={async (id) => {
            choose(id);
            setAdding(false);
            await loadMe();
          }}
        />
        {me.isPlatformAdmin && <AdminPanel onChange={loadMe} />}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div className="label">Company</div>
        <select
          className="field"
          style={{ maxWidth: 240 }}
          value={company.id}
          onChange={(e) => choose(e.target.value)}
        >
          {me.companies.map((c) => (
            <option key={c.id} value={c.id} style={{ background: "#1c1b22" }}>
              {c.name}
            </option>
          ))}
        </select>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>
          {company.role} · {company.verified ? "verified" : "not verified"}
        </span>
        <button className="btn-ghost" onClick={() => setAdding(true)}>
          + New company
        </button>
        {me.isPlatformAdmin && (
          <button
            className="btn-ghost"
            style={{
              marginLeft: "auto",
              color: killSwitch ? "#ff8a8a" : "var(--muted)",
              borderColor: killSwitch ? "rgba(255,138,138,0.4)" : undefined,
            }}
            onClick={toggleKillSwitch}
          >
            {killSwitch ? "⛔ All payouts paused — resume" : "Kill switch: pause all payouts"}
          </button>
        )}
      </div>

      {!company.verified && (
        <p style={{ fontSize: 12.5, color: "var(--gold)", lineHeight: 1.5, margin: 0 }}>
          Waiting for DYNEXA verification. Campaigns, rewards and point of sale unlock afterwards.
        </p>
      )}

      <div className="mode-switch" style={{ alignSelf: "flex-start", flexWrap: "wrap", borderRadius: 20 }}>
        {tabs.map((t) => (
          <button key={t} className={`mode-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
            {TABS[t]}
          </button>
        ))}
      </div>

      {/* keyed so switching company never shows the previous one's data */}
      <div key={company.id}>
        {tab === "campaigns" && <CampaignList campaigns={mine} onChange={refresh} />}
        {tab === "create" && (
          <CreateCampaign
            company={company}
            onCreated={() => {
              refresh();
              setTab("campaigns");
            }}
          />
        )}
        {tab === "approvals" && <Approvals company={company} campaigns={mine} onChange={refresh} />}
        {tab === "history" && <History company={company} campaignIds={mineIds} campaigns={mine} />}
        {tab === "pos" && <Pos businessId={company.id} businessName={company.name} />}
        {tab === "suppliers" && <SuppliersPanel company={company} />}
        {tab === "invoices" && <InvoicesPanel company={company} onPay={() => setTab("payments")} />}
        {tab === "payments" && <PaymentsPanel company={company} />}
        {tab === "team" && <TeamPanel company={company} onChange={loadMe} />}
        {tab === "admin" && me.isPlatformAdmin && <AdminPanel onChange={loadMe} />}
      </div>
    </div>
  );
}

function CampaignList({ campaigns, onChange }: { campaigns: Campaign[]; onChange: () => void }) {
  const [editing, setEditing] = useState<Campaign | null>(null);
  return (
    <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))" }}>
      {campaigns.length === 0 && (
        <p style={{ color: "var(--muted)" }}>No campaigns yet for this business.</p>
      )}
      {campaigns.map((c) => {
        const noFunds =
          c.rewardMode === "usdc" &&
          c.status === "active" &&
          c.onchainBalance !== undefined &&
          Number(c.onchainBalance) < Number(c.rewardPerUserUsdc);
        return (
          <Card key={c.id}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start" }}>
              <div>
                <div style={{ fontWeight: 700 }}>{c.name}</div>
                <div style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase" }}>
                  {CATEGORY_LABEL[c.category]} · {c.rewardType} · {c.rewardMode} · {c.status}
                </div>
              </div>
              <span className="num" style={{ color: "var(--cyan)", fontWeight: 700 }}>
                {c.rewardMode === "dynexa" ? `${Number(c.rewardPercentage ?? 0)}%` : `${c.onchainBalance ?? "—"} USDC`}
              </span>
            </div>
            {noFunds && (
              <div
                style={{
                  marginTop: 8,
                  fontSize: 11,
                  fontWeight: 700,
                  color: "#ff8a8a",
                  background: "rgba(255,138,138,0.1)",
                  border: "1px solid rgba(255,138,138,0.3)",
                  borderRadius: 8,
                  padding: "5px 8px",
                  display: "inline-block",
                }}
              >
                ⚠ NO FUNDS — balance is below the reward amount
              </div>
            )}
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>
              {c.rewardMode === "dynexa"
                ? `${Number(c.rewardPercentage ?? 0)}% of the invoice, paid in DYNEXA points`
                : `${Number(c.rewardPerUserUsdc)} / reward · max ${Number(c.maxPerTxUsdc)} / tx`}
              {" · "}
              {c.maxUsesPerHuman} per person
              {c.maxParticipants ? ` · up to ${c.maxParticipants} participants` : ""}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {c.rewardMode !== "dynexa" && (
                <Action
                  label="Fund 5"
                  run={() => api.fund(c.id, "5")}
                  onChange={onChange}
                  steps={[
                    { brand: "Arc", label: "Approving USDC for the campaign treasury" },
                    { brand: "Arc", label: "Moving the funds into the treasury" },
                    { brand: "Arc", label: "Confirming on Arc" },
                  ]}
                />
              )}
              <Action
                label={c.status === "paused" ? "Resume" : "Pause"}
                run={() => api.pause(c.id, c.status !== "paused")}
                onChange={onChange}
                steps={[
                  c.rewardMode === "dynexa"
                    ? { brand: "DYNEXA", label: "Updating the campaign" }
                    : { brand: "Arc", label: "Updating the campaign on Arc" },
                ]}
              />
              <button className="btn-ghost" onClick={() => setEditing(c)}>
                Edit
              </button>
              <Action
                label="Close"
                run={() => api.close(c.id)}
                onChange={onChange}
                steps={
                  c.rewardMode === "dynexa"
                    ? [{ brand: "DYNEXA", label: "Closing the campaign" }]
                    : [
                        { brand: "Arc", label: "Closing the campaign" },
                        { brand: "Arc", label: "Refunding the remaining USDC to the business" },
                      ]
                }
              />
            </div>
          </Card>
        );
      })}
      {editing && (
        <EditCampaignModal
          campaign={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChange();
          }}
        />
      )}
    </div>
  );
}

function EditCampaignModal({
  campaign,
  onClose,
  onSaved,
}: {
  campaign: Campaign;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    qualifyCondition: campaign.qualifyCondition ?? "",
    maxUsesPerHuman: campaign.maxUsesPerHuman,
    maxParticipants: campaign.maxParticipants ?? undefined,
    requiresApprovalAboveUsdc: campaign.requiresApprovalAboveUsdc ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.editCampaign(campaign.id, {
        qualifyCondition: f.qualifyCondition,
        maxUsesPerHuman: f.maxUsesPerHuman,
        maxParticipants: f.maxParticipants || null,
        requiresApprovalAboveUsdc: f.requiresApprovalAboveUsdc || null,
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 60,
      }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 420 }}>
        <Card>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Edit {campaign.name}</div>
          <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>
            The on-chain per-tx and total budget limits are fixed by the contract — only the rules
            below can change.
          </p>
          <Field label="Condition to qualify">
            <textarea
              className="field"
              rows={2}
              value={f.qualifyCondition}
              onChange={(e) => setF((s) => ({ ...s, qualifyCondition: e.target.value }))}
            />
          </Field>
          <Row>
            <Field label="Max per person">
              <input
                className="field"
                type="number"
                value={f.maxUsesPerHuman}
                onChange={(e) => setF((s) => ({ ...s, maxUsesPerHuman: Number(e.target.value) }))}
              />
            </Field>
            <Field label="Max participants">
              <input
                className="field"
                type="number"
                value={f.maxParticipants ?? ""}
                onChange={(e) =>
                  setF((s) => ({ ...s, maxParticipants: e.target.value ? Number(e.target.value) : undefined }))
                }
              />
            </Field>
          </Row>
          <Field label="Approval threshold (USDC) — above this needs manual approval">
            <input
              className="field"
              value={f.requiresApprovalAboveUsdc}
              onChange={(e) => setF((s) => ({ ...s, requiresApprovalAboveUsdc: e.target.value }))}
              placeholder="none"
            />
          </Field>
          {error && <p style={{ color: "#ff8a8a", fontSize: 12, marginTop: 8 }}>{error}</p>}
          <button className="btn-primary" style={{ marginTop: 12 }} disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </Card>
      </div>
    </div>
  );
}

function Action({
  label,
  run,
  onChange,
  steps,
}: {
  label: string;
  run: () => Promise<unknown>;
  onChange: () => void;
  steps?: TrackStep[];
}) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      {busy && steps && <TrackLoader steps={steps} />}
      <button
        className="btn-ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await run();
            onChange();
          } catch (e) {
            alert((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "…" : label}
      </button>
    </>
  );
}

function CreateCampaign({ company, onCreated }: { company: Company; onCreated: () => void }) {
  const [f, setF] = useState({
    name: "Verified Human Welcome",
    category: "shopping" as (typeof CATEGORIES)[number],
    rewardType: "receipt" as "receipt" | "selfie" | "referral",
    rewardMode: "usdc" as "usdc" | "gift",
    percentageReward: false,
    rewardPercentage: "10",
    rewardPerUserUsdc: "5",
    totalBudgetUsdc: "100",
    maxPerTxUsdc: "5",
    maxUsesPerHuman: 3,
    maxParticipants: "",
    requiresApprovalAboveUsdc: "",
    startsAt: "",
    endsAt: "",
    qualifyCondition: `Buy any product at ${company.name} and upload a photo of the receipt.`,
    giftName: "Helado de Pistacho",
    giftTransferable: false,
  });
  const [refImages, setRefImages] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: string | number | boolean) => setF((s) => ({ ...s, [k]: v }));

  async function addRefImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || refImages.length >= 4) return;
    try {
      setRefImages((imgs) => [...imgs, ]);
      const url = await fileToDataUrl(file, 640, 0.6);
      setRefImages((imgs) => {
        const copy = [...imgs];
        copy[copy.length - 1] = url;
        return copy;
      });
    } catch {
      setRefImages((imgs) => imgs.slice(0, -1));
    }
  }

  return (
    <Card style={{ maxWidth: 560 }}>
      {busy && (
        <TrackLoader
          title="Creating the campaign"
          steps={
            f.percentageReward
              ? [
                  { brand: "DYNEXA", label: "Setting up the percentage-reward rule" },
                  { brand: "DYNEXA", label: "No treasury needed — DYNEXA points are off-chain" },
                ]
              : f.rewardMode === "gift"
                ? [
                    { brand: "Arc", label: "Deploying the campaign treasury on Arc" },
                    { brand: "Arc", label: "Registering the branded gift (GiftToken)" },
                  ]
                : [
                    { brand: "Arc", label: "Deploying the campaign treasury on Arc" },
                    { brand: "Arc", label: "Setting the per-tx and total limits on-chain" },
                  ]
          }
        />
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Campaign name">
          <input className="field" value={f.name} onChange={(e) => set("name", e.target.value)} />
        </Field>

        <Field label="Category">
          <div className="mode-switch">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                className={`mode-tab ${f.category === cat ? "active" : ""}`}
                onClick={() => set("category", cat)}
              >
                {CATEGORY_LABEL[cat]}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Reward type — how the customer proves it">
          <div className="mode-switch">
            {(["receipt", "selfie", "referral"] as const).map((rt) => (
              <button
                key={rt}
                className={`mode-tab ${f.rewardType === rt ? "active" : ""}`}
                onClick={() => set("rewardType", rt)}
              >
                {rt === "receipt" ? "Purchase Receipt" : rt === "selfie" ? "Consumption Selfie" : "Referral"}
              </button>
            ))}
          </div>
        </Field>

        {!f.percentageReward && (
          <Field label="Reward">
            <div className="mode-switch">
              {(["usdc", "gift"] as const).map((m) => (
                <button
                  key={m}
                  className={`mode-tab ${f.rewardMode === m ? "active" : ""}`}
                  onClick={() => set("rewardMode", m)}
                >
                  {m === "usdc" ? "USDC" : "GiftToken"}
                </button>
              ))}
            </div>
          </Field>
        )}

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 10,
            padding: "10px 12px",
          }}
        >
          <input
            type="checkbox"
            checked={f.percentageReward}
            onChange={(e) => set("percentageReward", e.target.checked)}
          />
          Recompensa porcentual — paga un % de la factura en DYNEXA en vez de un monto fijo
        </label>

        {f.percentageReward ? (
          <Row>
            <Field label="Porcentaje de la factura que se premia">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  className="field"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={f.rewardPercentage}
                  onChange={(e) => set("rewardPercentage", e.target.value)}
                  style={{ maxWidth: 100 }}
                />
                <span style={{ color: "var(--muted)", fontSize: 12 }}>
                  % — ej. 112 Bs al {f.rewardPercentage || 0}% da{" "}
                  {(112 * (Number(f.rewardPercentage) || 0)) / 100} DYNEXA
                </span>
              </div>
            </Field>
            <Field label="Max per person">
              <input
                className="field"
                type="number"
                value={f.maxUsesPerHuman}
                onChange={(e) => set("maxUsesPerHuman", Number(e.target.value))}
              />
            </Field>
          </Row>
        ) : (
          <>
            <Row>
              <Field label="Reward per user (USDC)">
                <input
                  className="field"
                  value={f.rewardPerUserUsdc}
                  onChange={(e) => set("rewardPerUserUsdc", e.target.value)}
                />
              </Field>
              <Field label="Total budget (USDC)">
                <input
                  className="field"
                  value={f.totalBudgetUsdc}
                  onChange={(e) => set("totalBudgetUsdc", e.target.value)}
                />
              </Field>
            </Row>
            <Row>
              <Field label="Max per transaction">
                <input
                  className="field"
                  value={f.maxPerTxUsdc}
                  onChange={(e) => set("maxPerTxUsdc", e.target.value)}
                />
              </Field>
              <Field label="Max per person">
                <input
                  className="field"
                  type="number"
                  value={f.maxUsesPerHuman}
                  onChange={(e) => set("maxUsesPerHuman", Number(e.target.value))}
                />
              </Field>
            </Row>
          </>
        )}
        <Row>
          <Field label="Max participants (optional)">
            <input
              className="field"
              type="number"
              value={f.maxParticipants}
              onChange={(e) => set("maxParticipants", e.target.value)}
              placeholder="unlimited"
            />
          </Field>
          <Field label="Approval threshold (USDC, optional)">
            <input
              className="field"
              value={f.requiresApprovalAboveUsdc}
              onChange={(e) => set("requiresApprovalAboveUsdc", e.target.value)}
              placeholder="none — auto-approve"
            />
          </Field>
        </Row>
        <Row>
          <Field label="Starts (optional)">
            <input
              className="field"
              type="datetime-local"
              onChange={(e) => set("startsAt", e.target.value)}
            />
          </Field>
          <Field label="Ends (optional)">
            <input className="field" type="datetime-local" onChange={(e) => set("endsAt", e.target.value)} />
          </Field>
        </Row>
        {!f.percentageReward && f.rewardMode === "gift" && (
          <>
            <Field label="GiftToken name">
              <input className="field" value={f.giftName} onChange={(e) => set("giftName", e.target.value)} />
            </Field>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={f.giftTransferable}
                onChange={(e) => set("giftTransferable", e.target.checked)}
              />
              Let customers gift this to a friend
            </label>
          </>
        )}
        <Field label="Condition to qualify (shown to customers, used by the AI)">
          <textarea
            className="field"
            rows={2}
            value={f.qualifyCondition}
            onChange={(e) => set("qualifyCondition", e.target.value)}
          />
        </Field>
        <Field label="Reference images (optional, up to 4) — helps the AI recognize the real product">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {refImages.map((img, i) => (
              <img
                key={i}
                src={img || undefined}
                style={{
                  width: 56,
                  height: 56,
                  objectFit: "cover",
                  borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.1)",
                  background: "rgba(255,255,255,0.05)",
                }}
              />
            ))}
            {refImages.length < 4 && (
              <label
                className="btn-ghost"
                style={{ width: 56, height: 56, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
              >
                +
                <input type="file" accept="image/*" onChange={addRefImage} style={{ display: "none" }} />
              </label>
            )}
          </div>
        </Field>
        {error && <p style={{ color: "#ff8a8a", fontSize: 12 }}>{error}</p>}
        <button
          className="btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api.createCampaign({
                ...f,
                businessId: company.id,
                rewardMode: f.percentageReward ? "dynexa" : f.rewardMode,
                rewardPercentage: f.percentageReward ? Number(f.rewardPercentage) : undefined,
                maxParticipants: f.maxParticipants ? Number(f.maxParticipants) : undefined,
                requiresApprovalAboveUsdc: f.requiresApprovalAboveUsdc || undefined,
                startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : undefined,
                endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : undefined,
                referenceImages: refImages.filter(Boolean),
              });
              onCreated();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Deploying on Arc…" : "Create & fund campaign"}
        </button>
      </div>
    </Card>
  );
}

function Approvals({
  company,
  campaigns,
  onChange,
}: {
  company: Company;
  campaigns: Campaign[];
  onChange: () => void;
}) {
  const [pending, setPending] = useState<Claim[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    api.claims(company.id, "pending").then(setPending).catch(() => {});
  }, [company.id]);

  const nameFor = (id: string) => campaigns.find((c) => c.id === id)?.name ?? "Campaign";

  async function act(id: string, action: "approve" | "reject") {
    setBusyId(id);
    try {
      if (action === "approve") await api.approveClaim(id);
      else await api.rejectClaim(id);
      setPending((p) => p.filter((c) => c.id !== id));
      onChange();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  if (pending.length === 0) {
    return <p style={{ color: "var(--muted)" }}>No claims waiting for manual approval.</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {pending.map((c) => (
        <Card key={c.id}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700 }}>{nameFor(c.campaignId)}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                {c.cashAmountUsdc ? `${Number(c.cashAmountUsdc)} USDC` : "GiftToken"} ·{" "}
                {new Date(c.createdAt).toLocaleString()}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn-ghost" disabled={busyId === c.id} onClick={() => act(c.id, "reject")}>
                Reject
              </button>
              <button className="btn-primary" style={{ width: "auto", padding: "10px 16px" }} disabled={busyId === c.id} onClick={() => act(c.id, "approve")}>
                {busyId === c.id ? "…" : "Approve"}
              </button>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

function History({
  company,
  campaignIds,
  campaigns,
}: {
  company: Company;
  campaignIds: string[];
  campaigns: Campaign[];
}) {
  const [rows, setRows] = useState<Claim[]>([]);

  useEffect(() => {
    Promise.all([api.claims(company.id, "paid"), api.claims(company.id, "rejected")])
      .then(([a, b]) => {
        const all = [...a, ...b].filter((r) => campaignIds.includes(r.campaignId));
        all.sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime());
        setRows(all);
      })
      .catch(() => {});
  }, [company.id, campaignIds]);

  const nameFor = (id: string) => campaigns.find((c) => c.id === id)?.name ?? "Campaign";

  if (rows.length === 0) return <p style={{ color: "var(--muted)" }}>No decisions yet.</p>;

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: "var(--muted)", textAlign: "left", fontSize: 11, textTransform: "uppercase" }}>
            <th style={{ padding: "6px 8px" }}>Campaign</th>
            <th style={{ padding: "6px 8px" }}>Status</th>
            <th style={{ padding: "6px 8px" }}>Amount</th>
            <th style={{ padding: "6px 8px" }}>Reason</th>
            <th style={{ padding: "6px 8px" }}>When</th>
            <th style={{ padding: "6px 8px" }}>Tx</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
              <td style={{ padding: "8px" }}>{nameFor(r.campaignId)}</td>
              <td style={{ padding: "8px" }}>
                <span
                  style={{
                    fontWeight: 700,
                    color: r.status === "paid" ? "var(--green)" : "#ff8a8a",
                  }}
                >
                  {r.status === "paid" ? "✓ paid" : "✗ rejected"}
                </span>
              </td>
              <td style={{ padding: "8px" }} className="num">
                {r.cashAmountUsdc ? Number(r.cashAmountUsdc) : "—"}
              </td>
              <td style={{ padding: "8px", color: "var(--muted)" }}>{r.rejectionReason ?? "—"}</td>
              <td style={{ padding: "8px", color: "var(--muted)" }} className="num">
                {new Date(r.createdAt).toLocaleString()}
              </td>
              <td style={{ padding: "8px" }}>
                <TxLink hash={r.txHash} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pos({ businessId, businessName }: { businessId?: string; businessName: string }) {
  const [mode, setMode] = useState<"redeem" | "charge">("redeem");
  return (
    <Card style={{ maxWidth: 420 }}>
      <div className="mode-switch" style={{ marginBottom: 14 }}>
        <button
          className={`mode-tab ${mode === "redeem" ? "active" : ""}`}
          onClick={() => setMode("redeem")}
        >
          Redeem GiftToken
        </button>
        <button
          className={`mode-tab ${mode === "charge" ? "active" : ""}`}
          onClick={() => setMode("charge")}
        >
          Cobrar
        </button>
      </div>
      {mode === "redeem" ? <PosRedeem /> : <PosCharge businessId={businessId} businessName={businessName} />}
    </Card>
  );
}

function PosRedeem() {
  const [code, setCode] = useState("");
  const [res, setRes] = useState<{ status: string; reason?: string; txHash?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <>
      {busy && (
        <TrackLoader
          title="Redeeming the GiftToken"
          steps={[
            { brand: "DYNEXA", label: "Looking up the GiftToken code" },
            { brand: "Arc", label: "Redeeming and burning the GiftToken on Arc" },
          ]}
        />
      )}
      <div className="label" style={{ marginBottom: 6 }}>
        Point of sale — redeem a GiftToken
      </div>
      <input
        className="field"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        placeholder="GIFT-XXXX-XXXX"
      />
      <button
        className="btn-primary"
        style={{ marginTop: 12 }}
        disabled={busy || !code}
        onClick={async () => {
          setBusy(true);
          try {
            setRes(await api.redeem(code));
          } catch (e) {
            setRes({ status: "rejected", reason: (e as Error).message });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Checking…" : "Validate & redeem"}
      </button>
      {res && (
        <div style={{ marginTop: 12, textAlign: "center" }}>
          <div style={{ fontSize: 24 }}>{res.status === "success" ? "✅" : "⛔"}</div>
          <div style={{ fontWeight: 700 }}>
            {res.status === "success" ? "GiftToken redeemed" : "Redemption blocked"}
          </div>
          {res.reason && (
            <p style={{ fontSize: 12, color: "var(--muted)" }}>{res.reason}</p>
          )}
          <TxLink hash={res.txHash} />
        </div>
      )}
    </>
  );
}

/** POS "Cobrar": pick an amount in DYNEXA, get a one-time QR the customer scans and pays. */
function PosCharge({ businessId, businessName }: { businessId?: string; businessName: string }) {
  const [amount, setAmount] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [charge, setCharge] = useState<{ code: string; amountDynexa: string } | null>(null);
  const [status, setStatus] = useState<"pending" | "paid">("pending");

  useEffect(() => {
    if (!charge || status === "paid") return;
    const t = setInterval(async () => {
      try {
        const r = await api.getDynexaCharge(charge.code);
        if (r.status === "paid") setStatus("paid");
      } catch {
        // keep polling
      }
    }, 2000);
    return () => clearInterval(t);
  }, [charge, status]);

  async function generate() {
    if (!businessId) {
      setError("Save a business name first (top of the dashboard).");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const r = await api.createDynexaCharge(businessId, amount);
      setCharge({ code: r.code, amountDynexa: r.amountDynexa });
      setStatus("pending");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (charge) {
    const qrPayload =
      typeof window !== "undefined" ? `${window.location.origin}/?dynexa-charge=${charge.code}` : charge.code;
    return (
      <div style={{ textAlign: "center" }}>
        <div className="label" style={{ marginBottom: 10 }}>
          Cobrando {Number(charge.amountDynexa)} DYNEXA — {businessName}
        </div>
        {status === "paid" ? (
          <>
            <div style={{ fontSize: 32 }}>✅</div>
            <div style={{ fontWeight: 700, margin: "6px 0" }}>Cobrado</div>
            <p style={{ fontSize: 13, color: "var(--muted)" }}>
              {Number(charge.amountDynexa)} DYNEXA recibidos.
            </p>
          </>
        ) : (
          <>
            <div
              style={{
                position: "relative",
                display: "inline-block",
                borderRadius: 12,
                background: "#fff",
                padding: 8,
                lineHeight: 0,
              }}
            >
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=0&ecc=H&data=${encodeURIComponent(qrPayload)}`}
                alt="QR de cobro"
                width={220}
                height={220}
                style={{ display: "block" }}
              />
              <div
                style={{
                  position: "absolute",
                  top: "50%",
                  left: "50%",
                  transform: "translate(-50%, -50%)",
                  width: 52,
                  height: 52,
                  borderRadius: "50%",
                  background: "#fff",
                  border: "3px solid #fff",
                  boxShadow: "0 0 0 1px rgba(0,0,0,0.08)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                <Logo size={40} />
              </div>
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>
              Esperando a que el cliente escanee y confirme…
            </p>
          </>
        )}
        <button
          className="btn-ghost"
          style={{ width: "100%", marginTop: 14 }}
          onClick={() => {
            setCharge(null);
            setStatus("pending");
          }}
        >
          {status === "paid" ? "Nuevo cobro" : "Cancelar"}
        </button>
      </div>
    );
  }

  return (
    <>
      {busy && <TrackLoader steps={[{ brand: "DYNEXA", label: "Generando el código de cobro" }]} />}
      <div className="label" style={{ marginBottom: 6 }}>
        Cobrar en DYNEXA
      </div>
      <input
        className="field"
        type="number"
        min={0}
        step="0.5"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="Monto en DYNEXA"
      />
      {error && <p style={{ color: "#ff8a8a", fontSize: 12, marginTop: 8 }}>{error}</p>}
      <button className="btn-primary" style={{ marginTop: 12 }} disabled={busy || !amount} onClick={generate}>
        {busy ? "Generando…" : "Generar QR de cobro"}
      </button>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "block" }}>
      <div className="label" style={{ marginBottom: 6 }}>
        {label}
      </div>
      {children}
    </label>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", gap: 10 }}>{children}</div>;
}
