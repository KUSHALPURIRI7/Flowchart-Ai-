import { sql, sqlOne } from "../db";
import { id } from "../ids";
import { redact } from "../crypto";
import { safeFetch } from "../safe-http";
import { assistantReply } from "../ai/generate";
import { recordUsage, monthPeriod } from "../plans";
import type { WorkflowGraph, WorkflowNode } from "./types";

type ExecutionRow = {
  id: string;
  workspace_id: string;
  workflow_id: string;
  workflow_version: number;
  status: string;
  trigger_payload: Record<string, unknown>;
  is_test: boolean;
};

function valueAt(payload: Record<string, unknown>, field: string): unknown {
  return field.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
    return undefined;
  }, payload);
}

function compare(payload: Record<string, unknown>, config: Record<string, unknown>): boolean {
  const actual = valueAt(payload, String(config.field ?? ""));
  const operator = String(config.operator ?? "equals");
  const expected = config.value;
  if (operator === "exists") return actual !== undefined && actual !== null && actual !== "";
  if (operator === "contains") return String(actual ?? "").includes(String(expected ?? ""));
  if (operator === "equals") return String(actual ?? "") === String(expected ?? "");
  if (operator === "lte") return Number(actual) <= Number(expected);
  if (operator === "gte") return Number(actual) >= Number(expected);
  return false;
}

function nextNodes(graph: WorkflowGraph, node: WorkflowNode, passed: boolean): WorkflowNode[] {
  const edges = graph.edges.filter((edge) => edge.source === node.id);
  const chosen =
    node.type === "condition" || node.type === "filter"
      ? edges.filter((edge) => {
          if (!edge.sourceHandle) return passed;
          if (edge.sourceHandle === "false") return !passed;
          return passed;
        })
      : edges;
  return chosen
    .map((edge) => graph.nodes.find((item) => item.id === edge.target))
    .filter((item): item is WorkflowNode => Boolean(item));
}

async function addStep(input: {
  executionId: string;
  workspaceId: string;
  node: WorkflowNode;
  status: string;
  input?: unknown;
  output?: unknown;
  error?: string;
  simulated?: boolean;
}): Promise<void> {
  await sql(
    `insert into execution_steps
      (id, execution_id, workspace_id, node_key, node_type, label, status, input, output, error, simulated, completed_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11, now())`,
    [
      id(),
      input.executionId,
      input.workspaceId,
      input.node.id,
      input.node.type,
      input.node.data.label,
      input.status,
      JSON.stringify(redact(input.input ?? {})),
      JSON.stringify(redact(input.output ?? {})),
      input.error ?? null,
      input.simulated ?? false,
    ],
  );
}

export async function runExecution(executionId: string, startNodeId?: string): Promise<void> {
  const execution = await sqlOne<ExecutionRow>(
    "select * from workflow_executions where id = $1",
    [executionId],
  );
  if (!execution) return;
  if (["succeeded", "failed", "cancelled"].includes(execution.status)) return;

  const version = await sqlOne<{ graph: WorkflowGraph }>(
    "select graph from workflow_versions where workflow_id = $1 and version = $2",
    [execution.workflow_id, execution.workflow_version],
  );
  if (!version) {
    await fail(execution, "Workflow version is missing");
    return;
  }
  const graph = version.graph;
  await sql("update workflow_executions set status = 'running' where id = $1", [execution.id]);

  const payload = { ...(execution.trigger_payload ?? {}) };
  const start =
    (startNodeId && graph.nodes.find((node) => node.id === startNodeId)) ||
    graph.nodes.find((node) => node.type === "trigger");
  if (!start) {
    await fail(execution, "No trigger step");
    return;
  }

  const queue: WorkflowNode[] = startNodeId ? [start] : nextNodes(graph, start, true);
  if (!startNodeId) {
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node: start,
      status: "succeeded",
      output: { trigger: start.data.config.triggerType ?? "manual" },
    });
  }

  const seen = new Set<string>();
  try {
    while (queue.length) {
      const node = queue.shift()!;
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      const result = await runNode(execution, node, payload, graph);
      if (result === "paused" || result === "delayed") return;
      if (result === "stopped") {
        queue.length = 0;
        continue;
      }
      const passed = result !== "failed-branch";
      if (node.type === "filter" && !passed) continue;
      queue.push(...nextNodes(graph, node, passed));
    }
    await sql(
      "update workflow_executions set status = 'succeeded', completed_at = now(), error = null where id = $1",
      [execution.id],
    );
    if (!execution.is_test) {
      await recordUsage(execution.workspace_id, "execution", monthPeriod());
    }
  } catch (error) {
    await fail(execution, error instanceof Error ? error.message : "Execution failed");
  }
}

