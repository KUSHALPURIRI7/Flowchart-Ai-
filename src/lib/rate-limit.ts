import { sql, sqlOne } from "./db";

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ ok: boolean; retryAfter: number }> {
  const now = Date.now();
  const row = await sqlOne<{ count: number; reset_at: Date | string }>(
    "select count, reset_at from rate_limits where key = $1",
    [key],
  );
  const resetAt = row ? new Date(row.reset_at).getTime() : 0;
  if (!row || resetAt <= now) {
    await sql(
      `insert into rate_limits (key, count, reset_at) values ($1, 1, $2)
       on conflict (key) do update set count = 1, reset_at = excluded.reset_at`,
      [key, new Date(now + windowMs).toISOString()],
    );
    return { ok: true, retryAfter: 0 };
  }
  if (row.count >= limit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
  }
  await sql("update rate_limits set count = count + 1 where key = $1", [key]);
  return { ok: true, retryAfter: 0 };
}
