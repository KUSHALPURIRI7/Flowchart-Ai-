export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const WAKE_MESSAGE =
  "The server is waking up or temporarily unavailable. Your unsaved editor changes are kept as a local draft in this browser. Please wait a few seconds and try again.";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const idempotent = method === "GET" || method === "HEAD";
  // Reads are retried while a sleeping server wakes up. Writes are not retried automatically,
  // so an action is never applied twice.
  const tries = idempotent ? 3 : 1;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= tries; attempt++) {
    let response: Response;
    try {
      response = await fetch(path, {
        ...init,
        headers: {
          "content-type": "application/json",
          ...(init?.headers ?? {}),
        },
      });
    } catch (error) {
      lastError = error;
      if (attempt < tries) {
        await sleep(1500 * attempt);
        continue;
      }
      throw new ApiError("Could not reach FlowPilot. Check your internet connection and try again.", 0);
    }
    const text = await response.text();
    let data: Record<string, unknown> = {};
    let parsed = false;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      parsed = true;
    } catch {
      parsed = false;
    }
    const gateway = response.status === 502 || response.status === 503 || response.status === 504;
    if ((gateway || (!parsed && response.status !== 401)) && attempt < tries) {
      await sleep(1500 * attempt);
      continue;
    }
    if (gateway || (!parsed && !response.ok)) {
      throw new ApiError(WAKE_MESSAGE, response.status);
    }
    if (!response.ok) {
      const message = typeof data.error === "string" ? data.error : "Request failed";
      throw new ApiError(message, response.status);
    }
    return data as T;
  }
  throw new ApiError(lastError instanceof Error ? WAKE_MESSAGE : "Request failed", 0);
}

export function workspaceQuery(workspaceId: string | null): string {
  return workspaceId ? `workspaceId=${encodeURIComponent(workspaceId)}` : "";
}
