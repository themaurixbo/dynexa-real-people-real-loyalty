"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type AdminCompany, type Company, type Role, type Team } from "../lib/api";
import { Card, ErrorNote } from "./ui";

const ROLES: { value: Role; label: string }[] = [
  { value: "operator", label: "Operator — prepares suppliers, invoices and payments" },
  { value: "approver", label: "Approver — authorizes payments" },
  { value: "admin", label: "Admin — manages campaigns, funds and people" },
  { value: "owner", label: "Owner — everything" },
];

export function CreateCompany({
  onCreated,
  onCancel,
}: {
  onCreated: (id: string) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [taxId, setTaxId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.createCompany({
        name,
        country: country || undefined,
        taxId: taxId || undefined,
      });
      onCreated(r.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ maxWidth: 460 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontWeight: 700 }}>Register your company</div>
        <input className="field" placeholder="Company name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="field" placeholder="Country (optional)" value={country} onChange={(e) => setCountry(e.target.value)} />
        <input className="field" placeholder="Tax ID / NIT (optional)" value={taxId} onChange={(e) => setTaxId(e.target.value)} />
        {error && <ErrorNote message={error} />}
        <button className="btn-primary" disabled={busy || name.trim().length < 2} onClick={submit}>
          {busy ? "Creating…" : "Create company"}
        </button>
        {onCancel && (
          <button className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </Card>
  );
}

export function TeamPanel({ company, onChange }: { company: Company; onChange: () => void }) {
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const [error, setError] = useState<string | null>(null);
  const manages = company.role === "owner" || company.role === "admin";

  const load = useCallback(() => {
    api.team(company.id).then(setTeam).catch((e) => setError((e as Error).message));
  }, [company.id]);
  useEffect(load, [load]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      load();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Card style={{ maxWidth: 560 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {!team && !error && <p style={{ color: "var(--muted)" }}>Loading…</p>}
        {team?.members.map((m) => (
          <Line key={m.userId} title={m.email ?? "Account without email"} detail={m.role}>
            {manages && (
              <button className="btn-ghost" onClick={() => run(() => api.removeMember(company.id, m.userId))}>
                Remove
              </button>
            )}
          </Line>
        ))}
        {team?.invites.map((i) => (
          <Line key={i.id} title={i.email} detail={`${i.role} · invited, joins at first sign-in`}>
            {manages && (
              <button className="btn-ghost" onClick={() => run(() => api.removeInvite(company.id, i.id))}>
                Cancel
              </button>
            )}
          </Line>
        ))}
        {manages && (
          <>
            <div className="label" style={{ marginTop: 6 }}>Add a person</div>
            <input className="field" type="email" placeholder="email@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <select className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r.value} value={r.value} style={{ background: "#1c1b22" }}>
                  {r.label}
                </option>
              ))}
            </select>
            <button
              className="btn-primary"
              disabled={!email.includes("@")}
              onClick={() => run(async () => {
                await api.addMember(company.id, email, role);
                setEmail("");
              })}
            >
              Add
            </button>
          </>
        )}
        {company.role === "owner" && (
          <label style={{ display: "flex", gap: 8, fontSize: 13, alignItems: "start" }}>
            <input
              type="checkbox"
              checked={company.requireSecondPerson}
              onChange={(e) => run(() => api.setSecondPerson(company.id, e.target.checked))}
            />
            Require a second person to approve supplier wallets and payments
          </label>
        )}
        {error && <ErrorNote message={error} />}
      </div>
    </Card>
  );
}

export function AdminPanel({ onChange }: { onChange: () => void }) {
  const [rows, setRows] = useState<AdminCompany[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.adminCompanies().then(setRows).catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      load();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Card style={{ maxWidth: 640 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="label">All companies</div>
        {rows.map((c) => (
          <Line
            key={c.id}
            title={c.name}
            detail={[c.country, c.taxId, c.verified ? "verified" : "not verified"].filter(Boolean).join(" · ")}
          >
            <button
              className="btn-ghost"
              onClick={() => {
                const email = prompt(`Email of the owner of ${c.name}`);
                if (email) run(() => api.assignOwner(c.id, email));
              }}
            >
              Add owner
            </button>
            <button className="btn-ghost" onClick={() => run(() => api.verifyCompany(c.id, !c.verified))}>
              {c.verified ? "Revoke" : "Verify"}
            </button>
          </Line>
        ))}
        {error && <ErrorNote message={error} />}
      </div>
    </Card>
  );
}

function Line({ title, detail, children }: { title: string; detail: string; children?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{title}</div>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>{detail}</div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>{children}</div>
    </div>
  );
}
