import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Pricing · FlowPilot AI",
  description: "FlowPilot AI plans and prices in USD and INR. UPI payments for customers in India.",
};

const PLANS = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    period: "forever",
    audience: "For trying FlowPilot.",
    limits: ["3 workflows", "100 runs per month", "2 members", "20 AI requests per day"],
  },
  {
    id: "starter",
    name: "Starter",
    price: "$5",
    period: "per month",
    annual: "$50 per year (pay for 10 months, get 12)",
    inr: "₹449 per month",
    inrAnnual: "₹4,490 per year",
    audience: "For individuals.",
    limits: ["15 workflows", "2,000 runs per month", "1 member", "100 AI requests per day"],
  },
  {
    id: "pro",
    name: "Pro",
    price: "$15",
    period: "per month",
    annual: "$150 per year (pay for 10 months, get 12)",
    inr: "₹1,399 per month",
    inrAnnual: "₹13,990 per year",
    audience: "For freelancers and power users.",
    limits: ["50 workflows", "20,000 runs per month", "3 members", "400 AI requests per day"],
  },
  {
    id: "business",
    name: "Business",
    price: "$49",
    period: "per month",
    annual: "$490 per year (pay for 10 months, get 12)",
    inr: "₹4,499 per month",
    inrAnnual: "₹44,990 per year",
    audience: "For companies.",
    limits: ["200 workflows", "100,000 runs per month", "Up to 5 team seats", "1,500 AI requests per day", "Priority support"],
  },
  {
    id: "team",
    name: "Team",
    price: "$99",
    period: "per month",
    annual: "$990 per year (pay for 10 months, get 12)",
    inr: "₹9,199 per month",
    inrAnnual: "₹91,990 per year",
    audience: "For larger teams.",
    limits: ["500 workflows", "250,000 runs per month", "Up to 15 team seats", "5,000 AI requests per day", "Priority support"],
  },
];

function UpiButtons({ planId, founding }: { planId: string; founding?: boolean }) {
  if (founding) {
    return (
      <div className="mt-4 flex flex-wrap gap-2">
        <a className="btn" href="/pay/upi?plan=founding&period=once">Pay with UPI · ₹2,699</a>
        <button className="btn secondary" type="button" disabled>Card payments coming soon</button>
      </div>
    );
  }
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <a className="btn" href={`/pay/upi?plan=${planId}&period=monthly`}>Pay with UPI (monthly)</a>
      <a className="btn secondary" href={`/pay/upi?plan=${planId}&period=annual`}>Pay with UPI (annual)</a>
      <button className="btn secondary" type="button" disabled>Card payments coming soon</button>
    </div>
  );
}

export default function PricingPage() {
  return (
    <LegalPage title="Pricing">
      <p className="muted">
        Prices are shown in US dollars (USD) and Indian rupees (INR).
        UPI payments for customers in India. Card payments for international customers coming soon.
      </p>

      <section className="card p-5" aria-labelledby="founding">
        <p className="text-sm font-medium" style={{ color: "var(--blue, #2563eb)" }}>Limited to the first 100 customers</p>
        <h2 id="founding" className="mt-1 text-xl font-semibold">Founding Member</h2>
        <p className="mt-2 text-2xl font-semibold">$29 <span className="muted text-base font-normal">one-time, for 1 year of Pro access</span></p>
        <p className="mt-1 text-base font-medium">₹2,699 one-time with UPI (India)</p>
        <p className="muted mt-2 text-sm">
          An early-access offer for the first 100 customers only. After the year ends, the account moves to the Free plan
          unless a paid plan is chosen. It does not renew automatically.
        </p>
        <UpiButtons planId="founding" founding />
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        {PLANS.map((plan) => (
          <section key={plan.name} className="card flex flex-col p-5">
            <h2 className="text-xl font-semibold">{plan.name}</h2>
            <p className="muted text-sm">{plan.audience}</p>
            <p className="mt-3 text-2xl font-semibold">
              {plan.price} <span className="muted text-base font-normal">{plan.period}</span>
            </p>
            {plan.annual ? <p className="muted mt-1 text-sm">Annual: {plan.annual}</p> : null}
            {plan.inr ? (
              <p className="mt-1 text-base font-medium">
                {plan.inr} with UPI <span className="muted text-sm font-normal">· annual {plan.inrAnnual}</span>
              </p>
            ) : null}
            <ul className="mt-3 list-disc pl-5 text-sm">
              {plan.limits.map((limit) => <li key={limit}>{limit}</li>)}
            </ul>
            <div className="mt-auto pt-2">
              {plan.id === "free" ? (
                <a className="btn secondary mt-4" href="/register">Start free</a>
              ) : (
                <UpiButtons planId={plan.id} />
              )}
            </div>
          </section>
        ))}
      </div>

      <p className="muted text-sm">
        Annual billing on every monthly plan: pay for 10 months and get 12 months of access (2 months free).
        UPI payments are checked by hand after you submit your UPI transaction ID, and are usually activated within 24 hours.
        UPI plans do not renew automatically.
        AI features use a free-tier AI provider when one is configured, and run in labeled demo mode only when none is.
        Questions: <a className="underline" href="mailto:kushalpuri120@gmail.com">kushalpuri120@gmail.com</a>.
      </p>
    </LegalPage>
  );
}
