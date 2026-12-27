import { NextResponse } from "next/server";
import { sql, sqlOne } from "@/lib/db";
import {
  authenticate,
  clearSessionCookie,
  createSession,
  createUser,
  destroySession,
  readSessionCookie,
  requireUser,
  sessionCookie,
  type SessionUser,
} from "@/lib/auth";
import { requireMembership, type Role } from "@/lib/access";
import { assertSameOrigin, clientIp, error, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { id, slugify, token } from "@/lib/ids";
import { sha256, encryptSecret } from "@/lib/crypto";
import { ensureSeed } from "@/lib/seed";
import { loadWorkflow, saveGraph } from "@/lib/workflows";
import { validateGraph, consequential, explainGraph } from "@/lib/workflow/validate";
import type { WorkflowGraph } from "@/lib/workflow/types";
import { processDueJobs, startExecution, nextCronDate } from "@/lib/workflow/engine";
import { recoverIfDue } from "@/lib/recovery";
import { generateWorkflow, assistantReply } from "@/lib/ai/generate";
import { configuredProviders } from "@/lib/ai/providers";
import { assertLimit, dayPeriod, listPlans, monthPeriod, recordUsage, usageCount } from "@/lib/plans";
import { CONNECTORS } from "@/lib/integrations";
import { billingStatus, createCheckout } from "@/lib/billing";
import {
  expireUpiPlans,
  listAllPayments,
  listUserPayments,
  reviewPayment,
  submitPayment,
} from "@/lib/upi";

type Ctx = { params: Promise<{ path: string[] }> };

function fail(err: unknown): NextResponse {
  const status = typeof err === "object" && err && "status" in err ? Number((err as { status: number }).status) : 500;
  const message = err instanceof Error ? err.message : "Something went wrong";
  if (status >= 500) console.error(message);
  return error(status >= 500 ? "Something went wrong" : message, status >= 400 ? status : 500);
}

async function workspaceIdFrom(request: Request, user: SessionUser): Promise<string> {
  const url = new URL(request.url);
  const requested = url.searchParams.get("workspaceId") || request.headers.get("x-workspace-id");
  if (requested) {
    await requireMembership(user, requested);
    return requested;
  }
  const first = await sqlOne<{ workspace_id: string }>(
    "select workspace_id from workspace_members where user_id = $1 order by created_at asc limit 1",
    [user.id],
  );
  if (!first) {
    throw Object.assign(new Error("Create a workspace first"), { status: 400 });
  }
  return first.workspace_id;
}

export async function GET(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function POST(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function PATCH(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function DELETE(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}

async function handle(request: Request, ctx: Ctx): Promise<NextResponse> {
  try {
    const { path } = await ctx.params;
    const route = path.join("/");
    if (route === "health") return await healthCheck();
    await ensureSeed();
    const csrf = assertSameOrigin(request);
    const publicWrite = route === "auth/login" || route === "auth/register";
    if (csrf && !publicWrite) return csrf;
    if (request.method !== "GET") {
      const limited = await rateLimit(`ip:${clientIp(request)}:${route}`, 40, 60_000);
      if (!limited.ok) return error("Too many requests", 429, { retryAfter: limited.retryAfter });
    }

    if (route === "auth/register" && request.method === "POST") return await register(request);
    if (route === "auth/login" && request.method === "POST") return await login(request);
    if (route === "auth/logout" && request.method === "POST") return await logout(request);
    if (route === "plans" && request.method === "GET") return json({ plans: await listPlans(), billing: billingStatus() });

    const user = await requireUser(request);
    await expireUpiPlans();
    await recoverIfDue();
    await processDueJobs(5);

    if (route === "me") return await me(user);
    if (route === "workspaces" && request.method === "GET") return await listWorkspaces(user);
    if (route === "workspaces" && request.method === "POST") return await createWorkspace(request, user);
    if (route === "dashboard") return await dashboard(request, user);
    if (route === "workflows" && request.method === "GET") return await listWorkflows(request, user);
    if (route === "workflows" && request.method === "POST") return await createWorkflow(request, user);
    if (path[0] === "workflows" && path[1] && !path[2] && request.method === "GET") {
      return await getWorkflow(request, user, path[1]);
    }
    if (path[0] === "workflows" && path[1] && !path[2] && request.method === "PATCH") {
      return await updateWorkflow(request, user, path[1]);
    }
    if (path[0] === "workflows" && path[1] && path[2] === "test" && request.method === "POST") {
      return await testWorkflow(request, user, path[1]);
    }
    if (path[0] === "workflows" && path[1] && path[2] === "activate" && request.method === "POST") {
      return await activateWorkflow(request, user, path[1]);
    }
    if (path[0] === "workflows" && path[1] && path[2] === "pause" && request.method === "POST") {
      return await setWorkflowStatus(request, user, path[1], "paused");
    }
    if (route === "ai/generate" && request.method === "POST") return await aiGenerate(request, user);
    if (route === "ai/chat" && request.method === "POST") return await aiChat(request, user);
    if (route === "ai/status") {
      return json({
        live: configuredProviders().length > 0,
        providers: configuredProviders(),
        defaultModel: "gemini-3.5-flash-lite",
        message:
          configuredProviders().length > 0
            ? "Free-tier providers are configured. Paid models are not used."
            : "No AI provider is configured. Demo mode uses fixed rules and is labeled as demo.",
      });
    }
    if (route === "templates") return await templates();
    if (path[0] === "templates" && path[1] && path[2] === "use" && request.method === "POST") {
      return await applyTemplate(request, user, path[1]);
    }
    if (route === "integrations" && request.method === "GET") return await integrations(request, user);
    if (path[0] === "integrations" && path[1] && request.method === "POST") {
      return await saveIntegration(request, user, path[1]);
    }
    if (route === "executions" && request.method === "GET") return await executions(request, user);
    if (path[0] === "executions" && path[1] && request.method === "GET") return await executionDetail(request, user, path[1]);
    if (path[0] === "executions" && path[1] && path[2] === "approve" && request.method === "POST") {
      return await approveExecution(request, user, path[1]);
    }
    if (route === "analytics") return await analytics(request, user);
    if (route === "team" && request.method === "GET") return await team(request, user);
    if (route === "team/invite" && request.method === "POST") return await invite(request, user);
    if (route === "team/accept" && request.method === "POST") return await acceptInvite(request, user);
    if (path[0] === "team" && path[1] && request.method === "PATCH") return await updateMember(request, user, path[1]);
    if (route === "activity") return await activity(request, user);
    if (route === "notifications") return await notifications(request, user);
    if (route === "settings" && request.method === "PATCH") return await updateSettings(request, user);
    if (route === "billing" && request.method === "GET") return await billing(request, user);
    if (route === "billing/checkout" && request.method === "POST") return await checkout(request, user);
    if (route === "sample-data" && request.method === "POST") return await sampleData(request, user);
    if (route === "upi/requests" && request.method === "GET") return json({ requests: await listUserPayments(user.id) });
    if (route === "upi/requests" && request.method === "POST") return await submitUpi(request, user);
    if (route === "admin/payments" && request.method === "GET") {
      if (!user.is_platform_admin) return error("Admin only", 403);
      return json({ requests: await listAllPayments() });
    }
    if (path[0] === "admin" && path[1] === "payments" && path[2] && path[3] && request.method === "POST") {
      return await reviewUpi(request, user, path[2], path[3]);
    }
    if (route === "admin" && request.method === "GET") return await admin(user);
    if (route === "admin/plans" && request.method === "PATCH") return await adminPlans(request, user);
    return error("Not found", 404);
  } catch (err) {
    return fail(err);
  }
}

async function register(request: Request) {
  const body = await readJson<{ email?: string; password?: string; name?: string; workspaceName?: string }>(request);
  const email = String(body.email ?? "");
  const password = String(body.password ?? "");
  const name = String(body.name ?? "").trim();
  if (!email.includes("@") || password.length < 10 || name.length < 2) {
    return error("Enter a name, a valid email, and a password of at least 10 characters.");
  }
  const user = await createUser({ email, password, name });
  const workspaceId = id();
  const workspaceName = String(body.workspaceName ?? `${name}'s workspace`).slice(0, 80);
  await sql(
    `insert into workspaces (id, name, slug, owner_id) values ($1,$2,$3,$4)`,
    [workspaceId, workspaceName, slugify(workspaceName), user.id],
  );
  await sql(
    `insert into workspace_members (id, workspace_id, user_id, role) values ($1,$2,$3,'owner')`,
    [id(), workspaceId, user.id],
  );
  await audit({ workspaceId, actorUserId: user.id, action: "workspace.created", targetId: workspaceId });
  const session = await createSession(user.id);
  const response = json({ user, workspaceId });
  response.headers.set("set-cookie", sessionCookie(session, request));
  return response;
}

async function login(request: Request) {
  const body = await readJson<{ email?: string; password?: string }>(request);
  const limited = await rateLimit(`login:${String(body.email ?? "").toLowerCase()}`, 8, 15 * 60_000);
  if (!limited.ok) return error("Too many sign-in attempts. Try again later.", 429);
  const user = await authenticate(String(body.email ?? ""), String(body.password ?? ""));
  if (!user) return error("Email or password is incorrect", 401);
  const session = await createSession(user.id);
  const response = json({ user });
  response.headers.set("set-cookie", sessionCookie(session, request));
  return response;
}

async function logout(request: Request) {
  await destroySession(readSessionCookie(request));
  const response = json({ ok: true });
  response.headers.set("set-cookie", clearSessionCookie());
  return response;
}

async function me(user: SessionUser) {
  const workspaces = await sql(
    `select w.id, w.name, w.plan_id, w.timezone, w.currency, w.sample_data, m.role
     from workspace_members m join workspaces w on w.id = m.workspace_id
     where m.user_id = $1 order by w.created_at`,
    [user.id],
  );
  return json({ user, workspaces, ai: { live: configuredProviders().length > 0, providers: configuredProviders() } });
}

async function listWorkspaces(user: SessionUser) {
  return me(user);
}

async function createWorkspace(request: Request, user: SessionUser) {
  const body = await readJson<{ name?: string }>(request);
  const name = String(body.name ?? "").trim();
  if (name.length < 2) return error("Workspace name is required");
  const workspaceId = id();
  await sql(`insert into workspaces (id, name, slug, owner_id) values ($1,$2,$3,$4)`, [
    workspaceId,
    name.slice(0, 80),
    slugify(name),
    user.id,
  ]);
  await sql(`insert into workspace_members (id, workspace_id, user_id, role) values ($1,$2,$3,'owner')`, [
    id(),
    workspaceId,
    user.id,
  ]);
  await audit({ workspaceId, actorUserId: user.id, action: "workspace.created" });
  return json({ id: workspaceId });
}

async function dashboard(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId);
  const counts = await sqlOne<{
    total: string;
    active: string;
    succeeded: string;
    failed: string;
    minutes: string;
  }>(
    `select
      (select count(*)::text from workflows where workspace_id = $1) as total,
      (select count(*)::text from workflows where workspace_id = $1 and status = 'active') as active,
      (select count(*)::text from workflow_executions where workspace_id = $1 and status = 'succeeded' and is_sample = false and is_test = false) as succeeded,
      (select count(*)::text from workflow_executions where workspace_id = $1 and status = 'failed' and is_sample = false and is_test = false) as failed,
      (select coalesce(sum(w.estimated_minutes_saved),0)::text
         from workflow_executions e join workflows w on w.id = e.workflow_id
         where e.workspace_id = $1 and e.status = 'succeeded' and e.is_test = false and e.is_sample = false) as minutes`,
    [workspaceId],
  );
  const recent = await sql(
    `select e.id, e.status, e.started_at, e.is_test, e.is_sample, w.name
     from workflow_executions e join workflows w on w.id = e.workflow_id
     where e.workspace_id = $1 order by e.started_at desc limit 8`,
    [workspaceId],
  );
  const templates = await sql(
    "select slug, name, summary from workflow_templates order by name limit 4",
  );
  return json({
    workspace: member,
    metrics: {
      totalWorkflows: Number(counts?.total ?? 0),
      activeWorkflows: Number(counts?.active ?? 0),
      successfulExecutions: Number(counts?.succeeded ?? 0),
      failedExecutions: Number(counts?.failed ?? 0),
      estimatedMinutesSaved: Number(counts?.minutes ?? 0),
      estimateNote:
        "Estimated time saved multiplies successful live runs by each workflow's own estimate. It is not a verified financial result.",
    },
    recent,
    templates,
    sampleData: member.sample_data,
  });
}

async function listWorkflows(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const rows = await sql(
    `select id, name, description, status, trigger_type, current_version, is_sample, updated_at
     from workflows where workspace_id = $1 order by updated_at desc`,
    [workspaceId],
  );
  return json({ workflows: rows });
}

async function createWorkflow(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId, "member");
  await assertLimit(workspaceId, member.plan_id, "workflows");
  const body = await readJson<{ name?: string; description?: string; graph?: WorkflowGraph; explanation?: string }>(request);
  const graph = body.graph ?? { nodes: [], edges: [] };
  const workflowId = id();
  const trigger = graph.nodes.find((node) => node.type === "trigger");
  await sql(
    `insert into workflows (id, workspace_id, name, description, status, trigger_type, created_by)
     values ($1,$2,$3,$4,'draft',$5,$6)`,
    [
      workflowId,
      workspaceId,
      String(body.name ?? "Untitled workflow").slice(0, 80),
      String(body.description ?? "").slice(0, 500),
      trigger ? String(trigger.data.config.triggerType ?? "") : null,
      user.id,
    ],
  );
  await saveGraph({
    workflowId,
    workspaceId,
    userId: user.id,
    version: 1,
    graph,
    explanation: body.explanation,
  });
  await audit({ workspaceId, actorUserId: user.id, action: "workflow.created", targetId: workflowId });
  return json({ id: workflowId, readiness: validateGraph(graph) });
}

async function getWorkflow(request: Request, user: SessionUser, workflowId: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  const loaded = await loadWorkflow(workspaceId, workflowId);
  if (!loaded) return error("Workflow not found", 404);
  return json(loaded);
}

async function updateWorkflow(request: Request, user: SessionUser, workflowId: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "member");
  const loaded = await loadWorkflow(workspaceId, workflowId);
  if (!loaded) return error("Workflow not found", 404);
  const body = await readJson<{ name?: string; description?: string; graph?: WorkflowGraph; explanation?: string }>(request);
  const graph = body.graph ?? loaded.graph;
  const nextVersion = Number(loaded.workflow.current_version) + 1;
  const trigger = graph.nodes.find((node) => node.type === "trigger");
  await sql(
    `update workflows set name = $3, description = $4, current_version = $5, trigger_type = $6,
      status = case when status = 'active' then 'draft' else status end, updated_at = now()
     where id = $1 and workspace_id = $2`,
    [
      workflowId,
      workspaceId,
      String(body.name ?? loaded.workflow.name).slice(0, 80),
      String(body.description ?? loaded.workflow.description ?? "").slice(0, 500),
      nextVersion,
      trigger ? String(trigger.data.config.triggerType ?? "") : null,
    ],
  );
  await saveGraph({
    workflowId,
    workspaceId,
    userId: user.id,
    version: nextVersion,
    graph,
    explanation: body.explanation ?? explainGraph(graph),
  });
  await audit({ workspaceId, actorUserId: user.id, action: "workflow.updated", targetId: workflowId });
  return json({ version: nextVersion, readiness: validateGraph(graph), status: "draft" });
}

async function testWorkflow(request: Request, user: SessionUser, workflowId: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId);
  const loaded = await loadWorkflow(workspaceId, workflowId);
  if (!loaded) return error("Workflow not found", 404);
  if (!loaded.readiness.executable) {
    return error("This workflow is not ready to test", 400, { readiness: loaded.readiness });
  }
  await assertLimit(workspaceId, member.plan_id, "executions");
  const body = await readJson<{ payload?: Record<string, unknown> }>(request);
  const started = await startExecution({
    workspaceId,
    workflowId,
    version: Number(loaded.workflow.current_version),
    triggerType: "test",
    payload: body.payload ?? { email: "alex@example.com", name: "Alex", priority: "high", score: 2 },
    isTest: true,
  });
  await audit({ workspaceId, actorUserId: user.id, action: "workflow.tested", targetId: workflowId });
  return json({ executionId: started.id });
}

