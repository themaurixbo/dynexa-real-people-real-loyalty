"use client";

import { useCallback, useEffect, useState } from "react";
import {
  b2b,
  type Company,
  type Currency,
  type Invoice,
  type Payment,
  type Policy,
  type Supplier,
} from "../lib/api";
import { Card, ErrorNote } from "./ui";

/**
 * Supplier payments. The screens only offer what the caller's role allows, but
 * the API is what enforces it.
 */

const prepares = (c: Company) => c.role !== "approver";
const approves = (c: Company) => c.role !== "operator";
const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`;
const option = { background: "#1c1b22" };

function useList<T>(load: () => Promise<T[]>, key: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // `load` is rebuilt on every render; the company id is what really changes it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => load().then(setRows).catch((e) => setError((e as Error).message)), [key]);
  useEffect(() => {
    reload();
  }, [reload]);

  /** One action at a time; a failure is shown, never swallowed. */
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      await reload();
      setBusy(false);
    }
  };
  return { rows, error, busy, run, reload };
}

function Status({ value }: { value: string }) {
  const color = ["approved", "verified", "paid", "open"].includes(value)
    ? "var(--green)"
    : ["rejected", "revoked", "failed", "expired", "canceled"].includes(value)
      ? "#ff8a8a"
      : "var(--gold)";
  return (
    <span className="pill" style={{ color, border: `1px solid ${color}`, padding: "3px 9px", fontSize: 11 }}>
      {value.replace(/_/g, " ")}
    </span>
  );
}

function Panel({ children, error, empty, loading }: { children: React.ReactNode; error: string | null; empty?: string; loading: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 720 }}>
      {error && <ErrorNote message={error} />}
      {loading && !error && <p style={{ color: "var(--muted)" }}>Loading…</p>}
      {empty && <p style={{ color: "var(--muted)" }}>{empty}</p>}
      {children}
    </div>
  );
}

const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" };
const muted: React.CSSProperties = { fontSize: 12, color: "var(--muted)", marginTop: 4, wordBreak: "break-word" };

export function SuppliersPanel({ company }: { company: Company }) {
  const { rows, error, busy, run } = useList<Supplier>(() => b2b.suppliers(company.id), company.id);
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");

  return (
    <Panel error={error} loading={!rows} empty={rows?.length === 0 ? "No suppliers yet." : undefined}>
      {rows?.map((s) => (
        <SupplierCard key={s.id} supplier={s} company={company} busy={busy} run={run} />
      ))}
      {prepares(company) && (
        <Card>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="label">New supplier</div>
            <input className="field" placeholder="Legal name" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="field" placeholder="Country" value={country} onChange={(e) => setCountry(e.target.value)} />
            <button
              className="btn-primary"
              disabled={busy || name.trim().length < 2 || country.trim().length < 2}
              onClick={async () => {
                if (await run(() => b2b.createSupplier(company.id, { name, country }))) {
                  setName("");
                  setCountry("");
                }
              }}
            >
              Register supplier
            </button>
          </div>
        </Card>
      )}
    </Panel>
  );
}

function SupplierCard({
  supplier: s,
  company,
  busy,
  run,
}: {
  supplier: Supplier;
  company: Company;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [address, setAddress] = useState("");

  function review(status: "verified" | "rejected") {
    const note = prompt(status === "verified" ? "What did you check?" : "Why is it rejected?");
    if (note) run(() => b2b.reviewSupplier(company.id, s.id, status, note));
  }

  return (
    <Card>
      <div style={row}>
        <div>
          <div style={{ fontWeight: 700 }}>{s.name}</div>
          <div style={muted}>{[s.country, s.kybNote].filter(Boolean).join(" · ")}</div>
        </div>
        <Status value={s.kyb} />
      </div>
      {approves(company) && (
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          {s.kyb !== "verified" && (
            <button className="btn-ghost" disabled={busy} onClick={() => review("verified")}>
              Mark reviewed
            </button>
          )}
          {s.kyb !== "rejected" && (
            <button className="btn-ghost" disabled={busy} onClick={() => review("rejected")}>
              Reject
            </button>
          )}
        </div>
      )}
      {s.wallets.map((w) => (
        <div key={w.id} style={{ ...row, marginTop: 12 }}>
          <div>
            <div className="num" style={{ fontSize: 13, wordBreak: "break-all" }}>{w.address}</div>
            <div style={muted}>{w.verificationNote ?? "Not confirmed yet"} · Sepolia testnet</div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Status value={w.status} />
            {approves(company) && w.status === "proposed" && (
              <button
                className="btn-ghost"
                disabled={busy}
                onClick={() => {
                  const note = prompt(`How did you confirm ${w.address} with ${s.name}?`);
                  if (note) run(() => b2b.decideWallet(company.id, s.id, w.id, "approve", note));
                }}
              >
                Approve
              </button>
            )}
            {approves(company) && w.status !== "revoked" && (
              <button className="btn-ghost" disabled={busy} onClick={() => run(() => b2b.decideWallet(company.id, s.id, w.id, "revoke"))}>
                Revoke
              </button>
            )}
          </div>
        </div>
      ))}
      {prepares(company) && (
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <input className="field" placeholder="Wallet address 0x…" value={address} onChange={(e) => setAddress(e.target.value.trim())} />
          <button
            className="btn-ghost"
            disabled={busy || address.length !== 42}
            onClick={async () => {
              if (await run(() => b2b.addWallet(company.id, s.id, address))) setAddress("");
            }}
          >
            Propose
          </button>
        </div>
      )}
    </Card>
  );
}

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });

export function InvoicesPanel({ company, onPay }: { company: Company; onPay: () => void }) {
  const { rows, error, busy, run } = useList<Invoice>(() => b2b.invoices(company.id), company.id);
  const suppliers = useList<Supplier>(() => b2b.suppliers(company.id), company.id);
  const empty = { supplierId: "", number: "", currency: "USDC" as Currency, amount: "", description: "", dueDate: "" };
  const [f, setF] = useState(empty);
  const [file, setFile] = useState<File | null>(null);
  // one key per invoice per visit, so a double click or a retry cannot draft twice
  const [keys] = useState(() => new Map<string, string>());

  const set = (k: keyof typeof empty, v: string) => setF((s) => ({ ...s, [k]: v }));

  async function pay(invoiceId: string) {
    const key = keys.get(invoiceId) ?? crypto.randomUUID();
    keys.set(invoiceId, key);
    const ok = await run(async () => {
      const draft = await b2b.draftPayment(company.id, invoiceId, key);
      if (draft.status === "draft") await b2b.paymentAction(company.id, draft.id, "submit");
    });
    keys.delete(invoiceId);
    if (ok) onPay();
  }

  async function create() {
    const ok = await run(async () => {
      if (file && file.size > 5 * 1024 * 1024) throw new Error("The document must be under 5 MB.");
      await b2b.createInvoice(company.id, {
        supplierId: f.supplierId,
        number: f.number,
        currency: f.currency,
        amount: f.amount,
        description: f.description || undefined,
        dueDate: f.dueDate || undefined,
        document: file ? { name: file.name, base64: await toBase64(file) } : undefined,
      });
    });
    if (ok) {
      setF(empty);
      setFile(null);
    }
  }

  return (
    <Panel error={error ?? suppliers.error} loading={!rows} empty={rows?.length === 0 ? "No invoices yet." : undefined}>
      {rows?.map((i) => (
        <Card key={i.id}>
          <div style={row}>
            <div>
              <div style={{ fontWeight: 700 }}>{i.number} · {i.supplierName}</div>
              <div className="num" style={{ fontSize: 18, marginTop: 4 }}>{Number(i.amount).toLocaleString("en-US", { maximumFractionDigits: 6 })} {i.currency}</div>
              <div style={muted}>
                {[i.dueDate && `due ${i.dueDate}`, i.description].filter(Boolean).join(" · ")}
              </div>
              {i.documentHash && (
                <div style={muted}>{i.documentName} · sha-256 {i.documentHash.slice(0, 16)}…</div>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Status value={i.status} />
              {prepares(company) && i.status === "open" && (
                <>
                  <button className="btn-ghost" disabled={busy} onClick={() => pay(i.id)}>
                    Request payment
                  </button>
                  <button className="btn-ghost" disabled={busy} onClick={() => run(() => b2b.cancelInvoice(company.id, i.id))}>
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>
        </Card>
      ))}
      {prepares(company) && (
        <Card>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="label">New invoice</div>
            <select className="field" value={f.supplierId} onChange={(e) => set("supplierId", e.target.value)}>
              <option value="" style={option}>Choose a supplier</option>
              {suppliers.rows?.map((s) => (
                <option key={s.id} value={s.id} style={option}>{s.name}</option>
              ))}
            </select>
            <input className="field" placeholder="Invoice number" value={f.number} onChange={(e) => set("number", e.target.value)} />
            <div style={{ display: "flex", gap: 10 }}>
              <input className="field" inputMode="decimal" placeholder="Amount" value={f.amount} onChange={(e) => set("amount", e.target.value.trim())} />
              <select className="field" style={{ maxWidth: 110 }} value={f.currency} onChange={(e) => set("currency", e.target.value)}>
                <option style={option}>USDC</option>
                <option style={option}>DXA</option>
              </select>
            </div>
            <input className="field" type="date" aria-label="Due date" value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
            <input className="field" placeholder="Description (optional)" value={f.description} onChange={(e) => set("description", e.target.value)} />
            <label style={muted}>
              Supporting document — only its fingerprint is stored
              <input key={file ? "chosen" : "empty"} type="file" style={{ display: "block", marginTop: 6 }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button className="btn-primary" disabled={busy || !f.supplierId || !f.number || !f.amount} onClick={create}>
              Save invoice
            </button>
          </div>
        </Card>
      )}
    </Panel>
  );
}

export function PaymentsPanel({ company }: { company: Company }) {
  const { rows, error, busy, run } = useList<Payment>(() => b2b.payments(company.id), company.id);

  return (
    <Panel error={error} loading={!rows} empty={rows?.length === 0 ? "No payment requests yet. Start one from an invoice." : undefined}>
      <p style={{ fontSize: 12.5, color: "var(--gold)", margin: 0, lineHeight: 1.5 }}>
        TESTNET prototype. On-chain execution is not connected yet: approving a payment sends no money.
      </p>
      {rows?.map((p) => (
        <Card key={p.id}>
          <div style={row}>
            <div>
              <div style={{ fontWeight: 700 }}>{p.invoiceNumber} · {p.supplierName}</div>
              <div className="num" style={{ fontSize: 18, marginTop: 4 }}>{Number(p.amount).toLocaleString("en-US", { maximumFractionDigits: 6 })} {p.currency}</div>
              <div className="num" style={muted}>to {short(p.toAddress)} · Sepolia testnet</div>
              {p.statusReason && <div style={muted}>{p.statusReason}</div>}
            </div>
            <Status value={p.status} />
          </div>
          {p.checks && (
            <details style={{ marginTop: 10 }}>
              <summary style={{ fontSize: 12, cursor: "pointer", color: "var(--muted)" }}>
                Policy checks: {p.checks.filter((c) => c.ok).length}/{p.checks.length} passed
              </summary>
              {p.checks.map((c) => (
                <div key={c.code} style={muted}>{c.ok ? "✓" : "✗"} {c.detail}</div>
              ))}
            </details>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            {p.status === "draft" && prepares(company) && (
              <button className="btn-ghost" disabled={busy} onClick={() => run(() => b2b.paymentAction(company.id, p.id, "submit"))}>
                Submit
              </button>
            )}
            {p.status === "approval_required" && approves(company) && (
              <button className="btn-ghost" disabled={busy} onClick={() => run(() => b2b.paymentAction(company.id, p.id, "approve"))}>
                Approve
              </button>
            )}
            {["draft", "approval_required", "approved"].includes(p.status) && (
              <button className="btn-ghost" disabled={busy} onClick={() => run(() => b2b.paymentAction(company.id, p.id, "reject"))}>
                Call off
              </button>
            )}
          </div>
        </Card>
      ))}
      <Limits company={company} />
    </Panel>
  );
}

function Limits({ company }: { company: Company }) {
  const { rows, error, busy, run } = useList<Policy>(() => b2b.policies(company.id), company.id);
  const [currency, setCurrency] = useState<Currency>("USDC");
  const blank = { maxPerPayment: "", dailyLimit: "", autoApproveUpTo: "0" };
  const [f, setF] = useState(blank);

  return (
    <Card>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Spending limits</div>
        {rows?.length === 0 && <div style={muted}>No limits set, so no currency can be paid yet.</div>}
        {rows?.map((p) => (
          <div key={p.currency} style={{ fontSize: 13 }}>
            <strong>{p.currency}</strong>: {Number(p.maxPerPayment)} per payment · {Number(p.dailyLimit)} per 24 h ·
            automatic up to {Number(p.autoApproveUpTo)}
          </div>
        ))}
        {error && <ErrorNote message={error} />}
        {company.role === "owner" && (
          <>
            <select className="field" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              <option style={option}>USDC</option>
              <option style={option}>DXA</option>
            </select>
            {(
              [
                ["maxPerPayment", "Maximum per payment"],
                ["dailyLimit", "Maximum per 24 hours"],
                ["autoApproveUpTo", "Approve automatically up to"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} style={muted}>
                {label}
                <input className="field" inputMode="decimal" value={f[k]} onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value.trim() }))} />
              </label>
            ))}
            <button
              className="btn-primary"
              disabled={busy || !f.maxPerPayment || !f.dailyLimit}
              onClick={async () => {
                if (await run(() => b2b.setPolicy(company.id, currency, f))) setF(blank);
              }}
            >
              Save limits
            </button>
          </>
        )}
      </div>
    </Card>
  );
}
