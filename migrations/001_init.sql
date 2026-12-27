create table users (
  id text primary key,
  email text not null unique,
  name text not null,
  password_hash text not null,
  is_platform_admin boolean not null default false,
  timezone text not null default 'UTC',
  currency text not null default 'USD',
  theme text not null default 'system',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sessions (
  id text primary key,
  user_id text not null references users(id),
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index sessions_user_id_idx on sessions(user_id);
create index sessions_expires_at_idx on sessions(expires_at);

create table workspaces (
  id text primary key,
  name text not null,
  slug text not null unique,
  owner_id text not null references users(id),
  timezone text not null default 'UTC',
  currency text not null default 'USD',
  plan_id text not null default 'free',
  sample_data boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workspaces_owner_id_idx on workspaces(owner_id);

create table workspace_members (
  id text primary key,
  workspace_id text not null references workspaces(id),
  user_id text not null references users(id),
  role text not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);
create index workspace_members_user_id_idx on workspace_members(user_id);

create table workspace_invites (
  id text primary key,
  workspace_id text not null references workspaces(id),
  email text not null,
  role text not null,
  token_hash text not null unique,
  invited_by text not null references users(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index workspace_invites_workspace_id_idx on workspace_invites(workspace_id);

create table subscription_plans (
  id text primary key,
  name text not null,
  description text not null,
  proposed_price_monthly_cents integer,
  proposed_currency text not null default 'USD',
  price_confirmed boolean not null default false,
  max_workflows integer not null,
  max_executions_per_month integer not null,
  max_members integer not null,
  max_ai_requests_per_day integer not null,
  features jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workflows (
  id text primary key,
  workspace_id text not null references workspaces(id),
  name text not null,
  description text not null default '',
  status text not null default 'draft',
  current_version integer not null default 1,
  trigger_type text,
  webhook_secret_hash text,
  webhook_secret_hint text,
  schedule_cron text,
  next_run_at timestamptz,
  requires_approval boolean not null default false,
  estimated_minutes_saved integer not null default 5,
  is_sample boolean not null default false,
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workflows_workspace_id_idx on workflows(workspace_id);
create index workflows_status_idx on workflows(workspace_id, status);
create index workflows_next_run_idx on workflows(next_run_at);

create table workflow_versions (
  id text primary key,
  workflow_id text not null references workflows(id),
  workspace_id text not null references workspaces(id),
  version integer not null,
  graph jsonb not null,
  explanation text not null default '',
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  unique (workflow_id, version)
);
create index workflow_versions_workspace_id_idx on workflow_versions(workspace_id);

create table workflow_nodes (
  id text primary key,
  workflow_id text not null references workflows(id),
  workspace_id text not null references workspaces(id),
  version integer not null,
  node_key text not null,
  type text not null,
  label text not null,
  config jsonb not null default '{}'::jsonb,
  position_x double precision not null default 0,
  position_y double precision not null default 0,
  created_at timestamptz not null default now()
);
create index workflow_nodes_workflow_idx on workflow_nodes(workflow_id, version);

create table workflow_connections (
  id text primary key,
  workflow_id text not null references workflows(id),
  workspace_id text not null references workspaces(id),
  version integer not null,
  edge_key text not null,
  source_key text not null,
  target_key text not null,
  source_handle text,
  created_at timestamptz not null default now()
);
create index workflow_connections_workflow_idx on workflow_connections(workflow_id, version);

create table workflow_executions (
  id text primary key,
  workspace_id text not null references workspaces(id),
  workflow_id text not null references workflows(id),
  workflow_version integer not null,
  status text not null,
  trigger_type text not null,
  trigger_payload jsonb not null default '{}'::jsonb,
  idempotency_key text,
  is_test boolean not null default false,
  is_sample boolean not null default false,
  error text,
  retry_count integer not null default 0,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index workflow_executions_idempotency_idx
  on workflow_executions(workflow_id, idempotency_key)
  where idempotency_key is not null;
create index workflow_executions_workspace_idx on workflow_executions(workspace_id, started_at desc);
create index workflow_executions_workflow_idx on workflow_executions(workflow_id, started_at desc);
create index workflow_executions_status_idx on workflow_executions(workspace_id, status);

create table execution_steps (
  id text primary key,
  execution_id text not null references workflow_executions(id),
  workspace_id text not null references workspaces(id),
  node_key text not null,
  node_type text not null,
  label text not null,
  status text not null,
  input jsonb,
  output jsonb,
  error text,
  attempt integer not null default 1,
  simulated boolean not null default false,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index execution_steps_execution_idx on execution_steps(execution_id);

create table jobs (
  id text primary key,
  workspace_id text not null references workspaces(id),
  execution_id text references workflow_executions(id),
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued',
  run_after timestamptz not null default now(),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  last_error text,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_due_idx on jobs(status, run_after);

create table integrations (
  id text primary key,
  workspace_id text not null references workspaces(id),
  provider text not null,
  status text not null default 'not_configured',
  mode text not null default 'disconnected',
  display_name text not null,
  config jsonb not null default '{}'::jsonb,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider)
);

create table integration_credentials (
  id text primary key,
  integration_id text not null references integrations(id),
  workspace_id text not null references workspaces(id),
  ciphertext text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index integration_credentials_workspace_idx on integration_credentials(workspace_id);

create table workflow_templates (
  id text primary key,
  slug text not null unique,
  name text not null,
  summary text not null,
  trigger_summary text not null,
  actions_summary text not null,
  required_integrations jsonb not null,
  limitations text not null,
  graph jsonb not null,
  created_at timestamptz not null default now()
);

create table notifications (
  id text primary key,
  workspace_id text not null references workspaces(id),
  user_id text references users(id),
  title text not null,
  body text not null,
  kind text not null default 'info',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_workspace_idx on notifications(workspace_id, created_at desc);

create table audit_logs (
  id text primary key,
  workspace_id text references workspaces(id),
  actor_user_id text references users(id),
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_workspace_idx on audit_logs(workspace_id, created_at desc);

create table usage_records (
  id text primary key,
  workspace_id text not null references workspaces(id),
  kind text not null,
  quantity integer not null default 1,
  period text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index usage_records_workspace_idx on usage_records(workspace_id, period, kind);

create table app_secrets (
  name text primary key,
  value text not null,
  created_at timestamptz not null default now()
);

create table rate_limits (
  key text primary key,
  count integer not null,
  reset_at timestamptz not null
);

create table stored_records (
  id text primary key,
  workspace_id text not null references workspaces(id),
  workflow_id text references workflows(id),
  execution_id text references workflow_executions(id),
  collection text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index stored_records_workspace_idx on stored_records(workspace_id, collection);

create table billing_events (
  id text primary key,
  provider text not null,
  event_id text not null,
  workspace_id text,
  payload jsonb not null,
  processed_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table workspace_subscriptions (
  id text primary key,
  workspace_id text not null unique references workspaces(id),
  provider text not null,
  provider_subscription_id text,
  plan_id text not null,
  status text not null,
  current_period_end timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

insert into subscription_plans (
  id, name, description, proposed_price_monthly_cents, proposed_currency, price_confirmed,
  max_workflows, max_executions_per_month, max_members, max_ai_requests_per_day, features, sort_order
) values
  ('free', 'Free', 'For trying FlowPilot on a small set of workflows.', 0, 'USD', false, 3, 100, 2, 20, '["AI builder in demo or free-tier mode","Webhook and HTTP actions","Execution history"]'::jsonb, 1),
  ('starter', 'Starter', 'Proposed tier for a solo operator. Price is not confirmed.', 1200, 'USD', false, 15, 2000, 5, 100, '["Everything in Free","More workflows and runs","Team invites"]'::jsonb, 2),
  ('pro', 'Pro', 'Proposed tier for a growing team. Price is not confirmed.', 3900, 'USD', false, 50, 20000, 15, 400, '["Everything in Starter","Higher limits","Analytics"]'::jsonb, 3),
  ('business', 'Business', 'Proposed tier for agencies and operations teams. Price is not confirmed.', 9900, 'USD', false, 200, 100000, 50, 1500, '["Everything in Pro","Larger workspace","Priority support placeholder"]'::jsonb, 4);
