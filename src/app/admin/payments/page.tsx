import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { SiteFooter } from "@/components/SiteFooter";
import { listAllPayments } from "@/lib/upi";
import { AdminPayments } from "./AdminPayments";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UPI payments · Admin · FlowPilot AI",
  robots: { index: false },
};

export default async function AdminPaymentsPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fadmin%2Fpayments");
  if (!user.is_platform_admin) {
    return (
      <main className="mx-auto max-w-md px-5 py-10">
        <h1 className="text-2xl font-semibold">Admin only</h1>
        <p className="muted mt-2">This page is only for FlowPilot admins.</p>
        <Link className="btn mt-4" href="/app">Back to app</Link>
      </main>
    );
  }
  const rows = await listAllPayments();
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col px-5 py-8">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="text-lg font-semibold">FlowPilot AI</Link>
        <Link className="btn secondary" href="/app/admin">Admin</Link>
      </header>
      <h1 className="mt-8 text-3xl font-semibold">UPI payment requests</h1>
      <p className="muted mt-2 text-sm">
        Check each UTR and amount in your GPay history before approving. Approving upgrades the customer&apos;s workspace right away.
      </p>
      <AdminPayments initial={JSON.parse(JSON.stringify(rows))} />
      <div className="mt-auto">
        <SiteFooter />
      </div>
    </main>
  );
}