async function runNode(
  execution: ExecutionRow,
  node: WorkflowNode,
  payload: Record<string, unknown>,
  graph: WorkflowGraph,
): Promise<"ok" | "paused" | "delayed" | "stopped" | "failed-branch"> {
  const config = node.data.config ?? {};
  if (node.type === "end") {
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
    });
    return "stopped";
  }
  if (node.type === "condition" || node.type === "filter") {
    const passed = compare(payload, config);
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: { passed },
    });
    return passed ? "ok" : "failed-branch";
  }
  if (node.type === "delay") {
    const amount = Number(config.amount ?? 1);
    const unit = String(config.unit ?? "minutes");
    const ms = unit === "hours" ? amount * 3600000 : unit === "seconds" ? amount * 1000 : amount * 60000;
    if (execution.is_test || ms <= 2000) {
      await addStep({
        executionId: execution.id,
        workspaceId: execution.workspace_id,
        node,
        status: "succeeded",
        output: {
          waited: execution.is_test ? "Test runs do not wait for the full delay." : `${amount} ${unit}`,
        },
      });
      return "ok";
    }
    const resume = nextNodes(graph, node, true)[0];
    await sql(
      `insert into jobs (id, workspace_id, execution_id, kind, payload, status, run_after, idempotency_key)
       values ($1,$2,$3,'resume',$4::jsonb,'queued',$5,$6)
       on conflict (idempotency_key) do nothing`,
      [
        id(),
        execution.workspace_id,
        execution.id,
        JSON.stringify({ nodeId: resume?.id ?? null }),
        new Date(Date.now() + ms).toISOString(),
        `delay:${execution.id}:${node.id}`,
      ],
    );
    await sql("update workflow_executions set status = 'waiting' where id = $1", [execution.id]);
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "waiting",
      output: { resumeAt: new Date(Date.now() + ms).toISOString() },
    });
    return "delayed";
  }
  if (node.type === "approval") {
    await sql("update workflow_executions set status = 'waiting_approval' where id = $1", [execution.id]);
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "waiting",
      output: { message: "Waiting for approval" },
    });
    return "paused";
  }
  if (node.type === "transform") {
    const field = String(config.field ?? "");
    const from = String(config.from ?? "");
    if (field && from) payload[field] = valueAt(payload, from);
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: { field, value: payload[field] ?? null },
    });
    return "ok";
  }
  if (node.type === "notification") {
    await sql(
      `insert into notifications (id, workspace_id, title, body, kind)
       values ($1,$2,$3,$4,'workflow')`,
      [id(), execution.workspace_id, node.data.label, String(config.message ?? "")],
    );
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: { delivered: "in_app" },
    });
    return "ok";
  }
  if (node.type === "ai") {
    const reply = await assistantReply(
      String(config.instruction ?? "Summarize this payload"),
      JSON.stringify(redact(payload)).slice(0, 2000),
    );
    payload.ai = reply.text;
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: { text: reply.text, demo: reply.demo, provider: reply.provider },
      simulated: reply.demo,
    });
    return "ok";
  }
  if (node.type === "action") {
    await runAction(execution, node, payload);
    return "ok";
  }
  await addStep({
    executionId: execution.id,
    workspaceId: execution.workspace_id,
    node,
    status: "succeeded",
  });
  return "ok";
}

async function runAction(
  execution: ExecutionRow,
  node: WorkflowNode,
  payload: Record<string, unknown>,
): Promise<void> {
  const config = node.data.config ?? {};
  const kind = String(config.action ?? "");
  if (kind === "save_record") {
    const recordId = id();
    await sql(
      `insert into stored_records (id, workspace_id, workflow_id, execution_id, collection, data)
       values ($1,$2,$3,$4,$5,$6::jsonb)`,
      [
        recordId,
        execution.workspace_id,
        execution.workflow_id,
        execution.id,
        String(config.collection ?? "records"),
        JSON.stringify(redact(payload)),
      ],
    );
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: { recordId, collection: config.collection },
    });
    return;
  }
  if (kind === "http_request") {
    const method = String(config.method ?? "POST").toUpperCase();
    const response = await safeFetch(String(config.url ?? ""), {
      method,
      headers: { "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(payload),
    });
    const ok = response.status >= 200 && response.status < 300;
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: ok ? "succeeded" : "failed",
      output: { status: response.status, attempts: response.attempts, body: response.body.slice(0, 500) },
      error: ok ? undefined : `HTTP ${response.status}`,
    });
    if (!ok) throw new Error(`HTTP request failed with status ${response.status}`);
    return;
  }
  if (kind === "draft_email") {
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: {
        draft: true,
        sent: false,
        subject: config.subject ?? "",
        body: config.body ?? "",
        note: "Draft only. No email was sent.",
      },
    });
    return;
  }
  if (kind === "log") {
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: { message: config.message ?? "Logged" },
    });
    return;
  }
  if (kind === "integration") {
    const provider = String(config.provider ?? "");
    const integration = await sqlOne<{ mode: string; status: string }>(
      "select mode, status from integrations where workspace_id = $1 and provider = $2",
      [execution.workspace_id, provider],
    );
    const live = integration?.mode === "connected" && integration.status === "connected";
    if (!live) {
      await addStep({
        executionId: execution.id,
        workspaceId: execution.workspace_id,
        node,
        status: "succeeded",
        simulated: true,
        output: {
          simulated: true,
          provider,
          note: `${provider || "Integration"} is not connected. This step was simulated and did not change an external system.`,
        },
      });
      return;
    }
    throw new Error(`${provider} is marked connected, but live calls for that connector are not enabled yet.`);
  }
  throw new Error(`Unsupported action ${kind}`);
}

