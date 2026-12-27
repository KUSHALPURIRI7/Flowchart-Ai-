import QRCode from "qrcode";
import { sql, sqlOne } from "./db";
import { id } from "./ids";
import type { SessionUser } from "./auth";

// UPI payments go straight to the founder's personal GPay UPI ID and are checked by hand.
export const UPI_ID = "kushalpuri120@okicici";
export const UPI_PAYEE_NAME = "Kushal Puri";
export const FOUNDING_LIMIT = 100;

// Exchange rate used when these INR prices were set: 1 USD = 92.89 INR (27 Dec 2026).
// Annual = 10 x monthly, the same "pay for 10 months, get 12" rule as the USD prices.
export type UpiPlanId = "founding" | "starter" | "pro" | "business" | "team";
export type BillingPeriod = "monthly" | "annual" | "once";

export type UpiPlan = {
  id: UpiPlanId;
  name: string;
  /** Plan granted on the workspace when the payment is approved. */
  grantsPlan: string;
  monthlyInr: number | null;
  annualInr: number | null;
  onceInr: number | null;
};

export const UPI_PLANS: UpiPlan[] = [
  { id: "founding", name: "Founding Member", grantsPlan: "pro", monthlyInr: null, annualInr: null, onceInr: 2699 },
  { id: "starter", name: "Starter", grantsPlan: "starter", monthlyInr: 449, annualInr: 4490, onceInr: null },
  { id: "pro", name: "Pro", grantsPlan: "pro", monthlyInr: 1399, annualInr: 13990, onceInr: null },
  { id: "business", name: "Business", grantsPlan: "business", monthlyInr: 4499, annualInr: 44990, onceInr: null },
  { id: "team", name: "Team", grantsPlan: "team", monthlyInr: 9199, annualInr: 91990, onceInr: null },
];

export function upiPlan(planId: string): UpiPlan | null {
  return UPI_PLANS.find((plan) => plan.id === planId) ?? null;
}

export function defaultPeriod(plan: UpiPlan): BillingPeriod {
  return plan.id === "founding" ? "once" : "monthly";
}

export function priceFor(plan: UpiPlan, period: BillingPeriod): number | null {
  if (plan.id === "founding") return period === "once" ? plan.onceInr : null;
  if (period === "monthly") return plan.monthlyInr;
  if (period === "annual") return plan.annualInr;
  return null;
}

export function periodLabel(planId: string, period: string): string {
  if (planId === "founding") return "One-time, 1 year of Pro";
  return period === "annual" ? "Annual (12 months)" : "Monthly (1 month)";
}

export function formatInr(amount: number): string {
  return "₹" + amount.toLocaleString("en-IN");
}

export function upiUri(amountInr: number, planName: string): string {
  const params = new URLSearchParams({
    pa: UPI_ID,
    pn: UPI_PAYEE_NAME,
    am: amountInr.toFixed(2),
    cu: "INR",
    tn: `FlowPilot ${planName}`,
  });
  // URLSearchParams encodes spaces as "+", which some UPI apps read literally; use %20.
  return `upi://pay?${params.toString().replace(/\+/g, "%20")}`;
}

export async function upiQrSvg(uri: string): Promise<string> {
  return QRCode.toString(uri, { type: "svg", margin: 2, width: 240, errorCorrectionLevel: "M" });
}

export type PaymentRequest = {
  id: string;
  user_id: string;
  workspace_id: string;
  plan_id: UpiPlanId;
  billing_period: BillingPeriod;
  amount_inr: number;
  utr: string;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  reviewed_at: string | null;
  plan_expires_at: string | null;
  created_at: string;
};

/** Move workspaces whose UPI plan has expired back to Free. Safe to call often. */
export async function expireUpiPlans(): Promise<void> {
  await sql(
    `update workspaces w set plan_id = 'free', updated_at = now()
     from workspace_subscriptions s
     where s.workspace_id = w.id and s.provider = 'upi' and s.status = 'active'
       and s.current_period_end is not null and s.current_period_end < now()
       and w.plan_id = s.plan_id`,
  );
  await sql(
    `update workspace_subscriptions set status = 'ended', updated_at = now()
     where provider = 'upi' and status = 'active'
       and current_period_end is not null and current_period_end < now()`,
  );
}

export async function foundingApprovedCount(): Promise<number> {
  const row = await sqlOne<{ n: string }>(
    "select count(*)::text as n from payment_requests where plan_id = 'founding' and status = 'approved'",
  );
  return Number(row?.n ?? 0);
}

/** The workspace this user's payment upgrades: one they own, else their first workspace. */
export async function paymentWorkspace(userId: string): Promise<{ id: string; name: string; plan_id: string } | null> {
  const owned = await sqlOne<{ id: string; name: string; plan_id: string }>(
    "select id, name, plan_id from workspaces where owner_id = $1 order by created_at asc limit 1",
    [userId],
  );
  if (owned) return owned;
  return sqlOne<{ id: string; name: string; plan_id: string }>(
    `select w.id, w.name, w.plan_id from workspace_members m join workspaces w on w.id = m.workspace_id
     where m.user_id = $1 order by m.created_at asc limit 1`,
    [userId],
  );
}

export async function listUserPayments(userId: string): Promise<PaymentRequest[]> {
  return sql<PaymentRequest>(
    `select id, user_id, workspace_id, plan_id, billing_period, amount_inr, utr, status, admin_note,
            reviewed_at, plan_expires_at, created_at
     from payment_requests where user_id = $1 order by created_at desc limit 20`,
    [userId],
  );
}

function fail(message: string, status: number): never {
  throw Object.assign(new Error(message), { status });
}

