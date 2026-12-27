import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Offline · FlowPilot AI",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-start justify-center px-5 py-8">
      <p className="text-lg font-semibold">FlowPilot AI</p>
      <h1 className="mt-6 text-3xl font-semibold">You are offline</h1>
      <p className="muted mt-3 text-[15px] leading-7">
        FlowPilot needs an internet connection to load your workflows. Check your connection, then try again.
      </p>
      <Link className="btn mt-6" href="/">Try again</Link>
    </main>
  );
}
