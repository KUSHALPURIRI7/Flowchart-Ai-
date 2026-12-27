"use client";

import { useState } from "react";

type Row = {
  id: string;
  plan_id: string;
  billing_period: string;
  amount_inr: number;
  utr: string;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  plan_expires_at: string | null;
  created_at: string;
  user_email: string;
  user_name: string;
  workspace_name: string;
  workspace_plan: string;
};

const PLAN_NAMES: Record<string, string> = {
  founding: "Founding Member",
  starter: "Starter",
  pro: "Pro",
  business: "Business",
  team: "Team",
};

function when(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";
}

function period(row: Row): string {
  if (row.plan_id === "founding") return "One-time, 1 year of Pro";
  return row.billing_period === "annual" ? "Annual" : "Monthly";
}

export function AdminPayments({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState<Row[]>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");

  async function review(id: string, decision: "approve" | "reject") {
    setError("");
    let note: string | null = "";
    if (decision === "reject") {
      note = window.prompt("Reason for rejecting (shown to the customer, optional):", "");
      if (note === null) return;
    } else if (!window.confirm("Have you checked this UTR and amount in your GPay history? Approve and activate the plan?")) {
      return;
    }
    setBusy(id);
    try {
      const response = await fetch(`/api/admin/payments/${id}/${decision}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not update the payment.");
      } else if (data.request) {
        setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...data.request } : row)));
      }
    } catch {
      setError("Could not reach FlowPilot. Try again.");
    }
    setBusy(null);
  }

  const shown = rows.filter((row) => filter === "all" || row.status === filter);
  const pendingCount = rows.filter((row) => row.status === "pending").length;

  return (
    <section className="mt-6 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{pendingCount} pending</span>
        {(["all", "pending", "approved", "rejected"] as const).map((f) => (
          <button key={f} type="button" className={`btn ${filter === f ? "" : "secondary"}`} onClick={() => setFilter(f)}>
            {f[0].toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      {error ? <p className="text-sm" style={{ color: "var(--danger)" }}>{error}</p> : null}
      {shown.length === 0 ? <p className="muted card p-5">No payment requests{filter === "all" ? "" : ` with status ${filter}`}.</p> : null}
      <div className="flex flex-col gap-3">
        {shown.map((row) => (
          <article key={row.id} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{row.user_name} <span className="muted font-normal">· {row.user_email}</span></p>
                <p className="text-sm">
                  {PLAN_NAMES[row.plan_id] ?? row.plan_id} · {period(row)} · <strong>₹{row.amount_inr.toLocaleString("en-IN")}</strong>
                </p>
                <p className="text-sm">UTR: <code>{row.utr}</code></p>
                <p className="muted text-sm">Workspace: {row.workspace_name} (now {row.workspace_plan}) · Submitted {when(row.created_at)}</p>
                {row.status === "approved" ? <p className="muted text-sm">Plan active until {when(row.plan_expires_at)}</p> : null}
                {row.admin_note ? <p className="muted text-sm">Note: {row.admin_note}</p> : null}
              </div>
              <span
                className="rounded-full px-3 py-1 text-xs font-semibold"
                style={{
                  background: row.status === "pending" ? "#fef3c7" : row.status === "approved" ? "#d1fae5" : "#fee2e2",
                  color: row.status === "pending" ? "#92400e" : row.status === "approved" ? "#065f46" : "#991b1b",
                }}
              >
                {row.status}
              </span>
            </div>
            {row.status === "pending" ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn" type="button" disabled={busy === row.id} onClick={() => review(row.id, "approve")}>Approve</button>
                <button className="btn danger" type="button" disabled={busy === row.id} onClick={() => review(row.id, "reject")}>Reject</button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
