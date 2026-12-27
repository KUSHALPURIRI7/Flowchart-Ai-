import type { WorkflowGraph } from "../workflow/types";
import { explainGraph } from "../workflow/validate";

function node(
  id: string,
  type: WorkflowGraph["nodes"][number]["type"],
  label: string,
  config: Record<string, unknown>,
  x: number,
  y: number,
): WorkflowGraph["nodes"][number] {
  return { id, type, position: { x, y }, data: { label, config } };
}

export function demoWorkflowFromPrompt(prompt: string): {
  name: string;
  graph: WorkflowGraph;
  explanation: string;
  missing: string[];
  demo: true;
} {
  const text = prompt.toLowerCase();
  const wantsForm = /form|contact|lead|submit/.test(text);
  const wantsSchedule = /weekly|every day|schedule|monday|report/.test(text);
  const wantsEmail = /email|follow-up|follow up/.test(text);
  const wantsNotify = /notify|slack|team|alert/.test(text);
  const wantsSave = /save|store|record|sheet/.test(text) || wantsForm;
  const triggerType = wantsSchedule ? "schedule" : wantsForm ? "webhook" : "manual";

  const nodes: WorkflowGraph["nodes"] = [
    node(
      "trigger",
      "trigger",
      wantsForm ? "Contact form webhook" : wantsSchedule ? "Schedule" : "Manual start",
      {
        triggerType,
        cron: wantsSchedule ? "0 9 * * 1" : "",
      },
      80,
      40,
    ),
  ];
  const edges: WorkflowGraph["edges"] = [];
  let previous = "trigger";
  let y = 160;
  const add = (
    id: string,
    type: WorkflowGraph["nodes"][number]["type"],
    label: string,
    config: Record<string, unknown>,
  ) => {
    nodes.push(node(id, type, label, config, 80, y));
    edges.push({ id: `${previous}-${id}`, source: previous, target: id });
    previous = id;
    y += 120;
  };

  if (wantsSave) add("save", "action", "Save the submission", { action: "save_record", collection: "leads" });
  if (wantsNotify) {
    add("notify", "notification", "Notify the team", {
      message: "A new item arrived and needs a look.",
      channel: "in_app",
    });
  }
  if (wantsEmail) {
    add("draft", "action", "Prepare a follow-up email draft", {
      action: "draft_email",
      subject: "Thanks for getting in touch",
      body: "Thanks for your message. We will follow up shortly.",
    });
  }
  if (!wantsSave && !wantsNotify && !wantsEmail) {
    add("log", "action", "Record that the workflow ran", { action: "log", message: prompt.slice(0, 180) });
  }
  nodes.push(node("end", "end", "Done", {}, 80, y));
  edges.push({ id: `${previous}-end`, source: previous, target: "end" });

  const graph = { nodes, edges };
  const missing = [
    "This draft was built in demo mode, not by a live model.",
    triggerType === "webhook" ? "Activate only after you copy the webhook URL and secret." : "",
    wantsEmail ? "The email step prepares a draft. It does not send mail until an email connector is connected." : "",
  ].filter(Boolean);

  return {
    name: wantsForm ? "Contact form follow-up" : "New workflow",
    graph,
    explanation: `${explainGraph(graph)} Demo mode mapped your description with fixed rules.`,
    missing,
    demo: true,
  };
}

export function demoAssistantReply(prompt: string): string {
  return [
    "Demo mode is on because no free AI provider key is configured.",
    "I can still outline a workflow with fixed rules, but this is not a live model response.",
    `You asked: ${prompt.slice(0, 280)}`,
    "Add a Gemini API key to turn on the free-tier model, with Groq and OpenRouter free models as fallbacks.",
  ].join(" ");
}
