-- UPI payment requests (manual verification).
-- Customers in India pay the listed INR amount to the FlowPilot UPI ID and submit the
-- 12-digit UPI transaction ID (UTR). A platform admin checks the payment in the UPI app
-- and approves or rejects it. Approving upgrades the workspace plan until plan_expires_at.

create table if not exists payment_requests (
  id text primary key,
  user_id text not null references users(id),
  workspace_id text not null references workspaces(id),
  plan_id text not null check (plan_id in ('founding', 'starter', 'pro', 'business', 'team')),
  billing_period text not null check (billing_period in ('monthly', 'annual', 'once')),
  amount_inr integer not null check (amount_inr > 0),
  utr text not null unique check (utr ~ '^[0-9]{12}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  reviewed_by text references users(id),
  reviewed_at timestamptz,
  plan_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payment_requests_user_idx on payment_requests (user_id, created_at desc);
create index if not exists payment_requests_status_idx on payment_requests (status, created_at desc);
create index if not exists payment_requests_workspace_idx on payment_requests (workspace_id);
