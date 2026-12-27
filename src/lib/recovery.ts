import { sql } from "./db";

export const INTERRUPTED_MESSAGE =
  "Interrupted: the server restarted or was redeployed while this run was in progress. Steps that already finished are listed above. Run the workflow again if you still need the result.";

/**
 * Marks runs left in 'running' by a previous process as failed, with a clear message.
 * Runs that are 'waiting' (delay) or 'waiting_approval' live in the database and are not touched.
 * A run is only treated as interrupted when it started before this process booted and has
 * shown no activity for a few minutes, so a run that is genuinely in progress is never marked.
 */
export async function recoverInterruptedRuns(): Promise<number> {
  const bootAt = new Date(Date.now() - Math.round(process.uptime() * 1000)).toISOString();
  const stale = await sql<{ id: string; workspace_id: string }>(
    "update workflow_executions e" +
      " set status = 'failed', error = $2, completed_at = now()" +
      " where e.status = 'running'" +
      " and e.started_at < $1::timestamptz" +
      " and coalesce((select max(s.started_at) from execution_steps s where s.execution_id = e.id), e.started_at) < now() - interval '3 minutes'" +
      " returning e.id, e.workspace_id",
    [bootAt, INTERRUPTED_MESSAGE],
  );
  for (const row of stale) {
    await sql(
      "update execution_steps set status = 'failed', error = $2, completed_at = now()" +
        " where execution_id = $1 and status in ('running', 'waiting')",
      [row.id, "Interrupted by a server restart."],
    ).catch(() => undefined);
  }
  // Jobs that were mid-flight when the process stopped would otherwise stay 'running' forever.
  await sql(
    "update jobs set status = case when attempts < max_attempts then 'queued' else 'failed' end," +
      " last_error = 'Requeued after a server restart', updated_at = now()" +
      " where status = 'running' and updated_at < $1::timestamptz and updated_at < now() - interval '3 minutes'",
    [bootAt],
  );
  // Executions stuck in 'queued' from a previous process never started; say so in history.
  await sql(
    "update workflow_executions set status = 'failed', error = $2, completed_at = now()" +
      " where status = 'queued' and started_at < $1::timestamptz and started_at < now() - interval '3 minutes'",
    [bootAt, "Interrupted: the server restarted before this run started. Run the workflow again."],
  );
  if (stale.length) console.log("recovery: marked " + stale.length + " interrupted run(s) as failed");
  return stale.length;
}

let lastCheck = 0;
let inFlight: Promise<void> | null = null;

/** Runs recovery at most once a minute. Safe to call from request handlers. */
export async function recoverIfDue(): Promise<void> {
  if (Date.now() - lastCheck < 60_000) return;
  if (inFlight) return inFlight;
  lastCheck = Date.now();
  inFlight = recoverInterruptedRuns()
    .then(() => undefined)
    .catch((error: unknown) => {
      console.error("recovery failed:", error instanceof Error ? error.message : error);
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