async function activateWorkflow(request: Request, user: SessionUser, workflowId: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "admin");
  const loaded = await loadWorkflow(workspaceId, workflowId);
  if (!loaded) return error("Workflow not found", 404);
  if (!loaded.readiness.executable) {
    return error("Configure every required step before activation", 400, { readiness: loaded.readiness });
  }
  const body = await readJson<{ confirm?: boolean }>(request);
  if (consequential(loaded.graph) && body.confirm !== true) {
    return error("Confirm activation before this workflow can send messages or call external systems.", 409, {
      needsConfirmation: true,
      explanation: loaded.explanation,
    });
  }
  const trigger = loaded.graph.nodes.find((node) => node.type === "trigger");
  const triggerType = String(trigger?.data.config.triggerType ?? "manual");
  let webhookSecret: string | null = null;
  let secretHash: string | null = null;
  let hint: string | null = null;
  if (triggerType === "webhook" || triggerType === "form") {
    webhookSecret = token(24);
    secretHash = sha256(webhookSecret);
    hint = webhookSecret.slice(-4);
  }
  const cron = triggerType === "schedule" ? String(trigger?.data.config.cron ?? "") : null;
  const next = cron ? nextCronDate(cron) : null;
  await sql(
    `update workflows set status = 'active', trigger_type = $3, webhook_secret_hash = coalesce($4, webhook_secret_hash),
      webhook_secret_hint = coalesce($5, webhook_secret_hint), schedule_cron = $6, next_run_at = $7,
      requires_approval = $8, updated_at = now()
     where id = $1 and workspace_id = $2`,
    [
      workflowId,
      workspaceId,
      triggerType,
      secretHash,
      hint,
      cron,
      next ? next.toISOString() : null,
      consequential(loaded.graph),
    ],
  );
  await audit({ workspaceId, actorUserId: user.id, action: "workflow.activated", targetId: workflowId });
  return json({
    status: "active",
    webhookUrl: triggerType === "webhook" ? `/api/hooks/${workflowId}` : null,
    webhookSecret,
    note: webhookSecret
      ? "Copy the webhook secret now. It is stored only as a hash and will not be shown again."
      : "Workflow is active.",
  });
}