export async function submitPayment(
  user: SessionUser,
  input: { planId?: unknown; period?: unknown; utr?: unknown },
): Promise<PaymentRequest> {
  const plan = upiPlan(String(input.planId ?? ""));
  if (!plan) fail("Choose a paid plan", 400);
  const period = String(input.period ?? defaultPeriod(plan)) as BillingPeriod;
  const amount = priceFor(plan, period);
  if (amount == null) fail("Choose monthly or annual billing", 400);
  const utr = String(input.utr ?? "").replace(/\s+/g, "");
  if (!/^[0-9]{12}$/.test(utr)) fail("Enter the 12-digit UPI transaction ID (UTR) from your payment app", 400);

  const workspace = await paymentWorkspace(user.id);
  if (!workspace) fail("Create a workspace first", 400);

  const pending = await sqlOne<{ id: string }>(
    "select id from payment_requests where user_id = $1 and status = 'pending' limit 1",
    [user.id],
  );
  if (pending) fail("You already have a payment under review. Please wait for it to be checked.", 409);

  const used = await sqlOne<{ id: string }>("select id from payment_requests where utr = $1", [utr]);
  if (used) fail("This UPI transaction ID has already been submitted", 409);

  if (plan.id === "founding" && (await foundingApprovedCount()) >= FOUNDING_LIMIT) {
    fail("The Founding Member offer is sold out", 409);
  }

  const requestId = id();
  try {
    await sql(
      `insert into payment_requests (id, user_id, workspace_id, plan_id, billing_period, amount_inr, utr)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [requestId, user.id, workspace.id, plan.id, period, amount, utr],
    );
  } catch (err) {
    if (err instanceof Error && /duplicate key|unique/i.test(err.message)) {
      fail("This UPI transaction ID has already been submitted", 409);
    }
    throw err;
  }
  const row = await sqlOne<PaymentRequest>("select * from payment_requests where id = $1", [requestId]);
  if (!row) fail("Could not save the payment", 500);
  return row;
}

export type AdminPaymentRequest = PaymentRequest & {
  user_email: string;
  user_name: string;
  workspace_name: string;
  workspace_plan: string;
};

export async function listAllPayments(): Promise<AdminPaymentRequest[]> {
  return sql<AdminPaymentRequest>(
    `select p.id, p.user_id, p.workspace_id, p.plan_id, p.billing_period, p.amount_inr, p.utr, p.status,
            p.admin_note, p.reviewed_at, p.plan_expires_at, p.created_at,
            u.email as user_email, u.name as user_name, w.name as workspace_name, w.plan_id as workspace_plan
     from payment_requests p
     join users u on u.id = p.user_id
     join workspaces w on w.id = p.workspace_id
     order by (p.status = 'pending') desc, p.created_at desc
     limit 200`,
  );
}

export async function reviewPayment(
  admin: SessionUser,
  requestId: string,
  decision: "approved" | "rejected",
  note?: string,
): Promise<AdminPaymentRequest> {
  const req = await sqlOne<PaymentRequest>("select * from payment_requests where id = $1", [requestId]);
  if (!req) fail("Payment request not found", 404);
  if (req.status !== "pending") fail(`This payment was already ${req.status}`, 409);
  const plan = upiPlan(req.plan_id);
  if (!plan) fail("Unknown plan", 400);
  const cleanNote = note ? String(note).slice(0, 300) : null;

  if (decision === "rejected") {
    await sql(
      `update payment_requests set status = 'rejected', admin_note = $2, reviewed_by = $3,
         reviewed_at = now(), updated_at = now()
       where id = $1 and status = 'pending'`,
      [requestId, cleanNote, admin.id],
    );
  } else {
    if (plan.id === "founding" && (await foundingApprovedCount()) >= FOUNDING_LIMIT) {
      fail("The Founding Member offer is sold out", 409);
    }
    const interval = req.billing_period === "monthly" ? "1 month" : "1 year";
    // If the workspace already has an active UPI plan that has not expired, extend from its end date.
    const current = await sqlOne<{ current_period_end: string | null; status: string; provider: string }>(
      "select current_period_end, status, provider from workspace_subscriptions where workspace_id = $1",
      [req.workspace_id],
    );
    const base =
      current && current.provider === "upi" && current.status === "active" && current.current_period_end &&
      new Date(current.current_period_end).getTime() > Date.now()
        ? new Date(current.current_period_end)
        : new Date();
    const expires = await sqlOne<{ t: string }>(
      `select ($1::timestamptz + $2::interval)::text as t`,
      [base.toISOString(), interval],
    );
    const expiresAt = expires?.t ?? null;
    await sql("update workspaces set plan_id = $2, updated_at = now() where id = $1", [
      req.workspace_id,
      plan.grantsPlan,
    ]);
    await sql(
      `insert into workspace_subscriptions (id, workspace_id, provider, provider_subscription_id, plan_id, status, current_period_end)
       values ($1, $2, 'upi', $3, $4, 'active', $5)
       on conflict (workspace_id) do update set
         provider = 'upi',
         provider_subscription_id = excluded.provider_subscription_id,
         plan_id = excluded.plan_id,
         status = 'active',
         current_period_end = excluded.current_period_end,
         updated_at = now()`,
      [id(), req.workspace_id, req.id, plan.grantsPlan, expiresAt],
    );
    await sql(
      `update payment_requests set status = 'approved', admin_note = $2, reviewed_by = $3,
         reviewed_at = now(), plan_expires_at = $4, updated_at = now()
       where id = $1 and status = 'pending'`,
      [requestId, cleanNote, admin.id, expiresAt],
    );
  }
  const rows = await listAllPayments();
  const updated = rows.find((row) => row.id === requestId);
  if (!updated) fail("Payment request not found", 404);
  return updated;
}
