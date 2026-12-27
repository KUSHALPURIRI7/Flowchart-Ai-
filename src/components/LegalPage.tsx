import Link from "next/link";
import { SiteFooter } from "./SiteFooter";

export function LegalPage({ title, updated, children }: { title: string; updated?: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col px-5 py-8">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="text-lg font-semibold">FlowPilot AI</Link>
        <div className="flex gap-2">
          <Link className="btn secondary" href="/login">Sign in</Link>
          <Link className="btn" href="/register">Create account</Link>
        </div>
      </header>
      <article className="legal mt-10 flex flex-col gap-4 text-[15px] leading-7">
        <h1 className="text-3xl font-semibold">{title}</h1>
        {updated ? <p className="muted text-sm">Last updated: {updated}</p> : null}
        {children}
      </article>
      <div className="mt-auto">
        <SiteFooter />
      </div>
    </main>
  );
}
