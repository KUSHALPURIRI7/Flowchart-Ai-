import { createHmac, timingSafeEqual } from "node:crypto";
import { sql, sqlOne } from "./db";
import { id } from "./ids";

export type BillingProviderId = "dodo" | "razorpay" | "polar";

export type CheckoutInput = {
  workspaceId: string;
  planId: string;
  email: string;
  name: string;
  successUrl: string;
};

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function billingStatus(): {
  configured: boolean;
  provider: BillingProviderId | null;
  message: string;
  providers: Array<{ id: BillingProviderId; configured: boolean; role: string }>;
} {
  const providers = [
    { id: "dodo" as const, configured: dodoReady(), role: "Primary merchant of record" },
    { id: "razorpay" as const, configured: razorpayReady(), role: "Subscriptions" },
    { id: "polar" as const, configured: polarReady(), role: "Alternative merchant of record" },
  ];
  const requested = (env("BILLING_PROVIDER") || "dodo") as BillingProviderId;
  const chosen = providers.find((item) => item.id === requested && item.configured)
    ?? providers.find((item) => item.configured)
    ?? null;
  return {
    configured: Boolean(chosen),
    provider: chosen?.id ?? null,
    message: chosen
      ? `Checkout is available through ${chosen.id}.`
      : "Payments are not configured yet. Plans stay on Free until a provider key, webhook secret, and plan IDs are added.",
    providers,
  };
}

function dodoReady(): boolean {
  return Boolean(
    env("DODO_PAYMENTS_API_KEY") &&
      env("DODO_PAYMENTS_WEBHOOK_KEY") &&
      env("DODO_PRODUCT_STARTER") &&
      env("DODO_PRODUCT_PRO") &&
      env("DODO_PRODUCT_BUSINESS"),
  );
}

function razorpayReady(): boolean {
  return Boolean(
    env("RAZORPAY_KEY_ID") &&
      env("RAZORPAY_KEY_SECRET") &&
      env("RAZORPAY_WEBHOOK_SECRET") &&
      env("RAZORPAY_PLAN_STARTER") &&
      env("RAZORPAY_PLAN_PRO") &&
      env("RAZORPAY_PLAN_BUSINESS"),
  );
}

function polarReady(): boolean {
  return Boolean(
    env("POLAR_ACCESS_TOKEN") &&
      env("POLAR_WEBHOOK_SECRET") &&
      env("POLAR_PRODUCT_STARTER") &&
      env("POLAR_PRODUCT_PRO") &&
      env("POLAR_PRODUCT_BUSINESS"),
  );
}

function productFor(provider: BillingProviderId, planId: string): string {
  const map: Record<string, string> = {
    starter: provider === "dodo" ? "DODO_PRODUCT_STARTER" : provider === "razorpay" ? "RAZORPAY_PLAN_STARTER" : "POLAR_PRODUCT_STARTER",
    pro: provider === "dodo" ? "DODO_PRODUCT_PRO" : provider === "razorpay" ? "RAZORPAY_PLAN_PRO" : "POLAR_PRODUCT_PRO",
    business: provider === "dodo" ? "DODO_PRODUCT_BUSINESS" : provider === "razorpay" ? "RAZORPAY_PLAN_BUSINESS" : "POLAR_PRODUCT_BUSINESS",
  };
  return env(map[planId] ?? "");
}

export async function createCheckout(input: CheckoutInput): Promise<{ url: string; provider: BillingProviderId }> {
  const status = billingStatus();
  if (!status.configured || !status.provider) {
    throw Object.assign(new Error(status.message), { status: 409 });
  }
  if (!["starter", "pro", "business"].includes(input.planId)) {
    throw Object.assign(new Error("Choose a paid plan"), { status: 400 });
  }
  if (status.provider === "dodo") return { url: await dodoCheckout(input), provider: "dodo" };
  if (status.provider === "razorpay") return { url: await razorpayCheckout(input), provider: "razorpay" };
  return { url: await polarCheckout(input), provider: "polar" };
}

async function dodoCheckout(input: CheckoutInput): Promise<string> {
  const key = env("DODO_PAYMENTS_API_KEY");
  const base = key.startsWith("dodo_live_") ? "https://live.dodopayments.com" : "https://test.dodopayments.com";
  const response = await fetch(`${base}/checkouts`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      product_cart: [{ product_id: productFor("dodo", input.planId), quantity: 1 }],
      customer: { email: input.email, name: input.name },
      return_url: input.successUrl,
      metadata: { workspace_id: input.workspaceId, plan_id: input.planId },
    }),
  });
  if (!response.ok) throw new Error("Dodo Payments could not create a checkout");
  const data = (await response.json()) as { checkout_url?: string };
  if (!data.checkout_url) throw new Error("Dodo Payments did not return a checkout link");
  return data.checkout_url;
}

