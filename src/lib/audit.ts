import { sql } from "./db";
import { id } from "./ids";
import { redact } from "./crypto";

export async function audit(input: {
  workspaceId?: string | null;
  actorUserId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: unknown;
}): Promise<void> {
  await sql(
    `insert into audit_logs (id, workspace_id, actor_user_id, action, target_type, target_id, metadata)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      id(),
      input.workspaceId ?? null,
      input.actorUserId ?? null,
      input.action,
      input.targetType ?? null,
      input.targetId ?? null,
      JSON.stringify(redact(input.metadata ?? {})),
    ],
  );
}
