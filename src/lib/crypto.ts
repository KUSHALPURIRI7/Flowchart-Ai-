import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { sql, sqlOne } from "./db";

const scrypt = promisify(scryptCb);

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

async function encryptionKey(): Promise<Buffer> {
  const existing = await sqlOne<{ value: string }>(
    "select value from app_secrets where name = $1",
    ["credential_encryption_key"],
  );
  if (existing) return Buffer.from(existing.value, "hex");
  const value = randomBytes(32).toString("hex");
  await sql(
    "insert into app_secrets (name, value) values ($1, $2) on conflict (name) do nothing",
    ["credential_encryption_key", value],
  );
  const saved = await sqlOne<{ value: string }>(
    "select value from app_secrets where name = $1",
    ["credential_encryption_key"],
  );
  if (!saved) throw new Error("Could not persist encryption key");
  return Buffer.from(saved.value, "hex");
}

export async function encryptSecret(plain: string): Promise<string> {
  const key = await encryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export async function decryptSecret(payload: string): Promise<string> {
  const [iv, tag, data] = payload.split(".");
  if (!iv || !tag || !data) throw new Error("Invalid secret payload");
  const key = await encryptionKey();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

const SECRET_KEYS = /(password|secret|token|authorization|api[_-]?key|cookie)/i;

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = SECRET_KEYS.test(key) ? "[redacted]" : redact(entry);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 24 && /^(sk-|dodo_|whsec_|rzp_)/.test(value)) {
    return "[redacted]";
  }
  return value;
}
