import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { configuredProviders } from "@/lib/ai/providers";

export const metadata: Metadata = {
  title: "Pricing · FlowPilot AI",
  description: "FlowPilot AI plans and prices in USD. Payments coming soon.",
};

const PLANS = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    audience: "For trying FlowPilot.",
    limits: ["3 workflows", "100 runs per month", "2 members", "20 AI requests per day"],
  },
  {
    name: "Starter",
    price: "$5",
    period: "per month",
    annual: "$50 per year (pay for 10 months, get 12)",
    audience: "For individuals.",
    limits: ["15 workflows", "2,000 runs per month", "1 member", "100 AI requests per day"],
  },
  {
    name: "Pro",
    price: "$15",
    period: "per month",
    annual: "$150 per year (pay for 10 months, get 12)",
    audience: "For freelancers and power users.",
    limits: ["50 workflows", "20,000 runs per month", "3 members", "400 AI requests per day"],
  },
  {
    name: "Business",
    price: "$49",
    period: "per month",
    annual: "$490 per year (pay for 10 months, get 12)",
    audience: "For companies.",
    limits: ["200 workflows", "100,000 runs per month", "Up to 5 team seats", "1,500 AI requests per day", "Priority support"],
  },
  {
    name: "Team",
    price: "$99",
    period: "per month",
    annual: "$990 per year (pay for 10 months, get 12)",
    audience: "For larger teams.",
    limits: ["500 workflows", "250,000 runs per month", "Up to 15 team seats", "5,000 AI requests per day", "Priority support"],
  },
];

export const dynamic = "force-dynamic";

export default function PricingPage() {
  const aiLive = configuredProviders().length > 0;
  return (
    <LegalPage title="Pricing">
      <p className="muted">
        All prices are in US dollars (USD). Payments are not open yet, so nothing is charged today.
        Every account currently uses the Free plan.
      </p>

      <section className="card p-5" aria-labelledby="founding">
        <p className="text-sm font-medium" style={{ color: "var(--blue, #2563eb)" }}>Limited to the first 100 customers</p>
        <h2 id="founding" className="mt-1 text-xl font-semibold">Founding Member</h2>
        <p className="mt-2 text-2xl font-semibold">$29 <span className="muted text-base font-normal">one-time, for 1 year of Pro access</span></p>
        <p className="muted mt-2 text-sm">
          An early-access offer for the first 100 customers only. After the year ends, the account moves to the Free plan
          unless a paid plan is chosen. It does not renew automatically.
        </p>
        <button className="btn mt-4" type="button" disabled>Payments coming soon</button>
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
            <ul className="mt-3 list-disc pl-5 text-sm">
              {plan.limits.map((limit) => <li key={limit}>{limit}</li>)}
            </ul>
            <div className="mt-auto pt-4">
              {plan.name === "Free" ? (
                <a className="btn secondary" href="/register">Start free</a>
              ) : (
                <button className="btn" type="button" disabled>Payments coming soon</button>
              )}
            </div>
          </section>
        ))}
      </div>

      <p className="muted text-sm">
        Annual billing on every monthly plan: pay for 10 months and get 12 months of access (2 months free).
        {aiLive
          ? "AI features use a configured free-tier AI provider."
          : "AI features run in labeled demo mode until an AI provider key is configured."}
        Questions: <a className="underline" href="mailto:kushalpuri120@gmail.com">kushalpuri120@gmail.com</a>.
      </p>
    </LegalPage>
  );
}
