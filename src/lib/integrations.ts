export type Connector = {
  id: string;
  name: string;
  auth: "none" | "api_key" | "oauth" | "webhook";
  worksNow: boolean;
  summary: string;
};

export const CONNECTORS: Connector[] = [
  {
    id: "webhook",
    name: "Webhooks",
    auth: "webhook",
    worksNow: true,
    summary: "Receive a signed webhook and start a workflow. This connector works without a third-party account.",
  },
  {
    id: "http",
    name: "REST APIs",
    auth: "none",
    worksNow: true,
    summary: "Send an HTTP request to a public URL. Private networks are blocked.",
  },
  {
    id: "gmail",
    name: "Gmail",
    auth: "oauth",
    worksNow: false,
    summary: "OAuth is not configured in this deployment. Demo mode can simulate a send and will say so.",
  },
  {
    id: "google_sheets",
    name: "Google Sheets",
    auth: "oauth",
    worksNow: false,
    summary: "OAuth is not configured. Demo mode can simulate a row write.",
  },
  {
    id: "google_drive",
    name: "Google Drive",
    auth: "oauth",
    worksNow: false,
    summary: "OAuth is not configured. Demo mode can simulate a file action.",
  },
  {
    id: "slack",
    name: "Slack",
    auth: "oauth",
    worksNow: false,
    summary: "OAuth is not configured. You can store a bot token later; until then demo mode only simulates a message.",
  },
  {
    id: "outlook",
    name: "Microsoft Outlook",
    auth: "oauth",
    worksNow: false,
    summary: "OAuth is not configured. Demo mode only.",
  },
  {
    id: "teams",
    name: "Microsoft Teams",
    auth: "oauth",
    worksNow: false,
    summary: "OAuth is not configured. Demo mode only.",
  },
  {
    id: "hubspot",
    name: "HubSpot",
    auth: "api_key",
    worksNow: false,
    summary: "A HubSpot token can be stored encrypted. Live calls stay off until that connector is finished; demo mode is labeled.",
  },
  {
    id: "notion",
    name: "Notion",
    auth: "oauth",
    worksNow: false,
    summary: "OAuth is not configured. Demo mode only.",
  },
  {
    id: "trello",
    name: "Trello",
    auth: "api_key",
    worksNow: false,
    summary: "API credentials are not connected. Demo mode only.",
  },
  {
    id: "discord",
    name: "Discord",
    auth: "webhook",
    worksNow: false,
    summary: "A Discord webhook URL can be stored later. Until then, demo mode only simulates a post.",
  },
];