async function setWorkflowStatus(request: Request, user: SessionUser, workflowId: string, status: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "admin");
  await sql("update workflows set status = $3, updated_at = now() where id = $1 and workspace_id = $2", [
    workflowId,
    workspaceId,
    status,
  ]);
  await audit({ workspaceId, actorUserId: user.id, action: `workflow.${status}`, targetId: workflowId });
  return json({ status });
}

async function aiGenerate(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId);
  await assertLimit(workspaceId, member.plan_id, "ai");
  const body = await readJson<{ prompt?: string }>(request);
  const prompt = String(body.prompt ?? "").trim();
  if (prompt.length < 8) return error("Describe the workflow in a sentence or two.");
  const generated = await generateWorkflow(prompt);
  await recordUsage(workspaceId, "ai", dayPeriod());
  return json({
    ...generated,
    executableClaim: generated.readinessExecutable
      ? "The draft has the required steps. It is not active until you review and confirm it."
      : "This draft is not executable yet. Missing configuration is listed below.",
  });
}

async function aiChat(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId);
  await assertLimit(workspaceId, member.plan_id, "ai");
  const body = await readJson<{ prompt?: string }>(request);
  const prompt = String(body.prompt ?? "").trim();
  if (!prompt) return error("Enter a question");
  const stats = await sqlOne<{ n: string }>(
    "select count(*)::text as n from workflow_executions where workspace_id = $1",
    [workspaceId],
  );
  const reply = await assistantReply(prompt, `Workspace executions stored: ${stats?.n ?? 0}.`);
  await recordUsage(workspaceId, "ai", dayPeriod());
  return json(reply);
}

