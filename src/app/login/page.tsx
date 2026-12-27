"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { safeNext } from "@/lib/next-path";
import { SiteFooter } from "@/components/SiteFooter";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    let response: Response;
    try {
      response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    } catch {
      setLoading(false);
      setError("Could not reach FlowPilot. Check your internet connection and try again.");
      return;
    }
    const data = await response.json().catch(() => ({}));
    setLoading(false);
    if ([502, 503, 504].includes(response.status)) {
      setError("The server is waking up or temporarily unavailable. Please wait a few seconds and try again.");
      return;
    }
    if (!response.ok) {
      setError(data.error || "Could not sign in");
      return;
    }
    router.push(safeNext(new URLSearchParams(window.location.search).get("next")));
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
      <h1 className="text-3xl font-semibold">Sign in</h1>
      <p className="muted mt-2">Use the email and password for your FlowPilot account.</p>
      <form className="card mt-6 flex flex-col gap-3 p-5" onSubmit={onSubmit}>
        <label className="text-sm">Email<input className="field mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="text-sm">Password<input className="field mt-1" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error ? <p className="text-sm" style={{ color: "var(--danger)" }}>{error}</p> : null}
        <button className="btn" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="muted mt-4 text-sm">No account? <Link href="/register">Create one</Link></p>
      <SiteFooter />
    </main>
  );
}
