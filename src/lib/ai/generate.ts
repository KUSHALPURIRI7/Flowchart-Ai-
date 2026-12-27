import { completeChat, configuredProviders } from "./providers";
import { demoAssistantReply, demoWorkflowFromPrompt } from "./demo";
import type { WorkflowGraph } from "../workflow/types";
import { explainGraph, validateGraph } from "../workflow/validate";
import { normalizeGeneratedGraph } from "../workflow/normalize";

const SYSTEM = `You design workflows for FlowPilot AI.
Return only JSON with this shape:
{"name":"string","explanation":"string","missing":["string"],"graph":{"nodes":[{"id":"string","type":"...","data":{"label":"string","config":{}}}],"edges":[{"id":"string","source":"string","target":"string","sourceHandle":"true|false"}]}}

Node types and the exact config keys each one must use:
- trigger: config.triggerType is exactly one of "manual", "webhook", "schedule", "form". Use "form" when a form is submitted, "webhook" when data arrives from another system, "schedule" for daily/weekly/recurring runs. A schedule trigger also needs config.cron as five fields "minute hour * * weekday", e.g. "0 9 * * *" for every day at 09:00 UTC or "0 9 * * 1" for Mondays.
- action: config.action is exactly one of "save_record", "http_request", "draft_email", "log", "integration".
  - save_record (save, store, add to a sheet/table/CRM/database): config.collection is a short lowercase name such as "leads", "invoices", "tickets", "posts". Always use the key "collection", never destination, sheet, or table.
  - draft_email (any email, reply, reminder, thank-you, follow-up): config.subject and config.body. Write a real subject and a real body of 2-5 sentences. You may use {{field}} placeholders for trigger fields such as {{name}}, {{email}}, {{invoice_number}}. Emails are only drafted, never sent.
  - http_request: config.url (a full https URL) and config.method. Only use it if the user gave a URL.
  - log: config.message.
  - integration: config.provider. Only for third-party apps such as Slack.
- condition or filter: config.field (a trigger field name such as "priority", "email", "status", without {{ }}), config.operator (exactly one of "equals", "contains", "exists", "lte", "gte"), config.value. Edges leaving a condition use sourceHandle "true" or "false". Both branches must eventually reach the end step.
- delay: config.amount (a positive number) and config.unit ("seconds", "minutes", or "hours").
- transform: config.field and config.from.
- ai (summarize, classify, triage, categorize, analyze, write text): config.instruction, a clear instruction for what to produce from the trigger data.
- notification (notify or alert the team inside FlowPilot): config.message and config.channel "in_app".
- approval: no config needed.
- end: no config needed.

Rules:
- Exactly one trigger (first) and at least one end node (last).
- Connect every node with edges so every step is reachable from the trigger and leads to the end.
- Use the steps the user asked for. If the user asks for a summary, classification, or triage, include an ai step with an instruction.
- Never invent that Gmail, Slack, Google Sheets, or another third-party app is connected. Store sheet/table data with save_record.
- If an email should be sent, use draft_email and list "Emails are saved as drafts; no mail connector is connected." in missing.
- Do not include code, scripts, or secrets.
- Positions should stack vertically.`;

const CONFIG_KEYS = [
  "triggerType", "cron", "action", "collection", "url", "method", "provider", "subject", "body", "to",
  "message", "field", "operator", "value", "amount", "unit", "instruction", "channel", "from",
  "destination", "sheet", "sheet_name", "table",
];

export const WORKFLOW_SCHEMA: Record<string, unknown> = {
  type: "OBJECT",
  properties: {
    name: { type: "STRING" },
    explanation: { type: "STRING" },
    missing: { type: "ARRAY", items: { type: "STRING" } },
    graph: {
      type: "OBJECT",
      properties: {
        nodes: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              id: { type: "STRING" },
              type: {
                type: "STRING",
                enum: ["trigger", "action", "condition", "delay", "filter", "transform", "ai", "notification", "approval", "end"],
              },
              data: {
                type: "OBJECT",
                properties: {
                  label: { type: "STRING" },
                  config: {
                    type: "OBJECT",
                    properties: Object.fromEntries(CONFIG_KEYS.map((key) => [key, { type: "STRING" }])),
                  },
                },
                required: ["label", "config"],
              },
            },
            required: ["id", "type", "data"],
          },
        },
        edges: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              id: { type: "STRING" },
              source: { type: "STRING" },
              target: { type: "STRING" },
              sourceHandle: { type: "STRING" },
            },
            required: ["source", "target"],
          },
        },
      },
      required: ["nodes", "edges"],
    },
  },
  required: ["name", "graph"],
};

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON");
  return JSON.parse(text.slice(start, end + 1));
}

function graphFrom(parsed: unknown): unknown {
  if (!parsed || typeof parsed !== "object") return parsed;
  const obj = parsed as { graph?: unknown; nodes?: unknown };
  if (obj.graph && typeof obj.graph === "object") return obj.graph;
  if (Array.isArray(obj.nodes)) return obj;
  return obj.graph;
}

