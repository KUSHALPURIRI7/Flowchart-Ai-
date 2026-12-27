import { NODE_TYPES, type NodeType, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from "./types";

/**
 * Turns a model-produced workflow (which often uses its own field names,
 * node types, or leaves out edges) into a graph the engine can execute.
 * Every change is recorded in `notes` so the user can review it.
 */

type Raw = Record<string, unknown>;

const ACTION_KINDS = new Set(["save_record", "http_request", "draft_email", "log", "integration"]);

const TYPE_ALIASES: Record<string, NodeType> = {
  trigger: "trigger", start: "trigger", webhook: "trigger", schedule: "trigger", event: "trigger", input: "trigger",
  action: "action", task: "action", step: "action", collection: "action", save: "action", email: "action",
  http: "action", api: "action", integration: "action", database: "action", output: "action",
  condition: "condition", if: "condition", branch: "condition", decision: "condition", switch: "condition",
  filter: "filter",
  delay: "delay", wait: "delay", sleep: "delay", timer: "delay",
  transform: "transform", map: "transform", set: "transform",
  ai: "ai", llm: "ai", summarize: "ai", classify: "ai", generate: "ai",
  notification: "notification", notify: "notification", alert: "notification",
  approval: "approval", approve: "approval",
  end: "end", finish: "end", stop: "end", done: "end",
};

function isObj(v: unknown): v is Raw {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function str(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

function firstString(config: Raw, keys: string[]): { key: string; value: string } | null {
  for (const key of keys) {
    const value = str(config[key]);
    if (value) return { key, value };
  }
  return null;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

const SERVICE_WORDS = /^(google[_ ]?sheets?|sheets?|spreadsheet|airtable|database|db|table|excel|notion|crm|storage)$/i;

function collectionFromLabel(label: string): string {
  const text = label.toLowerCase();
  const rules: Array<[RegExp, string]> = [
    [/lead/, "leads"],
    [/invoice/, "invoices"],
    [/ticket|support/, "tickets"],
    [/customer/, "customers"],
    [/order/, "orders"],
    [/contact|form|submission/, "submissions"],
    [/post|social/, "posts"],
    [/report|summary/, "reports"],
  ];
  for (const [re, name] of rules) if (re.test(text)) return name;
  const cleaned = slug(text.replace(/\b(save|store|add|insert|append|record|log|to|the|a|an|in|into|sheet|table|database|new)\b/g, " "));
  return cleaned || "records";
}

function normalizeTriggerType(raw: string, label: string, prompt: string): string {
  const v = raw.toLowerCase();
  if (["manual", "webhook", "schedule", "form"].includes(v)) return v;
  if (/form|submission|submit/.test(v)) return "form";
  if (/sched|cron|daily|weekly|hourly|monthly|time|interval|recurr/.test(v)) return "schedule";
  if (/webhook|http|api|event|hook/.test(v)) return "webhook";
  if (/manual|button|click|demand/.test(v)) return "manual";
  const hint = `${label} ${prompt}`.toLowerCase();
  if (/\b(every|daily|weekly|each (day|morning|week|monday|evening)|schedule|scheduled)\b/.test(hint)) return "schedule";
  if (/form|submitted|submission/.test(hint)) return "form";
  if (/webhook|received|arrives|comes in|created|new (lead|ticket|order|invoice)/.test(hint)) return "webhook";
  return "manual";
}

const DAYS: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

function normalizeCron(config: Raw, label: string, prompt: string): string {
  const candidates = [config.cron, config.schedule, config.cronExpression, config.cron_expression, config.expression, config.interval, config.frequency];
  for (const c of candidates) {
    const v = str(c);
    if (v.split(/\s+/).length === 5 && Number.isFinite(Number(v.split(/\s+/)[0])) && Number.isFinite(Number(v.split(/\s+/)[1]))) {
      return v;
    }
  }
  const text = [...candidates.map(str), label, prompt].join(" ").toLowerCase();
  let hour = 9;
  const at = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (at) {
    hour = Number(at[1]) % 12 + (at[3] === "pm" ? 12 : 0);
    const minute = at[2] ? Number(at[2]) : 0;
    return cronWith(minute, hour, text);
  }
  const at24 = text.match(/\bat\s+(\d{1,2}):(\d{2})\b/);
  if (at24) return cronWith(Number(at24[2]), Number(at24[1]), text);
  if (/hourly|every hour/.test(text)) return "0 * * * *";
  return cronWith(0, hour, text);
}

function cronWith(minute: number, hour: number, text: string): string {
  for (const [day, n] of Object.entries(DAYS)) {
    if (text.includes(day)) return `${minute} ${hour} * * ${n}`;
  }
  return `${minute} ${hour} * * *`;
}

function inferAction(config: Raw, label: string): string {
  const raw = [config.action, config.operation, config.kind, config.type, config.actionType, config.action_type]
    .map(str)
    .join(" ")
    .toLowerCase();
  const lab = label.toLowerCase();
  const provider = str(config.provider).toLowerCase();
  if (ACTION_KINDS.has(str(config.action))) return str(config.action);
  if (/draft_email|email|mail/.test(raw) || /e-?mail|reply|thank|follow[- ]?up|reminder/.test(lab) || /mail/.test(provider) || config.subject !== undefined || config.body !== undefined) {
    if (!/sheet|record|save|store/.test(lab) || /e-?mail/.test(lab)) return "draft_email";
  }
  if (/http|api|request|webhook_call|post_to/.test(raw) || str(config.url) || str(config.endpoint)) return "http_request";
  if (/save|store|insert|append|add|create|record|write|upsert|update|collection|sheet|database/.test(raw)) return "save_record";
  if (/log/.test(raw)) return "log";
  if (/integration|slack|notify/.test(raw) && provider) return "integration";
  if (/save|store|add|insert|append|record|sheet|table|database|crm|log to|file/.test(lab)) return "save_record";
  if (/slack|discord|telegram|whatsapp/.test(lab) || /slack|discord/.test(provider)) return "integration";
  if (provider) return "integration";
  return "log";
}

function normalizeOperator(raw: string): string {
  const v = raw.toLowerCase().trim();
  if (["equals", "contains", "exists", "lte", "gte"].includes(v)) return v;
  if (["==", "=", "===", "eq", "is", "equal", "equals_to", "equal_to"].includes(v)) return "equals";
  if (/contain|include|has/.test(v)) return "contains";
  if (/exist|present|not_empty|not empty|defined/.test(v)) return "exists";
  if (/<=|lte|at most|less_than_or_equal|less than or equal|max/.test(v)) return "lte";
  if (/>=|gte|at least|greater_than_or_equal|greater than or equal|min/.test(v)) return "gte";
  if (/<|>|less|greater|above|below/.test(v)) return /<|less|below/.test(v) ? "lte" : "gte";
  return "";
}

function normalizeField(raw: string): string {
  return raw
    .replace(/^\{\{\s*|\s*\}\}$/g, "")
    .replace(/^(trigger|payload|input|data|event|body)\./, "")
    .replace(/^data\./, "")
    .trim();
}

function delayFrom(config: Raw, label: string): { amount: number; unit: string } {
  const unitRaw = str(config.unit ?? config.units ?? config.timeUnit).toLowerCase();
  let unit = /hour|hr/.test(unitRaw) ? "hours" : /sec/.test(unitRaw) ? "seconds" : /day/.test(unitRaw) ? "days" : unitRaw ? "minutes" : "";
  let amount = Number(config.amount ?? config.duration ?? config.delay ?? config.wait ?? config.value ?? config.minutes ?? NaN);
  if (!unit && config.minutes !== undefined) unit = "minutes";
  if (!Number.isFinite(amount) || amount <= 0) {
    const text = [str(config.duration), str(config.delay), str(config.wait), label].join(" ").toLowerCase();
    const m = text.match(/(\d+(?:\.\d+)?)\s*(second|sec|minute|min|hour|hr|day)/);
    if (m) {
      amount = Number(m[1]);
      unit = /sec/.test(m[2]) ? "seconds" : /hour|hr/.test(m[2]) ? "hours" : /day/.test(m[2]) ? "days" : "minutes";
    }
  }
  if (!Number.isFinite(amount) || amount <= 0) amount = 1;
  if (!unit) unit = "minutes";
  if (unit === "days") {
    amount = amount * 24;
    unit = "hours";
  }
  return { amount, unit };
}

function normalizeType(rawType: unknown, label: string, config: Raw): NodeType {
  const t = str(rawType).toLowerCase().replace(/[\s-]+/g, "_");
  if ((NODE_TYPES as readonly string[]).includes(t)) return t as NodeType;
  if (TYPE_ALIASES[t]) return TYPE_ALIASES[t];
  for (const [alias, type] of Object.entries(TYPE_ALIASES)) {
    if (t.includes(alias)) return type;
  }
  const lab = label.toLowerCase();
  if (config.triggerType || config.trigger || /^(when|on |trigger|start)/.test(lab)) return "trigger";
  if (/^(end|done|finish)/.test(lab)) return "end";
  if (/\bif\b|check|condition|\?$/.test(lab)) return "condition";
  if (/wait|delay/.test(lab)) return "delay";
  if (/summar|classif|analy|categori|triage|generate|write|compose|\bai\b/.test(lab)) return "ai";
  if (/notify|alert|notification/.test(lab)) return "notification";
  if (/approv/.test(lab)) return "approval";
  return "action";
}

export type NormalizeResult = { graph: WorkflowGraph; notes: string[] };

export function normalizeGeneratedGraph(input: unknown, prompt: string): NormalizeResult {
  const notes: string[] = [];
  const raw = isObj(input) ? input : {};
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes.slice(0, 40) : [];
  const rawEdges = Array.isArray(raw.edges) ? raw.edges.slice(0, 80) : [];

  const idMap = new Map<string, string>();
  const nodes: WorkflowNode[] = [];
  rawNodes.forEach((item, index) => {
    const n = isObj(item) ? item : {};
    const data = isObj(n.data) ? n.data : {};
    let config: Raw = {};
    if (isObj(data.config)) config = { ...data.config };
    else if (isObj(n.config)) config = { ...n.config };
    else if (isObj(n.parameters)) config = { ...n.parameters };
    // Some models put config keys directly on the node or data.
    for (const source of [data, n]) {
      for (const [k, v] of Object.entries(source)) {
        if (!["label", "config", "name", "description", "id", "type", "position", "source", "target"].includes(k) && config[k] === undefined && (typeof v !== "object" || v === null)) {
          config[k] = v;
        }
      }
    }
    const label = str(data.label) || str(n.label) || str(data.name) || str(n.name) || str(n.type) || "Step";
    const originalId = str(n.id) || `n${index}`;
    let newId = originalId;
    let suffix = 1;
    while (nodes.some((x) => x.id === newId)) newId = `${originalId}_${suffix++}`;
    if (!idMap.has(originalId)) idMap.set(originalId, newId);
    const type = normalizeType(n.type ?? data.type ?? config.nodeType, label, config);
    nodes.push({
      id: newId,
      type,
      position: {
        x: 120,
        y: 40 + index * 120,
      },
      data: { label: label.slice(0, 80), config },
    });
  });

  // Triggers: exactly one.
  let triggers = nodes.filter((n) => n.type === "trigger");
  if (triggers.length === 0) {
    const triggerType = normalizeTriggerType("", "", prompt);
    const t: WorkflowNode = {
      id: "trigger",
      type: "trigger",
      position: { x: 120, y: 0 },
      data: { label: "Start", config: { triggerType } },
    };
    while (nodes.some((n) => n.id === t.id)) t.id = `${t.id}_start`;
    nodes.unshift(t);
    notes.push("Added a trigger step because the draft had none.");
    triggers = [t];
  }
  const trigger = triggers[0];
  for (const extra of triggers.slice(1)) {
    extra.type = "action";
    extra.data.config = { action: "log", message: extra.data.label };
    notes.push(`Changed extra trigger "${extra.data.label}" into a log step.`);
  }

  {
    const c = trigger.data.config;
    const rawTrigger = str(c.triggerType) || str(c.trigger) || str(c.event) || str(c.trigger_type) || str(c.type);
    const kind = normalizeTriggerType(rawTrigger, trigger.data.label, prompt);
    if (kind !== rawTrigger) notes.push(`Set the trigger to "${kind}".`);
    trigger.data.config = { ...c, triggerType: kind };
    if (kind === "schedule") {
      const cron = normalizeCron(c, trigger.data.label, prompt);
      if (cron !== str(c.cron)) notes.push(`Set the schedule to "${cron}" (UTC).`);
      trigger.data.config.cron = cron;
    }
  }

  for (const node of nodes) {
    if (node === trigger) continue;
    const c = node.data.config;
    const label = node.data.label;
    if (node.type === "action") {
      const kind = inferAction(c, label);
      if (kind !== str(c.action)) notes.push(`Set "${label}" to the ${kind.replace("_", " ")} action.`);
      c.action = kind;
      if (kind === "save_record") {
        let collection = str(c.collection);
        if (!collection) {
          const alt = firstString(c, [
            "collectionName", "collection_name", "sheet_name", "sheetName", "table_name", "tableName", "table",
            "sheet", "destination", "target", "database", "spreadsheet", "list", "bucket", "store", "record_type", "name",
          ]);
          if (alt) {
            collection = SERVICE_WORDS.test(alt.value) ? "" : alt.value;
            if (!collection) {
              const second = firstString(c, ["sheet_name", "sheetName", "table_name", "tableName", "collectionName"]);
              collection = second?.value ?? "";
            }
            if (collection) notes.push(`Used "${alt.key}" as the collection for "${label}".`);
          }
        }
        if (!collection) {
          collection = collectionFromLabel(label);
          notes.push(`Chose the collection "${collection}" for "${label}".`);
        }
        c.collection = slug(collection) || "records";
      }
      if (kind === "http_request") {
        if (!str(c.url)) {
          const alt = firstString(c, ["endpoint", "uri", "webhook_url", "webhookUrl", "request_url"]);
          if (alt && /^https?:\/\//i.test(alt.value)) c.url = alt.value;
        }
        if (!/^https?:\/\//i.test(str(c.url))) {
          c.action = "log";
          c.message = `${label}: no URL was provided, so this step only records a log entry.`;
          notes.push(`"${label}" had no URL, so it records a log entry instead of calling an external service.`);
        }
      }
      if (kind === "integration") {
        if (!str(c.provider)) {
          const alt = firstString(c, ["service", "app", "integration", "connector"]);
          const guess = alt?.value || (label.toLowerCase().match(/slack|discord|telegram|whatsapp|gmail|sheets|notion|hubspot/)?.[0] ?? "");
          if (guess) c.provider = slug(guess);
        }
        if (/sheet/.test(str(c.provider)) || /sheet/.test(label.toLowerCase())) {
          c.action = "save_record";
          c.collection = slug(firstString(c, ["sheet_name", "sheetName", "collection"])?.value ?? "") || collectionFromLabel(label);
          notes.push(`"${label}" saves to the FlowPilot collection "${c.collection}" because no spreadsheet is connected.`);
        } else if (/mail/.test(str(c.provider))) {
          c.action = "draft_email";
          notes.push(`"${label}" prepares an email draft because no mail connector is connected.`);
        } else if (!str(c.provider)) {
          c.action = "log";
          c.message = label;
        }
      }
      if (c.action === "draft_email") {
        if (!str(c.subject)) {
          const alt = firstString(c, ["email_subject", "emailSubject", "title"]);
          if (alt) c.subject = alt.value;
        }
        if (!str(c.body)) {
          const alt = firstString(c, ["email_body", "emailBody", "content", "text", "message", "html", "template", "body_template"]);
          // "value" is also used by structured output for unrelated fields; only use it if it reads like text.
          if (alt) c.body = alt.value;
        }
        if (!str(c.to)) {
          const alt = firstString(c, ["recipient", "to_email", "toEmail", "email_to"]);
          if (alt) c.to = alt.value;
        }
        const instruction = firstString(c, ["instruction", "instructions", "prompt", "purpose", "description"]);
        if (instruction && !str(c.instruction)) c.instruction = instruction.value;
      }
      if (c.action === "log" && !str(c.message)) {
        c.message = firstString(c, ["text", "note", "body"])?.value || label;
      }
    }
    if (node.type === "condition" || node.type === "filter") {
      if (!str(c.field)) {
        const alt = firstString(c, ["key", "property", "attribute", "path", "left", "variable", "fieldName", "field_name", "column"]);
        if (alt) c.field = alt.value;
      }
      if (!str(c.field) && isObj(c.condition)) {
        const inner = c.condition;
        c.field = str(inner.field);
        c.operator = str(inner.operator) || c.operator;
        if (c.value === undefined) c.value = inner.value;
      }
      if (!str(c.field) && Array.isArray(c.conditions) && isObj(c.conditions[0])) {
        const inner = c.conditions[0] as Raw;
        c.field = str(inner.field);
        c.operator = str(inner.operator) || c.operator;
        if (c.value === undefined) c.value = inner.value;
      }
      if (str(c.field)) c.field = normalizeField(str(c.field));
      if (!str(c.field)) {
        const lab = label.toLowerCase();
        const guess = lab.match(/\b(priority|status|email|score|amount|category|type|urgency|sentiment)\b/)?.[1];
        c.field = guess ?? "value";
        notes.push(`Used the field "${c.field}" for "${label}".`);
      }
      const opRaw = str(c.operator) || str(c.comparison) || str(c.op) || str(c.condition_operator);
      let op = normalizeOperator(opRaw);
      if (!op) op = c.value === undefined || str(c.value) === "" ? "exists" : "equals";
      if (op !== opRaw) notes.push(`Set the comparison for "${label}" to "${op}".`);
      c.operator = op;
      if (c.value === undefined) {
        const alt = firstString(c, ["expected", "compare", "right", "compareTo", "compare_to"]);
        if (alt) c.value = alt.value;
      }
    }
    if (node.type === "delay") {
      const d = delayFrom(c, label);
      c.amount = d.amount;
      c.unit = d.unit;
    }
    if (node.type === "notification") {
      if (!str(c.message)) {
        c.message = firstString(c, ["body", "text", "content", "notification", "title"])?.value || label;
      }
      if (!str(c.channel)) c.channel = "in_app";
    }
    if (node.type === "ai") {
      if (!str(c.instruction)) {
        c.instruction =
          firstString(c, ["prompt", "task", "instructions", "message", "description", "system_prompt", "query"])?.value || label;
      }
    }
    if (node.type === "transform") {
      if (!str(c.field)) {
        const alt = firstString(c, ["to", "target", "output", "outputField", "output_field"]);
        if (alt) c.field = alt.value;
      }
      if (!str(c.from)) {
        const alt = firstString(c, ["source", "input", "from_field", "sourceField"]);
        if (alt) c.from = normalizeField(alt.value);
      }
    }
  }

  // End node: exactly the ones present, add one if missing.
  if (!nodes.some((n) => n.type === "end")) {
    let endId = "end";
    while (nodes.some((n) => n.id === endId)) endId = `${endId}_node`;
    nodes.push({ id: endId, type: "end", position: { x: 120, y: 40 + nodes.length * 120 }, data: { label: "Done", config: {} } });
    notes.push("Added an end step.");
  }

  const ids = new Set(nodes.map((n) => n.id));
  const resolve = (v: unknown): string => {
    const s = str(v);
    return idMap.get(s) ?? s;
  };
  const edges: WorkflowEdge[] = [];
  rawEdges.forEach((item, index) => {
    const e = isObj(item) ? item : {};
    const source = resolve(e.source ?? e.from ?? e.sourceId ?? e.source_id);
    const target = resolve(e.target ?? e.to ?? e.targetId ?? e.target_id);
    if (!ids.has(source) || !ids.has(target) || source === target) return;
    if (edges.some((x) => x.source === source && x.target === target && (x.sourceHandle ?? null) === (str(e.sourceHandle ?? e.branch ?? e.label) || null))) return;
    let handle: string | null = str(e.sourceHandle ?? e.branch) || null;
    if (handle) {
      const h = handle.toLowerCase();
      handle = /^(false|no|else|fail|negative)$/.test(h) ? "false" : /^(true|yes|then|pass|positive)$/.test(h) ? "true" : handle;
    }
    edges.push({ id: str(e.id) || `e${index}`, source, target, sourceHandle: handle });
  });

  if (edges.length === 0 && nodes.length > 1) {
    // No usable connections: run the steps in the order the model listed them.
    const ordered = [trigger, ...nodes.filter((n) => n !== trigger && n.type !== "end"), ...nodes.filter((n) => n.type === "end")];
    for (let i = 0; i < ordered.length - 1; i++) {
      edges.push({ id: `e${i}`, source: ordered[i].id, target: ordered[i + 1].id });
    }
    notes.push("Connected the steps in order because the draft had no connections.");
  } else {
    // Make sure the trigger starts the flow.
    if (!edges.some((e) => e.source === trigger.id)) {
      const first = nodes.find((n) => n !== trigger && !edges.some((e) => e.target === n.id) && n.type !== "end")
        ?? nodes.find((n) => n !== trigger);
      if (first) {
        edges.push({ id: "e_trigger", source: trigger.id, target: first.id });
        notes.push("Connected the trigger to the first step.");
      }
    }
    // Connect steps that nothing leads to, and steps that lead nowhere, so no step is skipped.
    const orderIndex = new Map(nodes.map((n, i) => [n.id, i]));
    for (const node of nodes) {
      if (node === trigger || node.type === "end") continue;
      if (edges.some((e) => e.target === node.id)) continue;
      const before = [...nodes]
        .filter((n) => n.id !== node.id && n.type !== "end" && (orderIndex.get(n.id) ?? 0) < (orderIndex.get(node.id) ?? 0))
        .pop() ?? trigger;
      edges.push({ id: `e_in_${node.id}`, source: before.id, target: node.id });
      notes.push(`Connected "${node.data.label}" because nothing led to it.`);
    }
    const ends = nodes.filter((n) => n.type === "end");
    for (const end of ends) {
      if (!edges.some((e) => e.target === end.id)) {
        const dangling = nodes.filter((n) => n.type !== "end" && !edges.some((e) => e.source === n.id));
        for (const d of dangling) edges.push({ id: `e_end_${d.id}_${end.id}`, source: d.id, target: end.id });
      }
    }
    for (const node of nodes) {
      if (node.type === "end") continue;
      if (edges.some((e) => e.source === node.id)) continue;
      const end = ends[0];
      if (end && end.id !== node.id) edges.push({ id: `e_out_${node.id}`, source: node.id, target: end.id });
    }
  }

  // Condition branches: an edge without a handle only runs on "true". If a condition has a
  // single unhandled successor that is not the end, keep it, but make sure the "false" path
  // still reaches the end so the run completes with the remaining steps recorded.
  for (const node of nodes) {
    if (node.type !== "condition") continue;
    const outs = edges.filter((e) => e.source === node.id);
    if (outs.length === 1 && !outs[0].sourceHandle) {
      // Treat a lone outgoing edge as the continuation for both outcomes.
      outs[0].sourceHandle = null;
      const end = nodes.find((n) => n.type === "end");
      if (end && outs[0].target !== end.id) {
        edges.push({ id: `e_false_${node.id}`, source: node.id, target: outs[0].target, sourceHandle: "false" });
      }
    }
  }

  return { graph: { nodes, edges }, notes: [...new Set(notes)] };
}
