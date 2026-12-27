import Link from "next/link";
import { configuredProviders } from "@/lib/ai/providers";
import { SiteFooter } from "@/components/SiteFooter";

export const dynamic = "force-dynamic";

export default function LandingPage() {
  const aiLive = configuredProviders().length > 0;
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col px-5 py-8">
      <header className="flex items-center justify-between gap-3">
        <strong className="text-lg">FlowPilot AI</strong>
        <div className="flex gap-2">
          <Link className="btn secondary" href="/pricing">Pricing</Link>
          <Link className="btn secondary" href="/login">Sign in</Link>
          <Link className="btn" href="/register">Create account</Link>
        </div>
      </header>
      <section className="mt-16 max-w-3xl">
        <p className="muted text-sm uppercase tracking-[0.16em]">Workflow automation</p>
        <h1 className="mt-3 text-4xl font-semibold leading-tight sm:text-5xl">
          Describe your work. Build your workflow. Automate the repetitive.
        </h1>
        <p className="muted mt-5 max-w-2xl text-lg">
          FlowPilot turns a plain-language description into a workflow you can edit, test, and activate.
          It is built for owners, agencies, and teams who do not want to write automation code.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link className="btn" href="/register">Start free</Link>
          <Link className="btn secondary" href="/login">I already have an account</Link>
        </div>
      </section>
      <section className="mt-14 grid gap-4 sm:grid-cols-3">
        {[
          ["Describe", "Say what should happen when a form arrives, a week starts, or a webhook fires."],
          ["Review", "Edit every step, see what is missing, and test with sample data before anything runs."],
          ["Run", "Activate only after confirmation. History shows what ran, what failed, and why."],
        ].map(([title, body]) => (
          <article key={title} className="card p-5">
            <h2 className="font-semibold">{title}</h2>
            <p className="muted mt-2 text-sm">{body}</p>
          </article>
        ))}
      </section>
      <p className="muted mt-10 text-sm">
        {aiLive
          ? "AI features use a configured free-tier AI provider."
          : "No AI provider key is configured, so the builder runs in labeled demo mode."}
        Payments stay off until a billing provider is configured.
      </p>
      <SiteFooter />
    </main>
  );
}
