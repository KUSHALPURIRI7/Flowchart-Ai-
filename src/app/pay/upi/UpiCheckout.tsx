"use client";

import { useState } from "react";

export function UpiCheckout(props: {
  planId: string;
  planName: string;
  period: string;
  amountLabel: string;
  upiId: string;
  payeeName: string;
  uri: string;
  qrSvg: string;
}) {
  const [copied, setCopied] = useState(false);
  const [utr, setUtr] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(props.upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy. Please type the UPI ID manually.");
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const clean = utr.replace(/\s+/g, "");
    if (!/^[0-9]{12}$/.test(clean)) {
      setError("Enter the 12-digit UPI transaction ID (UTR) shown in your payment app.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/upi/requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planId: props.planId, period: props.period, utr: clean }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not submit the payment.");
        setSaving(false);
        return;
      }
      setDone(true);
      window.location.reload();
    } catch {
      setError("Could not reach FlowPilot. Check your internet connection and try again.");
      setSaving(false);
    }
  }

  return (
    <>
      <section className="card mt-4 p-5">
        <h2 className="text-lg font-semibold">1. Pay {props.amountLabel} with any UPI app</h2>
        <p className="muted mt-1 text-sm">Scan the QR code with GPay, PhonePe, Paytm or any UPI app, or open your UPI app with the button.</p>
        <div className="mt-4 flex flex-col items-center gap-3">
          <div
            className="rounded-xl border bg-white p-2"
            style={{ borderColor: "var(--line)", width: 256, maxWidth: "100%" }}
            role="img"
            aria-label={`UPI QR code to pay ${props.amountLabel} to ${props.upiId}`}
            dangerouslySetInnerHTML={{ __html: props.qrSvg }}
          />
          <p className="text-sm">Pay to <strong>{props.payeeName}</strong></p>
          <a className="btn w-full sm:w-auto" href={props.uri}>Pay with UPI app</a>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm">UPI ID:</span>
          <code className="rounded-lg px-2 py-1 text-sm" style={{ background: "var(--blue-soft)", color: "var(--text)" }}>{props.upiId}</code>
          <button className="btn secondary" type="button" onClick={copyId}>{copied ? "Copied" : "Copy UPI ID"}</button>
        </div>
        <p className="muted mt-3 text-sm">Please pay exactly {props.amountLabel}. After paying, copy the 12-digit UPI transaction ID (UTR) from the payment receipt.</p>
      </section>

      <section className="card mt-4 p-5">
        <h2 className="text-lg font-semibold">2. Enter your UPI transaction ID</h2>
        <form className="mt-3 flex flex-col gap-3" onSubmit={submit}>
          <label className="text-sm">
            12-digit UPI transaction ID (UTR)
            <input
              className="field mt-1"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9 ]{12,14}"
              maxLength={14}
              placeholder="e.g. 412345678901"
              value={utr}
              onChange={(e) => setUtr(e.target.value)}
              required
            />
          </label>
          {error ? <p className="text-sm" style={{ color: "var(--danger)" }}>{error}</p> : null}
          <button className="btn" type="submit" disabled={saving || done}>{saving || done ? "Submitting…" : "I have paid, submit for review"}</button>
        </form>
        <p className="muted mt-3 text-sm">
          Your payment is checked by hand. Payment under review, usually activated within 24 hours.
        </p>
      </section>
    </>
  );
}
