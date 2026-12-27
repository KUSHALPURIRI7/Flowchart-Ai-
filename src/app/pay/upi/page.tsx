import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { SiteFooter } from "@/components/SiteFooter";
import {
  defaultPeriod,
  expireUpiPlans,
  formatInr,
  foundingApprovedCount,
  FOUNDING_LIMIT,
  listUserPayments,
  paymentWorkspace,
  periodLabel,
  priceFor,
  UPI_ID,
  UPI_PAYEE_NAME,
  upiPlan,
  upiQrSvg,
  upiUri,
  type BillingPeriod,
} from "@/lib/upi";
import { UpiCheckout } from "./UpiCheckout";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pay with UPI · FlowPilot AI",
  robots: { index: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function UpiPayPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const plan = upiPlan(one(params.plan) || "pro");
  const requested = one(params.period);
  const period: BillingPeriod = plan
    ? ((plan.id === "founding" ? "once" : requested === "annual" ? "annual" : requested === "monthly" ? "monthly" : defaultPeriod(plan)))
    : "monthly";
  const here = `/pay/upi?plan=${plan?.id ?? "pro"}&period=${period}`;

  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(here)}`);

  await expireUpiPlans();
  const workspace = await paymentWorkspace(user.id);
  const payments = await listUserPayments(user.id);
  const pending = payments.find((p) => p.status === "pending") ?? null;
  const latest = payments[0] ?? null;
  const foundingLeft = plan?.id === "founding" ? Math.max(0, FOUNDING_LIMIT - (await foundingApprovedCount())) : null;

  const amount = plan ? priceFor(plan, period) : null;
  const uri = plan && amount != null ? upiUri(amount, plan.name) : "";
  const qrSvg = uri ? await upiQrSvg(uri) : "";

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col px-5 py-8">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="text-lg font-semibold">FlowPilot AI</Link>
        <Link className="btn secondary" href="/app/billing">Billing</Link>
      </header>

      <h1 className="mt-8 text-3xl font-semibold">Pay with UPI</h1>
      <p className="muted mt-2 text-sm">
        UPI payments for customers in India. Card payments for international customers coming soon.
      </p>

      {!plan || amount == null ? (
        <section className="card mt-6 p-5">
          <p>That plan is not available for UPI payment.</p>
          <Link className="btn mt-4" href="/pricing">See pricing</Link>
        </section>
      ) : (
        <>
          <section className="card mt-6 p-5" aria-labelledby="order">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="muted text-sm">Plan</p>
                <h2 id="order" className="text-xl font-semibold">{plan.name}</h2>
                <p className="muted text-sm">{periodLabel(plan.id, period)}</p>
                {plan.id === "founding" ? (
                  <p className="muted text-sm">Founding Member spots approved so far: {FOUNDING_LIMIT - (foundingLeft ?? 0)} of {FOUNDING_LIMIT}.</p>
                ) : null}
              </div>
              <div className="text-right">
                <p className="muted text-sm">Amount to pay</p>
                <p className="text-3xl font-semibold">{formatInr(amount)}</p>
              </div>
            </div>
            {plan.id !== "founding" ? (
              <div className="mt-4 flex flex-wrap gap-2" aria-label="Billing period">
                <Link className={`btn ${period === "monthly" ? "" : "secondary"}`} href={`/pay/upi?plan=${plan.id}&period=monthly`}>
                  Monthly · {formatInr(plan.monthlyInr ?? 0)}
                </Link>
                <Link className={`btn ${period === "annual" ? "" : "secondary"}`} href={`/pay/upi?plan=${plan.id}&period=annual`}>
                  Annual · {formatInr(plan.annualInr ?? 0)}
                </Link>
              </div>
            ) : null}
            {workspace ? <p className="muted mt-3 text-sm">Upgrades workspace: {workspace.name} (currently {workspace.plan_id})</p> : null}
          </section>

          {pending ? (
            <section className="card mt-4 p-5" aria-live="polite">
              <p className="text-lg font-semibold" style={{ color: "var(--ok)" }}>Payment under review, usually activated within 24 hours</p>
              <p className="muted mt-2 text-sm">
                We received your UPI transaction ID {pending.utr} for {upiPlan(pending.plan_id)?.name ?? pending.plan_id} ({formatInr(pending.amount_inr)}).
                Your plan is activated after the payment is checked in the UPI account.
              </p>
              <Link className="btn secondary mt-4" href="/app/billing">Back to billing</Link>
            </section>
          ) : foundingLeft === 0 ? (
            <section className="card mt-4 p-5">
              <p>The Founding Member offer is sold out.</p>
              <Link className="btn mt-4" href="/pricing">See other plans</Link>
            </section>
          ) : (
            <>
              {latest && latest.status === "rejected" ? (
                <p className="banner mt-4 text-sm">
                  Your last payment (UTR {latest.utr}) was not approved{latest.admin_note ? `: ${latest.admin_note}` : ""}.
                  If you paid, contact kushalpuri120@gmail.com with your UTR.
                </p>
              ) : null}
              {latest && latest.status === "approved" ? (
                <p className="banner mt-4 text-sm">
                  Your last UPI payment was approved. Plan active until{" "}
                  {latest.plan_expires_at ? new Date(latest.plan_expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "the end of the period"}.
                </p>
              ) : null}
              <UpiCheckout
                planId={plan.id}
                planName={plan.name}
                period={period}
                amountLabel={formatInr(amount)}
                upiId={UPI_ID}
                payeeName={UPI_PAYEE_NAME}
                uri={uri}
                qrSvg={qrSvg}
              />
            </>
          )}
        </>
      )}

      <div className="mt-auto">
        <SiteFooter />
      </div>
    </main>
  );
}
