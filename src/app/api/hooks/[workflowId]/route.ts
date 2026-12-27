import { sqlOne } from "@/lib/db";
import { sha256, safeEqual } from "@/lib/crypto";
import { error, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { processDueJobs, startExecution } from "@/lib/workflow/engine";
import { assertLimit } from "@/lib/plans";

function presentedSecret(request: Request): string {
  const header = request.headers.get("x-flowpilot-secret") ?? "";
  if (header) return header;
  const auth = request.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return "";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workflowId: string }> },
) {
  const { workflowId } = await context.params;
  const limited = await rateLimit(`hook:${workflowId}`, 60, 60_000);
  if (!limited.ok) return error("Too many webhook calls", 429);

  const workflow = await sqlOne<{
    id: string;
    workspace_id: string;
    status: string;
    trigger_type: string | null;
    webhook_secret_hash: string | null;
    current_version: number;
    plan_id: string;
  }>(
    `select w.id, w.workspace_id, w.status, w.trigger_type, w.webhook_secret_hash, w.current_version, s.plan_id
     from workflows w join workspaces s on s.id = w.workspace_id
     where w.id = $1`,
    [workflowId],
  );
  if (!workflow || workflow.status !== "active" || (workflow.trigger_type !== "webhook" && workflow.trigger_type !== "form")) {
    return error("Webhook is not active", 404);
  }

  const secret = presentedSecret(request);
  if (!workflow.webhook_secret_hash || !secret || !safeEqual(sha256(secret), workflow.webhook_secret_hash)) {
    return error("Invalid webhook secret", 401);
  }

  const raw = await request.text();
  if (raw.length > 100_000) return error("Payload too large", 413);
  let payload: Record<string, unknown> = {};
  try {
    payload = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return error("Webhook body must be JSON", 400);
  }

  try {
    await assertLimit(workflow.workspace_id, workflow.plan_id, "executions");
  } catch (err) {
    return error(err instanceof Error ? err.message : "Plan limit reached", 402);
  }

  const idempotency =
    request.headers.get("idempotency-key") ||
    request.headers.get("x-flowpilot-delivery") ||
    sha256(`${workflowId}:${raw}`).slice(0, 32);

  const started = await startExecution({
    workspaceId: workflow.workspace_id,
    workflowId: workflow.id,
    version: workflow.current_version,
    triggerType: "webhook",
    payload,
    idempotencyKey: idempotency,
    isTest: false,
  });
  await processDueJobs(5);
  return json({ executionId: started.id, duplicate: started.duplicate });
}
