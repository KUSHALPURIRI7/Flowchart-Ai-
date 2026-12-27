import type { WorkflowGraph } from "./workflow/types";

function g(
  nodes: WorkflowGraph["nodes"],
  edges: Array<[string, string]>,
): WorkflowGraph {
  return {
    nodes,
    edges: edges.map(([source, target]) => ({ id: `${source}-${target}`, source, target })),
  };
}

function n(
  id: string,
  type: WorkflowGraph["nodes"][number]["type"],
  label: string,
  config: Record<string, unknown>,
  y: number,
): WorkflowGraph["nodes"][number] {
  return { id, type, position: { x: 120, y }, data: { label, config } };
}

export type TemplateSeed = {
  slug: string;
  name: string;
  summary: string;
  trigger: string;
  actions: string;
  integrations: string[];
  limitations: string;
  graph: WorkflowGraph;
};

export const TEMPLATES: TemplateSeed[] = [
  {
    slug: "new-lead-notification",
    name: "New lead notification",
    summary: "Capture a new lead and tell the team.",
    trigger: "Webhook from a lead form.",
    actions: "Save the lead, notify the workspace, end.",
    integrations: ["webhook"],
    limitations: "Slack or email delivery stays in demo mode until those connectors are connected. The in-app notification is real.",
    graph: g(
      [
        n("t", "trigger", "Lead webhook", { triggerType: "webhook" }, 20),
        n("s", "action", "Save lead", { action: "save_record", collection: "leads" }, 140),
        n("n", "notification", "Notify sales", { message: "A new lead arrived.", channel: "in_app" }, 260),
        n("e", "end", "Done", {}, 380),
      ],
      [["t", "s"], ["s", "n"], ["n", "e"]],
    ),
  },
  {
    slug: "customer-onboarding",
    name: "Customer onboarding",
    summary: "Start onboarding when a customer is marked ready.",
    trigger: "Manual start with customer details.",
    actions: "Save the customer, wait, draft a welcome note.",
    integrations: [],
    limitations: "The welcome note is a draft stored in the run. No email is sent.",
    graph: g(
      [
        n("t", "trigger", "Manual start", { triggerType: "manual" }, 20),
        n("s", "action", "Save customer", { action: "save_record", collection: "customers" }, 140),
        n("d", "delay", "Wait 1 minute", { amount: 1, unit: "minutes" }, 260),
        n("m", "action", "Draft welcome note", { action: "draft_email", subject: "Welcome", body: "Welcome aboard." }, 380),
        n("e", "end", "Done", {}, 500),
      ],
      [["t", "s"], ["s", "d"], ["d", "m"], ["m", "e"]],
    ),
  },
  {
    slug: "sales-follow-up",
    name: "Sales follow-up",
    summary: "Prepare a follow-up after a sales conversation.",
    trigger: "Manual start.",
    actions: "Check that an email is present, then draft the follow-up.",
    integrations: [],
    limitations: "Does not send the email.",
    graph: g(
      [
        n("t", "trigger", "Manual start", { triggerType: "manual" }, 20),
        n("f", "filter", "Has email", { field: "email", operator: "exists" }, 140),
        n("m", "action", "Draft follow-up", { action: "draft_email", subject: "Following up", body: "Checking in on our conversation." }, 260),
        n("e", "end", "Done", {}, 380),
      ],
      [["t", "f"], ["f", "m"], ["m", "e"]],
    ),
  },
  {
    slug: "invoice-organization",
    name: "Invoice organization",
    summary: "File invoice details when they arrive.",
    trigger: "Webhook.",
    actions: "Save the invoice payload.",
    integrations: ["webhook"],
    limitations: "Google Drive and Sheets are not connected. The invoice is stored in FlowPilot.",
    graph: g(
      [
        n("t", "trigger", "Invoice webhook", { triggerType: "webhook" }, 20),
        n("s", "action", "Save invoice", { action: "save_record", collection: "invoices" }, 140),
        n("e", "end", "Done", {}, 260),
      ],
      [["t", "s"], ["s", "e"]],
    ),
  },
  {
    slug: "support-routing",
    name: "Customer support routing",
    summary: "Route a support request by priority.",
    trigger: "Webhook.",
    actions: "If priority is high, notify the workspace; otherwise save the ticket.",
    integrations: ["webhook"],
    limitations: "Routing is inside FlowPilot. Helpdesk connectors are not live.",
    graph: g(
      [
        n("t", "trigger", "Support webhook", { triggerType: "webhook" }, 20),
        n("c", "condition", "High priority?", { field: "priority", operator: "equals", value: "high" }, 140),
        n("n", "notification", "Alert support", { message: "A high priority ticket arrived.", channel: "in_app" }, 260),
        n("s", "action", "Save ticket", { action: "save_record", collection: "tickets" }, 260),
        n("e", "end", "Done", {}, 400),
      ],
      [["t", "c"], ["c", "n"], ["n", "s"], ["s", "e"]],
    ),
  },
  {
    slug: "weekly-reporting",
    name: "Weekly business reporting",
    summary: "Prepare a weekly summary on a schedule.",
    trigger: "Every Monday at 09:00 UTC.",
    actions: "Write a log entry for the weekly report.",
    integrations: [],
    limitations: "The schedule is checked when the app processes due jobs. It does not email the report.",
    graph: g(
      [
        n("t", "trigger", "Monday schedule", { triggerType: "schedule", cron: "0 9 * * 1" }, 20),
        n("a", "action", "Record weekly report", { action: "log", message: "Weekly report checkpoint." }, 140),
        n("e", "end", "Done", {}, 260),
      ],
      [["t", "a"], ["a", "e"]],
    ),
  },
  {
    slug: "appointment-reminders",
    name: "Appointment reminders",
    summary: "Queue a reminder after an appointment is booked.",
    trigger: "Webhook.",
    actions: "Wait, then create an in-app reminder.",
    integrations: ["webhook"],
    limitations: "SMS and email reminders are not sent. The reminder is stored in the workspace.",
    graph: g(
      [
        n("t", "trigger", "Booking webhook", { triggerType: "webhook" }, 20),
        n("d", "delay", "Wait 1 minute", { amount: 1, unit: "minutes" }, 140),
        n("n", "notification", "Reminder", { message: "An appointment reminder is due.", channel: "in_app" }, 260),
        n("e", "end", "Done", {}, 380),
      ],
      [["t", "d"], ["d", "n"], ["n", "e"]],
    ),
  },
  {
    slug: "team-task-assignment",
    name: "Team task assignment",
    summary: "Turn a request into an assigned task record.",
    trigger: "Manual start.",
    actions: "Save a task and notify the workspace.",
    integrations: [],
    limitations: "Does not create tasks in Trello or another external tool.",
    graph: g(
      [
        n("t", "trigger", "Manual start", { triggerType: "manual" }, 20),
        n("s", "action", "Save task", { action: "save_record", collection: "tasks" }, 140),
        n("n", "notification", "Notify assignee", { message: "A task was assigned.", channel: "in_app" }, 260),
        n("e", "end", "Done", {}, 380),
      ],
      [["t", "s"], ["s", "n"], ["n", "e"]],
    ),
  },
  {
    slug: "contact-form-processing",
    name: "Contact form processing",
    summary: "Save a contact form, notify the team, and draft a follow-up.",
    trigger: "Webhook from the contact form.",
    actions: "Save, notify, draft email.",
    integrations: ["webhook"],
    limitations: "The follow-up is a draft. Mail is not sent.",
    graph: g(
      [
        n("t", "trigger", "Contact form webhook", { triggerType: "webhook" }, 20),
        n("s", "action", "Save contact", { action: "save_record", collection: "contacts" }, 140),
        n("n", "notification", "Notify sales", { message: "A contact form was submitted.", channel: "in_app" }, 260),
        n("m", "action", "Draft follow-up", { action: "draft_email", subject: "Thanks for writing", body: "We received your message." }, 380),
        n("e", "end", "Done", {}, 500),
      ],
      [["t", "s"], ["s", "n"], ["n", "m"], ["m", "e"]],
    ),
  },
  {
    slug: "feedback-collection",
    name: "Customer feedback collection",
    summary: "Store feedback and flag low scores.",
    trigger: "Webhook.",
    actions: "Save feedback. If the score is low, notify the workspace.",
    integrations: ["webhook"],
    limitations: "Does not post to Slack or a survey tool.",
    graph: g(
      [
        n("t", "trigger", "Feedback webhook", { triggerType: "webhook" }, 20),
        n("s", "action", "Save feedback", { action: "save_record", collection: "feedback" }, 140),
        n("c", "condition", "Low score?", { field: "score", operator: "lte", value: "2" }, 260),
        n("n", "notification", "Flag low score", { message: "Low feedback score received.", channel: "in_app" }, 380),
        n("e", "end", "Done", {}, 500),
      ],
      [["t", "s"], ["s", "c"], ["c", "n"], ["n", "e"]],
    ),
  },
];