async function fail(execution: ExecutionRow, message: string): Promise<void> {
  await sql(
    "update workflow_executions set status = 'failed', error = $2, completed_at = now() where id = $1",
    [execution.id, message.slice(0, 500)],
  );
}

export async function processDueJobs(limit = 10): Promise<number> {
  const due = await sql<{ id: string; execution_id: string | null; payload: { nodeId?: string | null }; attempts: number; max_attempts: number }>(
    `select id, execution_id, payload, attempts, max_attempts from jobs
     where status = 'queued' and run_after <= now()
     order by run_after asc limit $1`,
    [limit],
  );
  let processed = 0;
  for (const job of due) {
    const claimed = await sqlOne<{ id: string }>(
      `update jobs set status = 'running', attempts = attempts + 1, updated_at = now()
       where id = $1 and status = 'queued' returning id`,
      [job.id],
    );
    if (!claimed) continue;
    try {
      if (job.execution_id && job.payload?.nodeId) {
        await runExecution(job.execution_id, job.payload.nodeId);
      }
      await sql("update jobs set status = 'succeeded', updated_at = now() where id = $1", [job.id]);
      processed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Job failed";
      const retry = job.attempts + 1 < job.max_attempts;
      await sql(
        `update jobs set status = $2, last_error = $3, run_after = $4, updated_at = now() where id = $1`,
        [
          job.id,
          retry ? "queued" : "failed",
          message.slice(0, 300),
          new Date(Date.now() + 30_000).toISOString(),
        ],
      );
      if (!retry && job.execution_id) {
        await sql(
          "update workflow_executions set status = 'failed', error = $2, completed_at = now(), retry_count = retry_count + 1 where id = $1",
          [job.execution_id, message.slice(0, 500)],
        );
      }
    }
  }
  await runDueSchedules();
  return processed;
}

function nextCronDate(cron: string, from = new Date()): Date | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minute = Number(parts[0]);
  const hour = Number(parts[1]);
  const dow = parts[4] === "*" ? null : Number(parts[4]);
  if (!Number.isFinite(minute) || !Number.isFinite(hour)) return null;
  const next = new Date(from.getTime() + 60_000);
  next.setUTCSeconds(0, 0);
  for (let i = 0; i < 60 * 24 * 8; i++) {
    if (
      next.getUTCMinutes() === minute &&
      next.getUTCHours() === hour &&
      (dow === null || next.getUTCDay() === dow)
    ) {
      return next;
    }
    next.setUTCMinutes(next.getUTCMinutes() + 1);
  }
  return null;
}

export async function runDueSchedules(): Promise<void> {
  const due = await sql<{ id: string; workspace_id: string; schedule_cron: string; current_version: number }>(
    `select id, workspace_id, schedule_cron, current_version from workflows
     where status = 'active' and trigger_type = 'schedule' and next_run_at is not null and next_run_at <= now()
     limit 10`,
  );
  for (const workflow of due) {
    const key = `schedule:${workflow.id}:${new Date().toISOString().slice(0, 16)}`;
    await startExecution({
      workspaceId: workflow.workspace_id,
      workflowId: workflow.id,
      version: workflow.current_version,
      triggerType: "schedule",
      payload: { scheduledAt: new Date().toISOString() },
      idempotencyKey: key,
      isTest: false,
    });
    const next = workflow.schedule_cron ? nextCronDate(workflow.schedule_cron) : null;
    await sql("update workflows set next_run_at = $2 where id = $1", [
      workflow.id,
      next ? next.toISOString() : null,
    ]);
  }
}

export async function startExecution(input: {
  workspaceId: string;
  workflowId: string;
  version: number;
  triggerType: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string | null;
  isTest: boolean;
}): Promise<{ id: string; duplicate: boolean }> {
  if (input.idempotencyKey) {
    const existing = await sqlOne<{ id: string }>(
      "select id from workflow_executions where workflow_id = $1 and idempotency_key = $2",
      [input.workflowId, input.idempotencyKey],
    );
    if (existing) return { id: existing.id, duplicate: true };
  }
  const executionId = id();
  try {
    await sql(
      `insert into workflow_executions
        (id, workspace_id, workflow_id, workflow_version, status, trigger_type, trigger_payload, idempotency_key, is_test)
       values ($1,$2,$3,$4,'queued',$5,$6::jsonb,$7,$8)`,
      [
        executionId,
        input.workspaceId,
        input.workflowId,
        input.version,
        input.triggerType,
        JSON.stringify(redact(input.payload)),
        input.idempotencyKey ?? null,
        input.isTest,
      ],
    );
  } catch {
    if (input.idempotencyKey) {
      const existing = await sqlOne<{ id: string }>(
        "select id from workflow_executions where workflow_id = $1 and idempotency_key = $2",
        [input.workflowId, input.idempotencyKey],
      );
      if (existing) return { id: existing.id, duplicate: true };
    }
    throw new Error("Could not start execution");
  }
  await runExecution(executionId);
  return { id: executionId, duplicate: false };
}

export { nextCronDate };