async function templates() {
  const rows = await sql("select * from workflow_templates order by name");
  return json({ templates: rows });
}

async function applyTemplate(request: Request, user: SessionUser, slug: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId);
  await assertLimit(workspaceId, member.plan_id, "workflows");
  const template = await sqlOne<{ name: string; summary: string; graph: WorkflowGraph; limitations: string }>(
    "select name, summary, graph, limitations from workflow_templates where slug = $1",
    [slug],
  );
  if (!template) return error("Template not found", 404);
  const workflowId = id();
  const trigger = template.graph.nodes.find((node) => node.type === "trigger");
  await sql(
    `insert into workflows (id, workspace_id, name, description, status, trigger_type, created_by)
     values ($1,$2,$3,$4,'draft',$5,$6)`,
    [workflowId, workspaceId, template.name, template.summary, String(trigger?.data.config.triggerType ?? ""), user.id],
  );
  await saveGraph({
    workflowId,
    workspaceId,
    userId: user.id,
    version: 1,
    graph: template.graph,
    explanation: `${template.summary} ${template.limitations}`,
  });
  return json({ id: workflowId });
}

async function integrations(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId);
  const saved = await sql<{ provider: string; status: string; mode: string }>(
    "select provider, status, mode from integrations where workspace_id = $1",
    [workspaceId],
  );
  const byProvider = new Map(saved.map((row) => [row.provider, row]));
  return json({
    connectors: CONNECTORS.map((connector) => {
      const row = byProvider.get(connector.id);
      const connected = connector.worksNow || row?.mode === "connected";
      return {
        ...connector,
        status: connected ? "available" : row?.mode === "demo" ? "demo" : "not_configured",
        mode: connector.worksNow ? "live" : row?.mode ?? "disconnected",
        connected: connector.worksNow,
      };
    }),
  });
}

