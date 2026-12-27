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

const SYNONYMS: string[][] = [
  ["urgent", "high", "critical", "severe", "emergency"],
  ["medium", "normal", "moderate"],
  ["low", "minor", "non-urgent", "nonurgent"],
];

function sameValue(actual: unknown, expected: unknown): boolean {
  const a = String(actual ?? "").trim().toLowerCase();
  const e = String(expected ?? "").trim().toLowerCase();
  if (a === e) return true;
  return SYNONYMS.some((group) => group.includes(a) && group.includes(e));
}

/** Reads "Field: value" lines or a JSON object from an AI step's answer. */
function extractFields(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v !== null && typeof v !== "object") out[k.trim().toLowerCase().replace(/\s+/g, "_")] = String(v);
      }
    } catch {
      // Not JSON; read labelled lines instead.
    }
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:[-*]\s*)?\**\s*([A-Za-z][A-Za-z _-]{0,30}?)\s*\**\s*:\s*\**\s*(.+?)\s*\**\s*$/);
    if (!m) continue;
    const key = m[1].trim().toLowerCase().replace(/\s+/g, "_");
    const value = m[2].replace(/[*`]/g, "").trim();
    if (value && value.length <= 80 && out[key] === undefined) out[key] = value;
  }
  return out;
}

function fieldValue(payload: Record<string, unknown>, field: string): unknown {
  const direct = valueAt(payload, field);
  if (direct !== undefined && direct !== null && direct !== "") return direct;
  const key = field.toLowerCase().replace(/\s+/g, "_");
  const ai = payload.ai_fields;
  if (ai && typeof ai === "object") {
    const fields = ai as Record<string, string>;
    if (fields[key] !== undefined) return fields[key];
    // "urgency" and "priority" describe the same thing in triage workflows.
    if (key === "urgency" && fields.priority !== undefined) return fields.priority;
    if (key === "priority" && fields.urgency !== undefined) return fields.urgency;
  }
  if ((key === "urgency" || key === "priority")) {
    const other = valueAt(payload, key === "urgency" ? "priority" : "urgency");
    if (other !== undefined && other !== null && other !== "") return other;
  }
  return direct;
}

function compare(payload: Record<string, unknown>, config: Record<string, unknown>): boolean {
  const actual = fieldValue(payload, String(config.field ?? ""));
  const operator = String(config.operator ?? "equals");
  const expected = config.value;
  if (operator === "exists") return actual !== undefined && actual !== null && actual !== "";
  if (operator === "contains") return String(actual ?? "").includes(String(expected ?? ""));
  if (operator === "equals") return sameValue(actual, expected);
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
    if (!(typeof config.instruction === "string" && config.instruction.trim())) {
      const alt = ["instructions", "prompt", "task", "system_prompt", "query"]
        .map((key) => config[key])
        .find((value) => typeof value === "string" && value.trim());
      if (typeof alt === "string") config.instruction = alt;
    }
    const classifyTask = /classif|categor|triage|prioriti|urgency|route|extract|score/i.test(
      `${node.data.label} ${String(config.instruction ?? "")}`,
    );
    const reply = await assistantReply(
      classifyTask
        ? `${String(config.instruction ?? "Summarize this payload")}\n\nPut each classification result on its own line as "Field: value" (for example "Urgency: urgent" and "Category: billing"), then add a short explanation.`
        : String(config.instruction ?? "Summarize this payload"),
      JSON.stringify(redact(payload)).slice(0, 2000),
    );
    payload.ai = reply.text;
    const extracted = extractFields(reply.text);
    if (Object.keys(extracted).length) payload.ai_fields = extracted;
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
    const draft = await buildEmailDraft(node, payload);
    await addStep({
      executionId: execution.id,
      workspaceId: execution.workspace_id,
      node,
      status: "succeeded",
      output: {
        draft: true,
        sent: false,
        ...(draft.to ? { to: draft.to } : {}),
        subject: draft.subject,
        body: draft.body,
        writtenBy: draft.writtenBy,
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


const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}|\{\s*([\w.]+)\s*\}/g;

function lookupField(payload: Record<string, unknown>, path: string): unknown {
  const direct = valueAt(payload, path);
  if (direct !== undefined) return direct;
  const stripped = path.replace(/^(trigger|payload|input|event)\./, "").replace(/^data\./, "");
  const second = valueAt(payload, stripped);
  if (second !== undefined) return second;
  const nested = payload.data;
  if (nested && typeof nested === "object") return valueAt(nested as Record<string, unknown>, stripped);
  return undefined;
}

function fillPlaceholders(text: string, payload: Record<string, unknown>): { text: string; unresolved: boolean } {
  let unresolved = false;
  const filled = text.replace(PLACEHOLDER, (match, a: string | undefined, b: string | undefined) => {
    const value = lookupField(payload, (a ?? b ?? "").trim());
    if (value === undefined || value === null || typeof value === "object") {
      unresolved = true;
      return match;
    }
    return String(value);
  });
  return { text: filled, unresolved };
}

function isStub(text: string): boolean {
  const v = text.trim();
  if (!v) return true;
  if (/^(\.{2,}|todo|tbd|n\/a|none|null|body|subject|email body|your message here|\[.*\]|<.*>)$/i.test(v)) return true;
  // A single identifier such as "thank_you_lead" is a template name, not an email.
  if (/^[a-z0-9]+([_-][a-z0-9]+)+$/i.test(v)) return true;
  // Booleans or single short words such as "true" are not an email.
  if (/^(true|false|yes|no)$/i.test(v)) return true;
  if (!/\s/.test(v) && v.length < 25 && !v.includes("@") && !/\{\{?/.test(v)) return true;
  return false;
}

function plainPayload(payload: Record<string, unknown>): string {
  return Object.entries(payload)
    .filter(([key, value]) => key !== "ai" && value !== null && value !== undefined && typeof value !== "object")
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join("\n");
}

function fallbackDraft(node: WorkflowNode, payload: Record<string, unknown>): { subject: string; body: string } {
  const name = String(lookupField(payload, "name") ?? "").trim();
  const label = node.data.label.replace(/^(draft|prepare|send|write)\s+/i, "").trim();
  const subject = label ? label.charAt(0).toUpperCase() + label.slice(1) : "Your request";
  const details = plainPayload(payload);
  const lines = [name ? `Hi ${name},` : "Hello,", "", `This is a draft for: ${node.data.label}.`];
  if (details) lines.push("Details from the trigger:", details);
  lines.push("", "Thank you.");
  return { subject, body: lines.join("\n") };
}

async function buildEmailDraft(
  node: WorkflowNode,
  payload: Record<string, unknown>,
): Promise<{ subject: string; body: string; to?: string; writtenBy: string }> {
  const config = node.data.config ?? {};
  const rawSubject = String(config.subject ?? "").trim();
  const rawBody = String(config.body ?? "").trim();
  const subjectFill = fillPlaceholders(rawSubject, payload);
  const bodyFill = fillPlaceholders(rawBody, payload);
  const toFill = fillPlaceholders(String(config.to ?? "").trim(), payload);
  let to: string | undefined = toFill.text || undefined;
  if (toFill.unresolved) {
    // The placeholder did not match a trigger field; use the email address in the trigger data if there is one.
    const hint = String(config.to ?? "").toLowerCase();
    const candidates = /owner|admin|team|manager/.test(hint)
      ? ["owner_email", "admin_email", "team_email", "email"]
      : ["email", "client_email", "customer_email", "contact_email", "from_email", "owner_email"];
    to = candidates.map((k) => lookupField(payload, k)).find((v) => typeof v === "string" && v.includes("@")) as string | undefined;
  }
  const subjectOk = !isStub(rawSubject) && !subjectFill.unresolved;
  const bodyOk = !isStub(rawBody) && !bodyFill.unresolved;
  const templated = /\{\{?\s*[\w.]+\s*\}?\}/.test(rawSubject + " " + rawBody);
  if (subjectOk && bodyOk) {
    return {
      subject: subjectFill.text,
      body: bodyFill.text,
      to,
      writtenBy: templated ? "template filled from the trigger data" : "step configuration",
    };
  }

  const instruction = String(config.instruction ?? config.prompt ?? "").trim();
  const context = [
    `Step: ${node.data.label}`,
    instruction ? `Step instructions: ${instruction}` : "",
    rawSubject && !isStub(rawSubject) ? `Subject hint: ${subjectFill.text}` : "",
    rawBody && !isStub(rawBody) ? `Body hint: ${bodyFill.text}` : "",
    typeof payload.ai === "string" && payload.ai ? `Earlier AI step output: ${payload.ai.slice(0, 1500)}` : "",
    `Trigger data: ${JSON.stringify(redact(payload)).slice(0, 2500)}`,
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const reply = await assistantReply(
      "Write the email for this workflow step. Return only JSON: {\"subject\":\"...\",\"body\":\"...\"}. " +
        "Use the trigger data and step instructions. Keep the body to 2-6 sentences, address the person by name if a name is given, " +
        "and do not invent facts that are not in the data. Do not include placeholders like {{name}}.",
      context,
    );
    if (!reply.demo) {
      let subject = "";
      let body = "";
      try {
        const start = reply.text.indexOf("{");
        const end = reply.text.lastIndexOf("}");
        const parsed = JSON.parse(reply.text.slice(start, end + 1)) as { subject?: unknown; body?: unknown };
        subject = String(parsed.subject ?? "").trim();
        body = String(parsed.body ?? "").trim();
      } catch {
        body = reply.text.trim();
      }
      subject = fillPlaceholders(subject, payload).text;
      body = fillPlaceholders(body, payload).text;
      if (!subject && subjectOk) subject = subjectFill.text;
      if (!body && bodyOk) body = bodyFill.text;
      if (subject && body && !isStub(body)) {
        return { subject, body, to, writtenBy: `${reply.provider} (${reply.model})` };
      }
    }
  } catch {
    // Fall through to a draft composed from the trigger data.
  }
  const fallback = fallbackDraft(node, payload);
  return {
    subject: subjectOk ? subjectFill.text : fallback.subject,
    body: bodyOk ? bodyFill.text : fallback.body,
    to,
    writtenBy: "composed from the trigger data (AI unavailable)",
  };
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
