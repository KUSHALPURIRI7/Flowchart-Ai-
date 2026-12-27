import { NextResponse } from "next/server";

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}

export function error(message: string, status = 400, extra?: Record<string, unknown>): NextResponse {
  return json({ error: message, ...extra }, status);
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return "unknown";
}

export function assertSameOrigin(request: Request): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return null;
  if (site) return error("Cross-site request blocked", 403);
  const origin = request.headers.get("origin");
  if (!origin) return error("Missing origin", 403);
  return null;
}

export async function readJson<T>(request: Request): Promise<T> {
  const text = await request.text();
  if (text.length > 200_000) throw new Error("Request body is too large");
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}