async function saveIntegration(request: Request, user: SessionUser, provider: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "admin");
  const connector = CONNECTORS.find((item) => item.id === provider);
  if (!connector) return error("Unknown connector", 404);
  const body = await readJson<{ mode?: string; credential?: string }>(request);
  const mode = body.mode === "demo" ? "demo" : "disconnected";
  if (body.credential && connector.auth !== "none" && connector.auth !== "webhook") {
    // Stored encrypted, but live calls stay off until the connector is implemented.
  }
  const existing = await sqlOne<{ id: string }>(
    "select id from integrations where workspace_id = $1 and provider = $2",
    [workspaceId, provider],
  );
  const integrationId = existing?.id ?? id();
  if (!existing) {
    await sql(
      `insert into integrations (id, workspace_id, provider, status, mode, display_name)
       values ($1,$2,$3,$4,$5,$6)`,
      [integrationId, workspaceId, provider, mode === "demo" ? "demo" : "not_configured", mode, connector.name],
    );
  } else {
    await sql(
      "update integrations set status = $3, mode = $4, updated_at = now() where id = $1 and workspace_id = $2",
      [integrationId, workspaceId, mode === "demo" ? "demo" : "not_configured", mode],
    );
  }
  if (body.credential) {
    const ciphertext = await encryptSecret(body.credential);
    await sql("delete from integration_credentials where integration_id = $1", [integrationId]);
    await sql(
      `insert into integration_credentials (id, integration_id, workspace_id, ciphertext) values ($1,$2,$3,$4)`,
      [id(), integrationId, workspaceId, ciphertext],
    );
  }
  await audit({ workspaceId, actorUserId: user.id, action: "integration.updated", targetId: provider, metadata: { mode } });
  return json({
    provider,
    mode,
    connected: false,
    message:
      mode === "demo"
        ? "Demo mode is on. Runs that use this connector will be labeled simulated."
        : "Connector is not connected.",
  });
}

