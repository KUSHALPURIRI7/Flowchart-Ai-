import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal"]);

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  if (!isIP(ip) || ip.includes(":")) return ip.includes(":");
  const n = ipv4ToInt(ip);
  const ranges: Array<[number, number]> = [
    [ipv4ToInt("0.0.0.0"), ipv4ToInt("0.255.255.255")],
    [ipv4ToInt("10.0.0.0"), ipv4ToInt("10.255.255.255")],
    [ipv4ToInt("127.0.0.0"), ipv4ToInt("127.255.255.255")],
    [ipv4ToInt("169.254.0.0"), ipv4ToInt("169.254.255.255")],
    [ipv4ToInt("172.16.0.0"), ipv4ToInt("172.31.255.255")],
    [ipv4ToInt("192.168.0.0"), ipv4ToInt("192.168.255.255")],
  ];
  return ranges.some(([start, end]) => n >= start && n <= end);
}

export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("The URL is not valid");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only http and https URLs are allowed");
  }
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed");
  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("That host is not allowed");
  }
  if (isIP(host) && isPrivateIp(host)) throw new Error("Private network addresses are not allowed");
  const records = await lookup(host, { all: true });
  if (records.length === 0) throw new Error("The host could not be resolved");
  for (const record of records) {
    if (isPrivateIp(record.address)) throw new Error("That host resolves to a private address");
  }
  return url;
}

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt: number): number {
  // attempt 1 -> ~0.7 s, attempt 2 -> ~2 s, plus jitter
  return 700 * 3 ** (attempt - 1) + Math.floor(Math.random() * 250);
}

/**
 * Fetches a public URL with a timeout per attempt.
 * GET and HEAD are retried on network errors, timeouts, 429 and 5xx.
 * Other methods are retried only when the server clearly did not process the request
 * (429, 502, 503, 504), so a POST is not repeated after it may already have been applied.
 */
export async function safeFetch(
  rawUrl: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; body: string; attempts: number }> {
  const url = await assertPublicHttpUrl(rawUrl);
  const method = (init.method ?? "GET").toUpperCase();
  const idempotent = method === "GET" || method === "HEAD";
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method,
        headers: init.headers,
        body: init.body,
        redirect: "manual",
        signal: controller.signal,
      });
      if (response.status >= 300 && response.status < 400) {
        throw Object.assign(new Error("Redirects are not followed for outbound requests"), { noRetry: true });
      }
      const retryableStatus =
        response.status === 429 ||
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504 ||
        (idempotent && response.status >= 500);
      if (retryableStatus && attempt < MAX_ATTEMPTS) {
        await response.body?.cancel().catch(() => undefined);
        await wait(backoffMs(attempt));
        continue;
      }
      const body = (await response.text()).slice(0, 8000);
      return { status: response.status, body, attempts: attempt };
    } catch (error) {
      if (error && typeof error === "object" && "noRetry" in error) throw error;
      lastError = error;
      if (!idempotent || attempt === MAX_ATTEMPTS) break;
      await wait(backoffMs(attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  const aborted = lastError instanceof Error && (lastError.name === "AbortError" || lastError.name === "TimeoutError");
  if (aborted) {
    throw new Error("The request to " + url.hostname + " timed out after " + REQUEST_TIMEOUT_MS / 1000 + " seconds");
  }
  const detail = lastError instanceof Error ? lastError.message : "network error";
  throw new Error("The request to " + url.hostname + " failed: " + detail.slice(0, 160));
}
