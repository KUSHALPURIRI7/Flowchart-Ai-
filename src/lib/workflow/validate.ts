import { NODE_TYPES, type Readiness, type WorkflowGraph, type WorkflowNode } from "./types";

const ACTION_KINDS = new Set([
  "save_record",
  "http_request",
  "draft_email",
  "log",
  "integration",
]);

export function validateGraph(graph: WorkflowGraph): Readiness {
  const issues: Readiness["issues"] = [];
  const missing: string[] = [];
  const nodes = graph.nodes ?? [];
  const edges = graph.edges ?? [];
  const ids = new Set(nodes.map((node) => node.id));

  if (nodes.length === 0) {
    issues.push({ level: "error", message: "Add at least a trigger and an end step." });
  }

  for (const node of nodes) {
    if (!NODE_TYPES.includes(node.type)) {
      issues.push({ level: "error", message: `Unknown step type ${node.type}.`, nodeId: node.id });
    }
  }

  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      issues.push({ level: "error", message: "A connection points at a missing step." });
    }
    if (edge.source === edge.target) {
      issues.push({ level: "error", message: "A step cannot connect to itself." });
    }
  }

  const triggers = nodes.filter((node) => node.type === "trigger");
  if (triggers.length !== 1) {
    issues.push({ level: "error", message: "A workflow needs exactly one trigger." });
  }
  if (!nodes.some((node) => node.type === "end")) {
    issues.push({ level: "error", message: "A workflow needs an end step." });
  }

  const trigger = triggers[0];
  if (trigger) {
    const kind = String(trigger.data.config.triggerType ?? "");
    if (!["manual", "webhook", "schedule", "form"].includes(kind)) {
      issues.push({
        level: "error",
        message: "Choose a trigger: manual, webhook, schedule, or form.",
        nodeId: trigger.id,
      });
      missing.push("Trigger type");
    }
    if (kind === "schedule" && !String(trigger.data.config.cron ?? "").trim()) {
      issues.push({
        level: "error",
        message: "A scheduled trigger needs a schedule.",
        nodeId: trigger.id,
      });
      missing.push("Schedule");
    }
  }

  for (const node of nodes) {
    inspectNode(node, issues, missing);
  }

  const reachable = new Set<string>();
  if (trigger) {
    const stack = [trigger.id];
    while (stack.length) {
      const current = stack.pop()!;
      if (reachable.has(current)) continue;
      reachable.add(current);
      for (const edge of edges.filter((item) => item.source === current)) stack.push(edge.target);
    }
  }
  for (const node of nodes) {
    if (trigger && !reachable.has(node.id)) {
      issues.push({
        level: "warning",
        message: `${node.data.label} is not connected to the trigger.`,
        nodeId: node.id,
      });
    }
  }

  const executable = issues.every((issue) => issue.level !== "error") && missing.length === 0;
  return { executable, issues, missing };
}

function inspectNode(
  node: WorkflowNode,
  issues: Readiness["issues"],
  missing: string[],
): void {
  const config = node.data.config ?? {};
  if (node.type === "action") {
    const kind = String(config.action ?? "");
    if (!ACTION_KINDS.has(kind)) {
      issues.push({ level: "error", message: `${node.data.label} needs an action.`, nodeId: node.id });
      missing.push(`${node.data.label}: action`);
    }
    if (kind === "http_request" && !String(config.url ?? "").trim()) {
      issues.push({ level: "error", message: `${node.data.label} needs a URL.`, nodeId: node.id });
      missing.push(`${node.data.label}: URL`);
    }
    if (kind === "save_record" && !String(config.collection ?? "").trim()) {
      issues.push({
        level: "error",
        message: `${node.data.label} needs a collection name.`,
        nodeId: node.id,
      });
      missing.push(`${node.data.label}: collection`);
    }
    if (kind === "integration") {
      const provider = String(config.provider ?? "");
      if (!provider) {
        issues.push({
          level: "error",
          message: `${node.data.label} needs an integration.`,
          nodeId: node.id,
        });
        missing.push(`${node.data.label}: integration`);
      }
    }
  }
  if (node.type === "condition" || node.type === "filter") {
    if (!String(config.field ?? "").trim() || !String(config.operator ?? "").trim()) {
      issues.push({
        level: "error",
        message: `${node.data.label} needs a field and a comparison.`,
        nodeId: node.id,
      });
      missing.push(`${node.data.label}: condition`);
    }
  }
  if (node.type === "delay") {
    const amount = Number(config.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      issues.push({ level: "error", message: `${node.data.label} needs a delay.`, nodeId: node.id });
      missing.push(`${node.data.label}: delay`);
    }
  }
  if (node.type === "notification" && !String(config.message ?? "").trim()) {
    issues.push({
      level: "error",
      message: `${node.data.label} needs a message.`,
      nodeId: node.id,
    });
    missing.push(`${node.data.label}: message`);
  }
  if (node.type === "ai" && !String(config.instruction ?? "").trim()) {
    issues.push({
      level: "warning",
      message: `${node.data.label} has no instruction yet. It will use a demo summary until one is added.`,
      nodeId: node.id,
    });
  }
}

export function consequential(graph: WorkflowGraph): boolean {
  return graph.nodes.some((node) => {
    if (node.type === "notification") return true;
    if (node.type !== "action") return false;
    const kind = String(node.data.config.action ?? "");
    return kind === "http_request" || kind === "integration" || kind === "draft_email";
  });
}

export function explainGraph(graph: WorkflowGraph): string {
  const trigger = graph.nodes.find((node) => node.type === "trigger");
  const steps = graph.nodes
    .filter((node) => node.type !== "trigger" && node.type !== "end")
    .map((node) => node.data.label);
  const triggerText = trigger
    ? `Starts when ${String(trigger.data.config.triggerType ?? "a trigger is configured")}.`
    : "No trigger is configured.";
  return `${triggerText} Then it runs: ${steps.join("; ") || "no actions yet"}.`;
}
