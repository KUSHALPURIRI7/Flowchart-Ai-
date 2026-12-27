export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type AiResult = {
  text: string;
  provider: string;
  model: string;
  demo: boolean;
};

const PROVIDER_TIMEOUT_MS = 25_000;

const GEMINI_FREE = new Set([
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite",
]);

const GROQ_FREE = new Set(["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"]);

function geminiModel(): string {
  const requested = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  return GEMINI_FREE.has(requested) ? requested : "gemini-3.5-flash-lite";
}

function groqModel(): string {
  const requested = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b";
  return GROQ_FREE.has(requested) ? requested : "openai/gpt-oss-20b";
}

function openRouterModel(): string {
  const requested = process.env.OPENROUTER_MODEL?.trim() || "z-ai/glm-5.3:free";
  if (requested === "openrouter/free" || requested.endsWith(":free")) return requested;
  return "z-ai/glm-5.3:free";
}

export function configuredProviders(): string[] {
  const names: string[] = [];
  if (process.env.GEMINI_API_KEY?.trim()) names.push("gemini");
  if (process.env.GROQ_API_KEY?.trim()) names.push("groq");
  if (process.env.OPENROUTER_API_KEY?.trim()) names.push("openrouter");
  return names;
}

class ProviderError extends Error {
  status: number;
  retryable: boolean;
  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

async function readError(response: Response): Promise<string> {
  const text = await response.text();
  return text.slice(0, 300);
}

export type ChatOptions = {
  /** Ask Gemini for JSON that follows this responseSchema (structured output). */
  responseSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
};

async function callGemini(messages: ChatMessage[], model: string, options: ChatOptions = {}): Promise<string> {
  const key = process.env.GEMINI_API_KEY!.trim();
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents,
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: options.maxOutputTokens ?? 2048,
          ...(options.responseSchema
            ? { responseMimeType: "application/json", responseSchema: options.responseSchema }
            : {}),
        },
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    },
  );
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw new ProviderError(`Gemini ${response.status}: ${await readError(response)}`, response.status, retryable);
  }
  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  if (!text.trim()) throw new ProviderError("Gemini returned an empty response", 502, true);
  return text;
}

async function callOpenAiCompatible(
  url: string,
  key: string,
  model: string,
  messages: ChatMessage[],
  extraHeaders: Record<string, string> = {},
): Promise<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      max_tokens: 2048,
    }),
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500 || response.status === 402;
    throw new ProviderError(`${model} ${response.status}: ${await readError(response)}`, response.status, retryable);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new ProviderError("The model returned an empty response", 502, true);
  return text;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function completeChat(messages: ChatMessage[], options: ChatOptions = {}): Promise<AiResult> {
  const attempts: Array<{ provider: string; model: string; run: () => Promise<string> }> = [];
  if (process.env.GEMINI_API_KEY?.trim()) {
    const primary = geminiModel();
    attempts.push({ provider: "gemini", model: primary, run: () => callGemini(messages, primary, options) });
    if (options.responseSchema) {
      // If structured output is rejected, retry the same model without the schema.
      attempts.push({
        provider: "gemini",
        model: primary,
        run: () => callGemini(messages, primary, { maxOutputTokens: options.maxOutputTokens }),
      });
    }
    if (primary !== "gemini-3.5-flash-lite") {
      attempts.push({
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        run: () => callGemini(messages, "gemini-3.5-flash-lite", { maxOutputTokens: options.maxOutputTokens }),
      });
    }
  }
  if (process.env.GROQ_API_KEY?.trim()) {
    const model = groqModel();
    attempts.push({
      provider: "groq",
      model,
      run: () =>
        callOpenAiCompatible(
          "https://api.groq.com/openai/v1/chat/completions",
          process.env.GROQ_API_KEY!.trim(),
          model,
          messages,
        ),
    });
  }
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    const model = openRouterModel();
    attempts.push({
      provider: "openrouter",
      model,
      run: () =>
        callOpenAiCompatible(
          "https://openrouter.ai/api/v1/chat/completions",
          process.env.OPENROUTER_API_KEY!.trim(),
          model,
          messages,
          { "HTTP-Referer": "https://flowpilot.local", "X-Title": "FlowPilot AI" },
        ),
    });
  }

  const errors: string[] = [];
  for (const attempt of attempts) {
    for (let i = 0; i < 3; i++) {
      try {
        const text = await attempt.run();
        return { text, provider: attempt.provider, model: attempt.model, demo: false };
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
        const retryable = timedOut || (error instanceof ProviderError ? error.retryable : true);
        const message = timedOut
          ? attempt.provider + " did not answer within " + PROVIDER_TIMEOUT_MS / 1000 + " seconds"
          : error instanceof Error ? error.message : "Provider failed";
        errors.push(message);
        if (!retryable) break;
        // Exponential backoff with a little jitter: about 0.6 s, then 1.8 s.
        if (i < 2) await sleep(600 * 3 ** i + Math.floor(Math.random() * 250));
      }
    }
  }
  const detail = errors[0] ? ` Last error: ${errors[0].slice(0, 180)}` : "";
  throw new Error(`No free AI provider could complete the request.${detail}`);
}
