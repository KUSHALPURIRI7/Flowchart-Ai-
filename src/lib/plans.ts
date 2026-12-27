import { sql, sqlOne } from "./db";

export type Plan = {
  id: string;
  name: string;
  description: string;
  proposed_price_monthly_cents: number | null;
  proposed_currency: string;
  price_confirmed: boolean;
  max_workflows: number;
  max_executions_per_month: number;
  max_members: number;
  max_ai_requests_per_day: number;
  features: string[];
};

export async function getPlan(planId: string): Promise<Plan> {
  const plan = await sqlOne<Plan>("select * from subscription_plans where id = $1", [planId]);
  if (!plan) throw new Error("Plan not found");
  return plan;
}

export async function listPlans(): Promise<Plan[]> {
  return sql<Plan>("select * from subscription_plans order by sort_order");
}

export function monthPeriod(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function dayPeriod(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export async function usageCount(workspaceId: string, kind: string, period: string): Promise<number> {
  const row = await sqlOne<{ n: string }>(
    `select coalesce(sum(quantity), 0)::text as n from usage_records
     where workspace_id = $1 and kind = $2 and period = $3`,
    [workspaceId, kind, period],
  );
  return Number(row?.n ?? 0);
}

export async function recordUsage(
  workspaceId: string,
  kind: string,
  period: string,
  quantity = 1,
): Promise<void> {
  const { id } = await import("./ids");
  await sql(
    `insert into usage_records (id, workspace_id, kind, quantity, period)
     values ($1, $2, $3, $4, $5)`,
    [id(), workspaceId, kind, quantity, period],
  );
}

export async function assertLimit(
  workspaceId: string,
  planId: string,
  kind: "workflows" | "executions" | "members" | "ai",
): Promise<void> {
  const plan = await getPlan(planId);
  if (kind === "workflows") {
    const row = await sqlOne<{ n: string }>(
      "select count(*)::text as n from workflows where workspace_id = $1",
      [workspaceId],
    );
    if (Number(row?.n ?? 0) >= plan.max_workflows) {
      throw Object.assign(new Error(`The ${plan.name} plan allows ${plan.max_workflows} workflows.`), {
        status: 402,
      });
    }
  }
  if (kind === "executions") {
    const used = await usageCount(workspaceId, "execution", monthPeriod());
    if (used >= plan.max_executions_per_month) {
      throw Object.assign(
        new Error(`The ${plan.name} plan allows ${plan.max_executions_per_month} executions this month.`),
        { status: 402 },
      );
    }
  }
  if (kind === "members") {
    const row = await sqlOne<{ n: string }>(
      "select count(*)::text as n from workspace_members where workspace_id = $1",
      [workspaceId],
    );
    if (Number(row?.n ?? 0) >= plan.max_members) {
      throw Object.assign(new Error(`The ${plan.name} plan allows ${plan.max_members} members.`), {
        status: 402,
      });
    }
  }
  if (kind === "ai") {
    const used = await usageCount(workspaceId, "ai", dayPeriod());
    if (used >= plan.max_ai_requests_per_day) {
      throw Object.assign(
        new Error(`The ${plan.name} plan allows ${plan.max_ai_requests_per_day} AI requests today.`),
        { status: 402 },
      );
    }
  }
}
