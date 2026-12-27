import { completeChat, configuredProviders } from "./providers";
import { demoAssistantReply, demoWorkflowFromPrompt } from "./demo";
import { NODE_TYPES, type WorkflowGraph } from "../workflow/types";
import { explainGraph, validateGraph } from "../workflow/validate";

const SYSTEM = `You design workflows for FlowPilot AI.
Return only JSON with this shape:
{"name":"string","explanation":"string","missing":["string"],"graph":{"nodes":[{"id":"string","type":"trigger|action|condition|delay|filter|transform|ai|notification|approval|end","position":{"x":0,"y":0},"data":{"label":"string","config":{}}}],"edges":[{"id":"string","source":"string","target":"string"}]}}
Rules:
- Exactly one trigger and one end node.
- Trigger config.triggerType is manual, webhook, schedule, or form.
- Action config.action is save_record, http_request, draft_email, log, or integration.
- Never invent that Gmail, Slack, or another third-party app is connected.
- If an email should be sent and no mail connector is available, use draft_email and list that limitation in missing.
- Do not include code, scripts, or secrets.
- Positions should stack vertically.`;

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON");
  return JSON.parse(text.slice(start, end + 1));
}

function normalizeGraph(input: unknown): WorkflowGraph {
  const raw = input as WorkflowGraph;
  if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
    throw new Error("The workflow graph is incomplete");
  }
  const nodes = raw.nodes.slice(0, 40).map((node, index) => ({
    id: String(node.id || `n${index}`),
    type: NODE_TYPES.includes(node.type) ? node.type : "action",
    position: {
      x: Number(node.position?.x ?? 80),
      y: Number(node.position?.y ?? 40 + index * 120),
    },
    data: {
      label: String(node.data?.label || node.type),
      config: node.data?.config && typeof node.data.config === "object" ? node.data.config : {},
    },
  }));
  const ids = new Set(nodes.map((node) => node.id));
  const edges = raw.edges
    .filter((edge) => ids.has(String(edge.source)) && ids.has(String(edge.target)))
    .slice(0, 60)
    .map((edge, index) => ({
      id: String(edge.id || `e${index}`),
      source: String(edge.source),
      target: String(edge.target),
      sourceHandle: edge.sourceHandle ?? null,
    }));
  return { nodes, edges };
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
}> {
  if (configuredProviders().length === 0) {
    const demo = demoWorkflowFromPrompt(prompt);
    const readiness = validateGraph(demo.graph);
    return {
      ...demo,
      provider: "demo",
      model: "rules",
      readinessExecutable: readiness.executable,
    };
  }
  const result = await completeChat([
    { role: "system", content: SYSTEM },
    { role: "user", content: prompt.slice(0, 4000) },
  ]);
  const parsed = extractJson(result.text) as {
    name?: string;
    explanation?: string;
    missing?: string[];
    graph?: unknown;
  };
  const graph = normalizeGraph(parsed.graph);
  const readiness = validateGraph(graph);
  return {
    name: String(parsed.name || "Generated workflow").slice(0, 80),
    graph,
    explanation: String(parsed.explanation || explainGraph(graph)),
    missing: [...(parsed.missing ?? []).map(String), ...readiness.missing],
    demo: false,
    provider: result.provider,
    model: result.model,
    readinessExecutable: readiness.executable,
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
