import { randomBytes, randomUUID } from "node:crypto";

export function id(): string {
  return randomUUID();
}

export function token(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function slugify(value: string): string {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "workspace"}-${randomBytes(3).toString("hex")}`;
}
