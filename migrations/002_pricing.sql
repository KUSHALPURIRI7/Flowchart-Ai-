-- Update plan prices and limits to the published pricing (USD).
-- Payments stay off; these rows only describe the plans.

update subscription_plans set
  description = 'For trying FlowPilot on a small set of workflows.',
  proposed_price_monthly_cents = 0,
  proposed_currency = 'USD',
  max_workflows = 3, max_executions_per_month = 100, max_members = 2, max_ai_requests_per_day = 20,
  features = '["AI builder in demo or free-tier mode","Webhook and HTTP actions","Execution history"]'::jsonb,
  sort_order = 1, updated_at = now()
where id = 'free';

update subscription_plans set
  name = 'Starter',
  description = 'For individuals. $5 per month, or $50 per year.',
  proposed_price_monthly_cents = 500,
  proposed_currency = 'USD',
  max_workflows = 15, max_executions_per_month = 2000, max_members = 1, max_ai_requests_per_day = 100,
  features = '["Everything in Free","More workflows and runs"]'::jsonb,
  sort_order = 2, updated_at = now()
where id = 'starter';

update subscription_plans set
  name = 'Pro',
  description = 'For freelancers and power users. $15 per month, or $150 per year.',
  proposed_price_monthly_cents = 1500,
  proposed_currency = 'USD',
  max_workflows = 50, max_executions_per_month = 20000, max_members = 3, max_ai_requests_per_day = 400,
  features = '["Everything in Starter","Higher limits","Analytics"]'::jsonb,
  sort_order = 3, updated_at = now()
where id = 'pro';

update subscription_plans set
  name = 'Business',
  description = 'For companies. $49 per month, or $490 per year. Up to 5 team seats and priority support.',
  proposed_price_monthly_cents = 4900,
  proposed_currency = 'USD',
  max_workflows = 200, max_executions_per_month = 100000, max_members = 5, max_ai_requests_per_day = 1500,
  features = '["Everything in Pro","Up to 5 team seats","Priority support"]'::jsonb,
  sort_order = 4, updated_at = now()
where id = 'business';

insert into subscription_plans (
  id, name, description, proposed_price_monthly_cents, proposed_currency, price_confirmed,
  max_workflows, max_executions_per_month, max_members, max_ai_requests_per_day, features, sort_order
) values (
  'team', 'Team', 'For larger teams. $99 per month, or $990 per year. Up to 15 team seats.', 9900, 'USD', false,
  500, 250000, 15, 5000, '["Everything in Business","Up to 15 team seats","Highest limits"]'::jsonb, 5
) on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  proposed_price_monthly_cents = excluded.proposed_price_monthly_cents,
  max_workflows = excluded.max_workflows,
  max_executions_per_month = excluded.max_executions_per_month,
  max_members = excluded.max_members,
  max_ai_requests_per_day = excluded.max_ai_requests_per_day,
  features = excluded.features,
  sort_order = excluded.sort_order,
  updated_at = now();
