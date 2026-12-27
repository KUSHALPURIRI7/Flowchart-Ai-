# FlowPilot AI

Describe your work. Build your workflow. Automate the repetitive.

FlowPilot AI is a workflow automation app. You create an account, describe a task, review the generated workflow, test it, and activate it only after confirmation.

## What runs for real

- Email and password accounts, sessions, and workspace roles
- Workflow drafts, versions, visual editing, validation, tests, and activation
- Manual, webhook, and schedule triggers
- Save-record, in-app notification, email draft, delay, condition, and public HTTP actions
- Execution history, analytics from stored runs, team invites, plan limits, and admin stats
- Free-tier AI when a provider key is present: Gemini first, then Groq, then OpenRouter free models

## What is labeled demo or not connected

- If no AI key is set, the builder uses fixed rules and says it is demo mode
- Gmail, Sheets, Drive, Slack, Outlook, Teams, HubSpot, Notion, Trello, and Discord are not live. Demo mode simulates those steps and says so
- Email drafts are stored on the run. They are not sent
- Payments stay off until Dodo Payments, Razorpay, or Polar keys, webhook secrets, and plan IDs are set
- Proposed plan prices are not confirmed prices

## Local setup

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Without `DATABASE_URL`, the app uses a local PGlite database in `.pglite/`.

## Environment variables

Do not commit secrets.

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string in production |
| `GEMINI_API_KEY` | Google Gemini free-tier key. Default model: `gemini-3.5-flash-lite` |
| `GEMINI_MODEL` | Optional free-tier override: `gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.1-flash-lite` |
| `GROQ_API_KEY` | Optional free-tier fallback |
| `GROQ_MODEL` | Optional: `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b` |
| `OPENROUTER_API_KEY` | Optional fallback. Only `:free` models or `openrouter/free` are called |
| `OPENROUTER_MODEL` | Optional free model id ending in `:free` |
| `BILLING_PROVIDER` | `dodo`, `razorpay`, or `polar` |
| `DODO_PAYMENTS_API_KEY` | Dodo Payments API key |
| `DODO_PAYMENTS_WEBHOOK_KEY` | Dodo webhook secret |
| `DODO_PRODUCT_STARTER` / `PRO` / `BUSINESS` | Dodo product IDs |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Razorpay credentials |
| `RAZORPAY_PLAN_STARTER` / `PRO` / `BUSINESS` | Razorpay plan IDs |
| `POLAR_ACCESS_TOKEN` / `POLAR_WEBHOOK_SECRET` | Polar credentials |
| `POLAR_PRODUCT_STARTER` / `PRO` / `BUSINESS` | Polar product IDs |
| `POLAR_SERVER` | Set to `sandbox` for Polar sandbox |

Paid models are never selected by default. A model id outside the free allowlist is ignored.

## Database

Migrations live in `migrations/`. Production builds run `node scripts/migrate.mjs` when `DATABASE_URL` is set.

The first account created becomes the platform admin.

## Deploy

The app expects a Postgres database and server-side environment variables. Bind HTTP to the host port. Do not put API keys in frontend code.

Webhook URL for an active webhook workflow: `/api/hooks/<workflowId>` with header `x-flowpilot-secret`.

Billing webhooks:

- `/api/billing/webhook/dodo`
- `/api/billing/webhook/razorpay`
- `/api/billing/webhook/polar`

## Background jobs

Due delays and schedules are processed from the `jobs` table when the app handles requests. This is the background processor for hosts that do not keep a separate worker running.
