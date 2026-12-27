import { cookies } from "next/headers";
import { sql, sqlOne } from "./db";
import { hashPassword, sha256, verifyPassword } from "./crypto";
import { id, token } from "./ids";

export const SESSION_COOKIE = "fp_session";
const SESSION_DAYS = 14;

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  is_platform_admin: boolean;
  timezone: string;
  currency: string;
  theme: string;
};

export async function createUser(input: {
  email: string;
  name: string;
  password: string;
}): Promise<SessionUser> {
  const email = input.email.trim().toLowerCase();
  const existing = await sqlOne("select id from users where email = $1", [email]);
  if (existing) throw new Error("An account with that email already exists");
  const count = await sqlOne<{ n: string }>("select count(*)::text as n from users");
  const userId = id();
  await sql(
    `insert into users (id, email, name, password_hash, is_platform_admin)
     values ($1, $2, $3, $4, $5)`,
    [userId, email, input.name.trim(), await hashPassword(input.password), Number(count?.n ?? 0) === 0],
  );
  const user = await sqlOne<SessionUser>(
    `select id, email, name, is_platform_admin, timezone, currency, theme from users where id = $1`,
    [userId],
  );
  if (!user) throw new Error("Could not create account");
  return user;
}

export async function authenticate(email: string, password: string): Promise<SessionUser | null> {
  const row = await sqlOne<SessionUser & { password_hash: string }>(
    `select id, email, name, is_platform_admin, timezone, currency, theme, password_hash
     from users where email = $1`,
    [email.trim().toLowerCase()],
  );
  if (!row) return null;
  const ok = await verifyPassword(password, row.password_hash);
  if (!ok) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    is_platform_admin: row.is_platform_admin,
    timezone: row.timezone,
    currency: row.currency,
    theme: row.theme,
  };
}

export async function createSession(userId: string): Promise<string> {
  const raw = token();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await sql(
    `insert into sessions (id, user_id, token_hash, expires_at) values ($1, $2, $3, $4)`,
    [id(), userId, sha256(raw), expires.toISOString()],
  );
  return raw;
}

export async function destroySession(raw: string | undefined): Promise<void> {
  if (!raw) return;
  await sql("delete from sessions where token_hash = $1", [sha256(raw)]);
}

export async function userFromToken(raw: string | undefined): Promise<SessionUser | null> {
  if (!raw) return null;
  const row = await sqlOne<SessionUser>(
    `select u.id, u.email, u.name, u.is_platform_admin, u.timezone, u.currency, u.theme
     from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(raw)],
  );
  if (row) {
    await sql("update sessions set last_seen_at = now() where token_hash = $1", [sha256(raw)]);
  }
  return row;
}

export function readSessionCookie(request: Request): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  const parts = header.split(";").map((part) => part.trim());
  const match = parts.find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  return match?.slice(SESSION_COOKIE.length + 1);
}

export async function requireUser(request: Request): Promise<SessionUser> {
  const user = await userFromToken(readSessionCookie(request));
  if (!user) {
    const err = new Error("Sign in required") as Error & { status: number };
    err.status = 401;
    throw err;
  }
  return user;
}

export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return userFromToken(jar.get(SESSION_COOKIE)?.value);
}

export function sessionCookie(raw: string, request: Request): string {
  const secure = new URL(request.url).protocol === "https:" || process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE}=${raw}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
