"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { safeNext } from "@/lib/next-path";
import { SiteFooter } from "@/components/SiteFooter";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    let response: Response;
    try {
      response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, email, password, workspaceName }),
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
      setError(data.error || "Could not create the account");
      return;
    }
    router.push(safeNext(new URLSearchParams(window.location.search).get("next")));
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-8">
      <h1 className="text-3xl font-semibold">Create your account</h1>
      <p className="muted mt-2">A workspace is created with your account. You can invite people later.</p>
      <form className="card mt-6 flex flex-col gap-3 p-5" onSubmit={onSubmit}>
        <label className="text-sm">Your name<input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label className="text-sm">Email<input className="field mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="text-sm">Password<input className="field mt-1" type="password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        <label className="text-sm">Workspace name<input className="field mt-1" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="Optional" /></label>
        {error ? <p className="text-sm" style={{ color: "var(--danger)" }}>{error}</p> : null}
        <button className="btn" disabled={loading}>{loading ? "Creating…" : "Create account"}</button>
      </form>
      <p className="muted mt-4 text-sm">Already registered? <Link href="/login">Sign in</Link></p>
      <SiteFooter />
    </main>
  );
}