async function razorpayCheckout(input: CheckoutInput): Promise<string> {
  const auth = Buffer.from(`${env("RAZORPAY_KEY_ID")}:${env("RAZORPAY_KEY_SECRET")}`).toString("base64");
  const response = await fetch("https://api.razorpay.com/v1/subscriptions", {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
    body: JSON.stringify({
      plan_id: productFor("razorpay", input.planId),
      total_count: 12,
      customer_notify: 1,
      notes: { workspace_id: input.workspaceId, plan_id: input.planId },
    }),
  });
  if (!response.ok) throw new Error("Razorpay could not create a subscription");
  const data = (await response.json()) as { short_url?: string };
  if (!data.short_url) throw new Error("Razorpay did not return a hosted checkout link");
  return data.short_url;
}

async function polarCheckout(input: CheckoutInput): Promise<string> {
  const sandbox = env("POLAR_SERVER") === "sandbox";
  const base = sandbox ? "https://sandbox-api.polar.sh" : "https://api.polar.sh";
  const response = await fetch(`${base}/v1/checkouts/`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env("POLAR_ACCESS_TOKEN")}`,
      "content-type": "application/json",
      "Polar-Version": "2026-10",
    },
    body: JSON.stringify({
      products: [productFor("polar", input.planId)],
      external_customer_id: input.workspaceId,
      customer_email: input.email,
      success_url: input.successUrl,
      metadata: { workspace_id: input.workspaceId, plan_id: input.planId },
    }),
  });
  if (!response.ok) throw new Error("Polar could not create a checkout");
  const data = (await response.json()) as { url?: string };
  if (!data.url) throw new Error("Polar did not return a checkout link");
  return data.url;
}

function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyStandardWebhook(raw: string, headers: Headers, secret: string): boolean {
  const idHeader = headers.get("webhook-id") ?? "";
  const timestamp = headers.get("webhook-timestamp") ?? "";
  const signature = headers.get("webhook-signature") ?? "";
  if (!idHeader || !timestamp || !signature || !secret) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) return false;
  const keys = standardKeys(secret);
  const signed = `${idHeader}.${timestamp}.${raw}`;
  const candidates = signature.split(" ").map((part) => part.replace(/^v1,/, ""));
  return keys.some((key) => {
    const digest = createHmac("sha256", key).update(signed).digest("base64");
    return candidates.some((candidate) => safeEqualHex(candidate, digest));
  });
}

function standardKeys(secret: string): Buffer[] {
  const keys: Buffer[] = [];
  if (secret.startsWith("whsec_")) {
    try {
      keys.push(Buffer.from(secret.slice("whsec_".length), "base64"));
    } catch {
      /* ignore */
    }
    keys.push(Buffer.from(secret, "utf8"));
  } else {
    keys.push(Buffer.from(secret, "utf8"));
    try {
      keys.push(Buffer.from(secret, "base64"));
    } catch {
      /* ignore */
    }
  }
  return keys;
}

export function verifyRazorpay(raw: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const digest = createHmac("sha256", secret).update(raw).digest("hex");
  return safeEqualHex(digest, signature);
}

export async function applyBillingEvent(input: {
  provider: BillingProviderId;
  eventId: string;
  workspaceId: string | null;
  planId: string | null;
  status: string;
  subscriptionId: string | null;
  payload: unknown;
}): Promise<void> {
  const existing = await sqlOne("select id from billing_events where provider = $1 and event_id = $2", [
    input.provider,
    input.eventId,
  ]);
  if (existing) return;
  await sql(
    `insert into billing_events (id, provider, event_id, workspace_id, payload)
     values ($1,$2,$3,$4,$5::jsonb)`,
    [id(), input.provider, input.eventId, input.workspaceId, JSON.stringify(input.payload)],
  );
  if (!input.workspaceId || !input.planId) return;
  const active = /activ/i.test(input.status) || input.status === "authenticated";
  const ended = ["cancelled", "canceled", "expired", "revoked", "subscription.cancelled", "subscription.revoked"].some(
    (item) => input.status.includes(item.replace("subscription.", "")) || input.status === item,
  );
  const planId = ended ? "free" : active ? input.planId : null;
  if (!planId) return;
  await sql("update workspaces set plan_id = $2, updated_at = now() where id = $1", [input.workspaceId, planId]);
  await sql(
    `insert into workspace_subscriptions (id, workspace_id, provider, provider_subscription_id, plan_id, status)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (workspace_id) do update set
       provider = excluded.provider,
       provider_subscription_id = excluded.provider_subscription_id,
       plan_id = excluded.plan_id,
       status = excluded.status,
       updated_at = now()`,
    [id(), input.workspaceId, input.provider, input.subscriptionId, planId, ended ? "ended" : "active"],
  );
}
