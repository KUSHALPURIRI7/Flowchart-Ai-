import { applyBillingEvent, verifyRazorpay, verifyStandardWebhook, type BillingProviderId } from "@/lib/billing";
import { error, json } from "@/lib/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  if (provider !== "dodo" && provider !== "razorpay" && provider !== "polar") {
    return error("Unknown billing provider", 404);
  }
  const raw = await request.text();
  if (raw.length > 200_000) return error("Payload too large", 413);

  if (provider === "razorpay") {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "";
    const signature = request.headers.get("x-razorpay-signature") ?? "";
    if (!verifyRazorpay(raw, signature, secret)) return error("Invalid signature", 401);
  } else {
    const secret =
      provider === "dodo"
        ? process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() ?? ""
        : process.env.POLAR_WEBHOOK_SECRET?.trim() ?? "";
    if (!verifyStandardWebhook(raw, request.headers, secret)) return error("Invalid signature", 401);
  }

  const event = JSON.parse(raw) as Record<string, unknown>;
  const parsed = extract(provider, event, request.headers);
  await applyBillingEvent({
    provider: provider as BillingProviderId,
    eventId: parsed.eventId,
    workspaceId: parsed.workspaceId,
    planId: parsed.planId,
    status: parsed.status,
    subscriptionId: parsed.subscriptionId,
    payload: event,
  });
  return json({ received: true });
}

function extract(
  provider: string,
  event: Record<string, unknown>,
  headers: Headers,
): {
  eventId: string;
  workspaceId: string | null;
  planId: string | null;
  status: string;
  subscriptionId: string | null;
} {
  if (provider === "razorpay") {
    const payload = event.payload as { subscription?: { entity?: Record<string, unknown> } } | undefined;
    const entity = payload?.subscription?.entity ?? {};
    const notes = (entity.notes ?? {}) as Record<string, string>;
    return {
      eventId: headers.get("x-razorpay-event-id") || String(event.event ?? "") + String(entity.id ?? ""),
      workspaceId: notes.workspace_id ?? null,
      planId: notes.plan_id ?? null,
      status: String(event.event ?? entity.status ?? ""),
      subscriptionId: entity.id ? String(entity.id) : null,
    };
  }
  const data = (event.data ?? event) as Record<string, unknown>;
  const metadata = (data.metadata ?? {}) as Record<string, string>;
  return {
    eventId: headers.get("webhook-id") || String(event.id ?? event.type ?? ""),
    workspaceId: metadata.workspace_id ?? (typeof data.external_customer_id === "string" ? data.external_customer_id : null),
    planId: metadata.plan_id ?? null,
    status: String(event.type ?? data.status ?? ""),
    subscriptionId: data.subscription_id ? String(data.subscription_id) : data.id ? String(data.id) : null,
  };
}