async function executions(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId);
  const rows = await sql(
    `select e.id, e.status, e.trigger_type, e.started_at, e.completed_at, e.error, e.retry_count, e.is_test, e.is_sample, w.name as workflow_name
     from workflow_executions e join workflows w on w.id = e.workflow_id
     where e.workspace_id = $1 order by e.started_at desc limit 100`,
    [workspaceId],
  );
  return json({ executions: rows });
}

async function executionDetail(request: Request, user: SessionUser, executionId: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId);
  const execution = await sqlOne(
    `select e.*, w.name as workflow_name from workflow_executions e
     join workflows w on w.id = e.workflow_id
     where e.id = $1 and e.workspace_id = $2`,
    [executionId, workspaceId],
  );
  if (!execution) return error("Execution not found", 404);
  const steps = await sql(
    "select * from execution_steps where execution_id = $1 and workspace_id = $2 order by started_at",
    [executionId, workspaceId],
  );
  return json({ execution, steps });
}

async function approveExecution(request: Request, user: SessionUser, executionId: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "admin");
  const execution = await sqlOne<{ status: string }>(
    "select status from workflow_executions where id = $1 and workspace_id = $2",
    [executionId, workspaceId],
  );
  if (!execution || execution.status !== "waiting_approval") return error("Nothing to approve", 400);
  const step = await sqlOne<{ node_key: string }>(
    `select node_key from execution_steps where execution_id = $1 and status = 'waiting' order by started_at desc limit 1`,
    [executionId],
  );
  await sql("update workflow_executions set status = 'queued' where id = $1", [executionId]);
  const { runExecution } = await import("@/lib/workflow/engine");
  // Resume from the node after approval by re-running is unsafe; mark approved and continue from stored graph externally.
  await sql(
    `insert into jobs (id, workspace_id, execution_id, kind, payload, status, idempotency_key)
     values ($1,$2,$3,'resume',$4::jsonb,'queued',$5)
     on conflict (idempotency_key) do nothing`,
    [id(), workspaceId, executionId, JSON.stringify({ nodeId: step?.node_key ?? null, approved: true }), `approve:${executionId}`],
  );
  await processDueJobs(3);
  void runExecution;
  return json({ ok: true });
}

async function analytics(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId);
  const byDay = await sql(
    `select to_char(started_at at time zone 'UTC', 'YYYY-MM-DD') as day,
            count(*)::int as total,
            count(*) filter (where status = 'succeeded')::int as succeeded,
            count(*) filter (where status = 'failed')::int as failed
     from workflow_executions
     where workspace_id = $1 and is_sample = false and is_test = false
     group by 1 order by 1`,
    [workspaceId],
  );
  const top = await sql(
    `select w.name, count(*)::int as runs
     from workflow_executions e join workflows w on w.id = e.workflow_id
     where e.workspace_id = $1 and e.is_sample = false and e.is_test = false
     group by w.name order by runs desc limit 5`,
    [workspaceId],
  );
  const duration = await sqlOne<{ avg_ms: string | null }>(
    `select avg(extract(epoch from (completed_at - started_at)) * 1000)::text as avg_ms
     from workflow_executions
     where workspace_id = $1 and completed_at is not null and is_sample = false and is_test = false`,
    [workspaceId],
  );
  const usage = await sql(
    `select provider, mode, status from integrations where workspace_id = $1`,
    [workspaceId],
  );
  const minutes = await sqlOne<{ minutes: string }>(
    `select coalesce(sum(w.estimated_minutes_saved),0)::text as minutes
     from workflow_executions e join workflows w on w.id = e.workflow_id
     where e.workspace_id = $1 and e.status = 'succeeded' and e.is_test = false and e.is_sample = false`,
    [workspaceId],
  );
  return json({
    byDay,
    top,
    averageDurationMs: duration?.avg_ms ? Math.round(Number(duration.avg_ms)) : null,
    integrations: usage,
    estimatedMinutesSaved: Number(minutes?.minutes ?? 0),
    calculations: {
      successRate: "Successful runs divided by finished runs, excluding sample rows.",
      timeSaved: "Sum of each workflow's estimated minutes saved for successful live runs. This is an estimate, not verified savings.",
      duration: "Average of completion time minus start time for finished runs.",
    },
  });
}

async function team(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId);
  const members = await sql(
    `select m.id, m.role, m.created_at, u.name, u.email
     from workspace_members m join users u on u.id = m.user_id
     where m.workspace_id = $1 order by m.created_at`,
    [workspaceId],
  );
  const invites = await sql(
    `select id, email, role, expires_at, accepted_at from workspace_invites
     where workspace_id = $1 order by created_at desc`,
    [workspaceId],
  );
  return json({ role: member.role, members, invites });
}

