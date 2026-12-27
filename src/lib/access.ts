import { sqlOne } from "./db";
import type { SessionUser } from "./auth";

export type Role = "owner" | "admin" | "member";

export type Membership = {
  workspace_id: string;
  user_id: string;
  role: Role;
  workspace_name: string;
  plan_id: string;
  timezone: string;
  currency: string;
  sample_data: boolean;
};

const rank: Record<Role, number> = { member: 1, admin: 2, owner: 3 };

export async function membership(
  userId: string,
  workspaceId: string,
): Promise<Membership | null> {
  return sqlOne<Membership>(
    `select m.workspace_id, m.user_id, m.role, w.name as workspace_name, w.plan_id,
            w.timezone, w.currency, w.sample_data
     from workspace_members m
     join workspaces w on w.id = m.workspace_id
     where m.user_id = $1 and m.workspace_id = $2`,
    [userId, workspaceId],
  );
}

export async function requireMembership(
  user: SessionUser,
  workspaceId: string,
  minimum: Role = "member",
): Promise<Membership> {
  const row = await membership(user.id, workspaceId);
  if (!row) {
    const err = new Error("Workspace not found") as Error & { status: number };
    err.status = 404;
    throw err;
  }
  if (rank[row.role] < rank[minimum]) {
    const err = new Error("You do not have permission to do that") as Error & { status: number };
    err.status = 403;
    throw err;
  }
  return row;
}

export function canManage(role: Role): boolean {
  return role === "owner" || role === "admin";
}
