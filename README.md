# FlowPilot AI

**Describe your work. Build your workflow. Automate the repetitive.**

FlowPilot AI turns a plain-English description of a task into a workflow you can edit in a visual node editor, test with sample data, and track in a run history. The AI behind the builder is Google Gemini.

- **Live app:** https://flowpilot-ai-selb.onrender.com
- **Android app (APK):** [Download FlowPilot AI v1.0.0 for Android](https://github.com/KUSHALPURIRI7/Flowchart-Ai-/releases/download/v1.0.0/FlowPilot-AI-v1.0.0.apk)
- **Pricing:** https://flowpilot-ai-selb.onrender.com/pricing

## Screenshots

| Home | AI Builder |
| --- | --- |
| ![FlowPilot AI home page](docs/screenshots/01-landing-desktop.png) | ![AI Builder turning a prompt into a workflow](docs/screenshots/02-ai-prompt-to-workflow-desktop.png) |

| Node editor | Execution history |
| --- | --- |
| ![Visual node editor](docs/screenshots/03-node-editor-desktop.png) | ![Execution history](docs/screenshots/04-run-history-desktop.png) |

| Pricing | Mobile |
| --- | --- |
| ![Pricing page](docs/screenshots/05-pricing-desktop.png) | ![FlowPilot AI on a phone](docs/screenshots/06-landing-mobile.png) |

## How it works

1. Describe a repetitive task in plain English, for example: "When a webhook receives a new order, save it to the orders collection and notify me in the app."
2. The AI Builder turns it into a workflow with a trigger and steps.
3. Review and edit the steps in the visual node editor.
4. Test it with sample data. Nothing is activated until you confirm.
5. Every run and each step's result is recorded in Execution History.

## What works today

- Email and password accounts, sessions, and team workspaces with invites
- AI Builder: a plain-English prompt becomes a workflow draft (Google Gemini)
- Visual node editor: add, edit, duplicate, delete and connect steps
- Test with sample data, then Activate (with confirmation) or Pause
- Triggers: manual, webhook, form webhook and schedule
- Steps that run: save record, HTTP request to public URLs, log, transform, condition/filter, delay, approval, in-app notification, AI step (Gemini) and email draft
- Execution History with each run's status and step results
- 10 templates, plan limits, and an admin view
- Installable web app (PWA) for phones and desktops, plus an Android app (APK)

## Coming soon or demo only

- **Third-party connectors** such as Gmail, Google Sheets, Google Drive, Slack, Outlook, Microsoft Teams, HubSpot, Notion, Trello and Discord are **not live**. Their steps run only in labeled demo mode, which simulates the step and says so.
- **Email steps create a draft** stored with the run. No email is sent.
- **Payments are coming soon.** The Free plan is available now, and nothing is charged.

## Android app

The Android app is a Trusted Web Activity that opens the live FlowPilot AI app full-screen.

1. Download [FlowPilot-AI-v1.0.0.apk](https://github.com/KUSHALPURIRI7/Flowchart-Ai-/releases/download/v1.0.0/FlowPilot-AI-v1.0.0.apk) on your Android phone.
2. Open the downloaded file. If Android asks, allow installs from your browser or file manager.
3. Tap **Install**, then open **FlowPilot AI**.

Requires Android 7.0 or newer and an internet connection. It is not on Google Play yet. All releases: [GitHub Releases](https://github.com/KUSHALPURIRI7/Flowchart-Ai-/releases).

The app is verified against this site through [`/.well-known/assetlinks.json`](https://flowpilot-ai-selb.onrender.com/.well-known/assetlinks.json).

## Tech stack

- Next.js 15, React 19, TypeScript, Tailwind CSS
- React Flow (`@xyflow/react`) for the visual node editor
- PostgreSQL (PGlite for local development)
- Google Gemini API for the AI Builder and AI steps
- Progressive Web App: manifest, icons, service worker and offline page
- Android: Trusted Web Activity built with Bubblewrap
- Hosted on Render

## Local setup

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without `DATABASE_URL`, the app uses a local PGlite database in `.pglite/`.

Environment variables (never commit secrets):

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string in production |
| `GEMINI_API_KEY` | Google Gemini API key for the AI Builder |
| `GEMINI_MODEL` | Optional Gemini model override |
| `GROQ_API_KEY`, `OPENROUTER_API_KEY` | Optional free-tier fallbacks |
| `BILLING_PROVIDER` and provider keys | Optional. Payments stay off until these are set |

Migrations live in `migrations/`. The first account created becomes the platform admin.

## Made by

**Kushal Puri**, a 17-year-old Class 12 student from Meerut, Uttar Pradesh, India, who builds on one Android phone.

- GitHub: [KUSHALPURIRI7](https://github.com/KUSHALPURIRI7)
- X: [@kushalpuriri7](https://x.com/kushalpuriri7)
- Contact: kushalpuri120@gmail.com