async function invite(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId, "admin");
  await assertLimit(workspaceId, member.plan_id, "members");
  const body = await readJson<{ email?: string; role?: Role }>(request);
  const email = String(body.email ?? "").trim().toLowerCase();
  const role = body.role === "admin" ? "admin" : "member";
  if (!email.includes("@")) return error("Enter an email");
  const raw = token(18);
  await sql(
    `insert into workspace_invites (id, workspace_id, email, role, token_hash, invited_by, expires_at)
     values ($1,$2,$3,$4,$5,$6, now() + interval '7 days')`,
    [id(), workspaceId, email, role, sha256(raw), user.id],
  );
  await audit({ workspaceId, actorUserId: user.id, action: "team.invited", metadata: { email, role } });
  return json({
    inviteToken: raw,
    message: "Share this invite token with the person. Email delivery is not configured, so the token is shown here once.",
  });
}

async function acceptInvite(request: Request, user: SessionUser) {
  const body = await readJson<{ token?: string }>(request);
  const invite = await sqlOne<{ id: string; workspace_id: string; email: string; role: Role; expires_at: string }>(
    `select id, workspace_id, email, role, expires_at from workspace_invites
     where token_hash = $1 and accepted_at is null`,
    [sha256(String(body.token ?? ""))],
  );
  if (!invite || new Date(invite.expires_at).getTime() < Date.now()) return error("Invite is invalid or expired", 400);
  if (invite.email !== user.email) return error("This invite was issued for a different email", 403);
  await sql(
    `insert into workspace_members (id, workspace_id, user_id, role) values ($1,$2,$3,$4)
     on conflict (workspace_id, user_id) do nothing`,
    [id(), invite.workspace_id, user.id, invite.role],
  );
  await sql("update workspace_invites set accepted_at = now() where id = $1", [invite.id]);
  return json({ workspaceId: invite.workspace_id });
}

async function updateMember(request: Request, user: SessionUser, memberId: string) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "owner");
  const body = await readJson<{ role?: Role }>(request);
  if (body.role !== "admin" && body.role !== "member") return error("Role must be admin or member");
  await sql(
    "update workspace_members set role = $3 where id = $1 and workspace_id = $2 and role <> 'owner'",
    [memberId, workspaceId, body.role],
  );
  return json({ ok: true });
}

async function activity(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId);
  const rows = await sql(
    `select a.action, a.created_at, a.target_type, u.name as actor
     from audit_logs a left join users u on u.id = a.actor_user_id
     where a.workspace_id = $1 order by a.created_at desc limit 50`,
    [workspaceId],
  );
  return json({ activity: rows });
}

async function notifications(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId);
  const rows = await sql(
    "select id, title, body, created_at from notifications where workspace_id = $1 order by created_at desc limit 30",
    [workspaceId],
  );
  return json({ notifications: rows });
}

async function updateSettings(request: Request, user: SessionUser) {
  const body = await readJson<{ name?: string; timezone?: string; currency?: string; theme?: string; workspaceName?: string }>(request);
  await sql(
    `update users set name = coalesce($2, name), timezone = coalesce($3, timezone),
      currency = coalesce($4, currency), theme = coalesce($5, theme), updated_at = now() where id = $1`,
    [user.id, body.name ?? null, body.timezone ?? null, body.currency ?? null, body.theme ?? null],
  );
  if (body.workspaceName || body.timezone || body.currency) {
    const workspaceId = await workspaceIdFrom(request, user);
    await requireMembership(user, workspaceId, "admin");
    await sql(
      `update workspaces set
        name = coalesce($2, name),
        timezone = coalesce($3, timezone),
        currency = coalesce($4, currency),
        updated_at = now()
       where id = $1`,
      [
        workspaceId,
        body.workspaceName ? body.workspaceName.slice(0, 80) : null,
        body.timezone ?? null,
        body.currency ?? null,
      ],
    );
  }
  return json({ ok: true });
}

async function billing(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  const member = await requireMembership(user, workspaceId);
  const plans = await listPlans();
  return json({
    planId: member.plan_id,
    plans,
    billing: billingStatus(),
    usage: {
      executionsThisMonth: await usageCount(workspaceId, "execution", monthPeriod()),
      aiToday: await usageCount(workspaceId, "ai", dayPeriod()),
    },
    pricesNote: "UPI payments for customers in India. Card payments for international customers coming soon.",
    upiPayments: await listUserPayments(user.id),
    subscription: await sqlOne(
      "select provider, plan_id, status, current_period_end from workspace_subscriptions where workspace_id = $1",
      [workspaceId],
    ),
  });
}

async function checkout(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "owner");
  const status = billingStatus();
  if (!status.configured) return error(status.message, 409);
  const body = await readJson<{ planId?: string }>(request);
  const origin = request.headers.get("origin");
  if (!origin) return error("Missing origin", 403);
  const checkoutSession = await createCheckout({
    workspaceId,
    planId: String(body.planId ?? ""),
    email: user.email,
    name: user.name,
    successUrl: `${origin}/app/billing`,
  });
  return json(checkoutSession);
}