type Draft = {
  name: string;
  graph: WorkflowGraph;
  explanation: string;
  missing: string[];
  notes: string[];
  executable: boolean;
  problems: string[];
};

function buildDraft(text: string, prompt: string): Draft {
  const parsed = extractJson(text) as {
    name?: string;
    explanation?: string;
    missing?: unknown;
  };
  const normalized = normalizeGeneratedGraph(graphFrom(parsed), prompt);
  const readiness = validateGraph(normalized.graph);
  const problems = readiness.issues.filter((i) => i.level === "error").map((i) => i.message);
  return {
    name: String(parsed.name || "Generated workflow").slice(0, 80),
    graph: normalized.graph,
    explanation: String(parsed.explanation || explainGraph(normalized.graph)),
    missing: Array.isArray(parsed.missing) ? parsed.missing.map(String).filter(Boolean) : [],
    notes: normalized.notes,
    executable: readiness.executable,
    problems: [...problems, ...readiness.missing],
  };
}

export async function generateWorkflow(prompt: string): Promise<{
  name: string;
  graph: WorkflowGraph;
  explanation: string;
  missing: string[];
  demo: boolean;
  provider: string;
  model: string;
  readinessExecutable: boolean;
  adjustments: string[];
  repaired: boolean;
}> {
  if (configuredProviders().length === 0) {
    const demo = demoWorkflowFromPrompt(prompt);
    const readiness = validateGraph(demo.graph);
    return {
      ...demo,
      provider: "demo",
      model: "rules",
      readinessExecutable: readiness.executable,
      adjustments: [],
      repaired: false,
    };
  }
  const userPrompt = prompt.slice(0, 4000);
  const result = await completeChat(
    [
      { role: "system", content: SYSTEM },
      { role: "user", content: userPrompt },
    ],
    { responseSchema: WORKFLOW_SCHEMA, maxOutputTokens: 4096 },
  );

  let draft: Draft | null = null;
  let failure = "";
  try {
    draft = buildDraft(result.text, prompt);
  } catch (error) {
    failure = error instanceof Error ? error.message : "The draft could not be read";
  }

  let repaired = false;
  let provider = result.provider;
  let model = result.model;
  if (!draft || !draft.executable) {
    // One repair attempt: ask the model to fix the problems, then normalize again.
    const problems = draft ? draft.problems.join("; ") : failure;
    try {
      const fix = await completeChat(
        [
          { role: "system", content: SYSTEM },
          { role: "user", content: userPrompt },
          { role: "assistant", content: result.text.slice(0, 8000) },
          {
            role: "user",
            content: `That workflow is not executable yet. Problems: ${problems || "invalid JSON"}. Return the full corrected workflow as JSON in the same shape.`,
          },
        ],
        { responseSchema: WORKFLOW_SCHEMA, maxOutputTokens: 4096 },
      );
      const second = buildDraft(fix.text, prompt);
      if (!draft || second.executable || second.problems.length < draft.problems.length) {
        draft = second;
        provider = fix.provider;
        model = fix.model;
      }
      repaired = true;
    } catch {
      // Keep the first draft if the repair call fails.
    }
  }

  if (!draft) {
    // Both attempts were unreadable: fall back to a minimal, honest workflow.
    const fallback = normalizeGeneratedGraph({ nodes: [], edges: [] }, prompt).graph;
    fallback.nodes.splice(1, 0, {
      id: "log",
      type: "action",
      position: { x: 120, y: 160 },
      data: { label: "Record the request", config: { action: "log", message: userPrompt.slice(0, 180) } },
    });
    const fixed = normalizeGeneratedGraph(fallback, prompt).graph;
    const readiness = validateGraph(fixed);
    return {
      name: "Generated workflow",
      graph: fixed,
      explanation: explainGraph(fixed),
      missing: ["The AI reply could not be read, so this is a simple starting workflow. Edit it before use."],
      demo: false,
      provider,
      model,
      readinessExecutable: readiness.executable,
      adjustments: [],
      repaired,
    };
  }

  const readiness = validateGraph(draft.graph);
  return {
    name: draft.name,
    graph: draft.graph,
    explanation: draft.explanation,
    missing: [...new Set([...draft.missing, ...readiness.missing])],
    demo: false,
    provider,
    model,
    readinessExecutable: readiness.executable,
    adjustments: draft.notes,
    repaired,
  };
}

export async function assistantReply(prompt: string, context: string): Promise<{
  text: string;
  demo: boolean;
  provider: string;
  model: string;
}> {
  if (configuredProviders().length === 0) {
    return { text: demoAssistantReply(prompt), demo: true, provider: "demo", model: "rules" };
  }
  const result = await completeChat([
    {
      role: "system",
      content:
        "You are the FlowPilot assistant. Be concise. Do not claim an integration is connected. Do not invent metrics. If information is missing, say so.",
    },
    { role: "user", content: `${context}\n\nUser: ${prompt.slice(0, 4000)}` },
  ]);
  return { text: result.text, demo: false, provider: result.provider, model: result.model };
}