async function sampleData(request: Request, user: SessionUser) {
  const workspaceId = await workspaceIdFrom(request, user);
  await requireMembership(user, workspaceId, "admin");
  const workflowId = id();
  const graph: WorkflowGraph = {
    nodes: [
      { id: "t", type: "trigger", position: { x: 80, y: 20 }, data: { label: "Manual sample", config: { triggerType: "manual" } } },
      { id: "a", type: "action", position: { x: 80, y: 140 }, data: { label: "Save sample", config: { action: "save_record", collection: "sample" } } },
      { id: "e", type: "end", position: { x: 80, y: 260 }, data: { label: "Done", config: {} } },
    ],
    edges: [
      { id: "t-a", source: "t", target: "a" },
      { id: "a-e", source: "a", target: "e" },
    ],
  };
  await sql(
    `insert into workflows (id, workspace_id, name, description, status, trigger_type, is_sample, created_by)
     values ($1,$2,'Sample lead workflow','Sample data for exploring the dashboard.','draft','manual', true, $3)`,
    [workflowId, workspaceId, user.id],
  );
  await saveGraph({ workflowId, workspaceId, userId: user.id, version: 1, graph, explanation: "Sample workflow." });
  await sql(
    `insert into workflow_executions
      (id, workspace_id, workflow_id, workflow_version, status, trigger_type, trigger_payload, is_sample, is_test, completed_at)
     values ($1,$2,$3,1,'succeeded','manual','{}'::jsonb,true,true, now())`,
    [id(), workspaceId, workflowId],
  );
  await sql("update workspaces set sample_data = true where id = $1", [workspaceId]);
  return json({ ok: true, message: "Sample data added. It is labeled as sample and excluded from live success counts." });
}

async function admin(user: SessionUser) {
  if (!user.is_platform_admin) return error("Admin only", 403);
  const stats = await sqlOne(
    `select
      (select count(*)::int from users) as users,
      (select count(*)::int from workspaces) as workspaces,
      (select count(*)::int from workflows) as workflows,
      (select count(*)::int from workflow_executions) as executions,
      (select count(*)::int from workflow_executions where status = 'failed') as failed`,
  );
  const recentErrors = await sql(
    `select id, error, started_at from workflow_executions where status = 'failed' order by started_at desc limit 20`,
  );
  return json({
    stats,
    recentErrors,
    ai: { providers: configuredProviders(), live: configuredProviders().length > 0 },
    billing: billingStatus(),
    health: { database: true },
  });
}

async function adminPlans(request: Request, user: SessionUser) {
  if (!user.is_platform_admin) return error("Admin only", 403);
  const body = await readJson<{ id?: string; max_workflows?: number; max_executions_per_month?: number }>(request);
  if (!body.id) return error("Plan id required");
  await sql(
    `update subscription_plans set
      max_workflows = coalesce($2, max_workflows),
      max_executions_per_month = coalesce($3, max_executions_per_month),
      updated_at = now()
     where id = $1`,
    [body.id, body.max_workflows ?? null, body.max_executions_per_month ?? null],
  );
  return json({ ok: true });
}

async function submitUpi(request: Request, user: SessionUser) {
  const body = await readJson<{ planId?: string; period?: string; utr?: string }>(request);
  const saved = await submitPayment(user, body);
  await audit({
    workspaceId: saved.workspace_id,
    actorUserId: user.id,
    action: "upi.payment_submitted",
    targetType: "payment_request",
    targetId: saved.id,
    metadata: { planId: saved.plan_id, period: saved.billing_period, amountInr: saved.amount_inr },
  });
  return json({ request: saved }, 201);
}

async function reviewUpi(request: Request, user: SessionUser, requestId: string, decision: string) {
  if (!user.is_platform_admin) return error("Admin only", 403);
  if (decision !== "approve" && decision !== "reject") return error("Unknown action", 404);
  const body = await readJson<{ note?: string }>(request).catch(() => ({}) as { note?: string });
  const updated = await reviewPayment(user, requestId, decision === "approve" ? "approved" : "rejected", body.note);
  await audit({
    workspaceId: updated.workspace_id,
    actorUserId: user.id,
    action: decision === "approve" ? "upi.payment_approved" : "upi.payment_rejected",
    targetType: "payment_request",
    targetId: updated.id,
  });
  return json({ request: updated });
}

async function healthCheck(): Promise<NextResponse> {
  await recoverIfDue();
  try {
    await sql("select 1 as ok");
  } catch (dbError) {
    console.error("health: database check failed:", dbError instanceof Error ? dbError.message : dbError);
    return NextResponse.json(
      { ok: false, service: "flowpilot", database: "unreachable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
  return NextResponse.json(
    { ok: true, service: "flowpilot", database: "ok", time: new Date().toISOString() },
    { headers: { "cache-control": "no-store" } },
  );
}
