import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { z } from "zod";

export type ProviderName = "gemini" | "openai" | "anthropic";

export interface StructuredGenerationRequest<T> {
  prompt: string;
  systemInstruction?: string;
  geminiSchema: Record<string, unknown>;
  zodSchema: z.ZodType<T>;
  preferredFlashThinking?: ThinkingLevel;
  signal?: AbortSignal;
  overrideApiKey?: string;
}

export interface ProviderRuntimeConfig {
  provider: ProviderName;
  primaryModel: string;
  fallbackModel: string;
  baseUrl?: string;
  hasKey: boolean;
}

export interface LLMProvider {
  name: ProviderName;
  generateStructured<T>(req: StructuredGenerationRequest<T>): Promise<T>;
}

export class HttpStatusError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "HttpStatusError";
    this.status = status;
    this.code = code;
  }
}

export function resolveProviderConfig(): ProviderRuntimeConfig {
  const rawProvider = (process.env.LLM_PROVIDER || "gemini").trim().toLowerCase();
  const provider: ProviderName =
    rawProvider === "openai" || rawProvider === "anthropic" ? rawProvider : "gemini";

  if (provider === "openai") {
    const primaryModel = (
      process.env.LLM_PRIMARY_MODEL ||
      process.env.OPENAI_MODEL ||
      "gpt-4o-mini"
    ).trim();
    const fallbackModel = (
      process.env.LLM_FALLBACK_MODEL || primaryModel
    ).trim();
    const baseUrl = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").trim();
    const hasKey = Boolean(
      (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim()
    );
    return { provider, primaryModel, fallbackModel, baseUrl, hasKey };
  }

  if (provider === "anthropic") {
    const primaryModel = (
      process.env.LLM_PRIMARY_MODEL ||
      process.env.ANTHROPIC_MODEL ||
      "claude-3-5-haiku-latest"
    ).trim();
    const fallbackModel = (
      process.env.LLM_FALLBACK_MODEL || primaryModel
    ).trim();
    const hasKey = Boolean((process.env.ANTHROPIC_API_KEY || "").trim());
    return { provider, primaryModel, fallbackModel, hasKey };
  }

  const primaryModel = (
    process.env.GEMINI_PRIMARY_MODEL ||
    process.env.LLM_PRIMARY_MODEL ||
    "gemini-3.5-flash-lite"
  ).trim();
  const fallbackModel = (
    process.env.GEMINI_FALLBACK_MODEL ||
    process.env.LLM_FALLBACK_MODEL ||
    "gemini-4-hydrogen"
  ).trim();
  const rawGeminiKey = (process.env.GEMINI_API_KEY || "").trim();
  const hasKey = Boolean(rawGeminiKey && rawGeminiKey !== "MY_GEMINI_API_KEY");
  return { provider: "gemini", primaryModel, fallbackModel, hasKey };
}

export function resolveSafeThinkingLevel(
  model: string,
  preferred?: ThinkingLevel
): ThinkingLevel {
  const lowerModel = model.toLowerCase();
  if (lowerModel.startsWith("gemini-4")) {
    // gemini-4-* does not support ThinkingLevel.MINIMAL (400 INVALID_ARGUMENT)
    if (!preferred || preferred === ThinkingLevel.MINIMAL) {
      return ThinkingLevel.LOW;
    }
    return preferred;
  }
  return preferred ?? ThinkingLevel.MINIMAL;
}

export function extractStructuredErrorInfo(err: unknown): {
  status: number | null;
  code: string | null;
  message: string;
} {
  if (err instanceof HttpStatusError) {
    return { status: err.status, code: err.code ?? null, message: err.message };
  }
  if (
    (err instanceof DOMException || err instanceof Error) &&
    err.name === "TimeoutError"
  ) {
    return {
      status: 504,
      code: "DEADLINE_EXCEEDED",
      message: err.message || "Upstream model request timed out.",
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  if (err && typeof err === "object") {
    const rec = err as {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      error?: { code?: unknown; status?: unknown; message?: unknown };
      cause?: { status?: unknown; code?: unknown };
    };
    let rawStatus =
      typeof rec.status === "number"
        ? rec.status
        : typeof rec.statusCode === "number"
        ? rec.statusCode
        : typeof rec.error?.code === "number"
        ? rec.error.code
        : typeof rec.cause?.status === "number"
        ? rec.cause.status
        : null;
    let rawCode =
      typeof rec.error?.status === "string"
        ? rec.error.status
        : typeof rec.code === "string"
        ? rec.code
        : typeof rec.cause?.code === "string"
        ? rec.cause.code
        : null;
    let extractedMsg =
      typeof rec.error?.message === "string" ? rec.error.message : message;

    // @google/genai ApiError often serializes JSON into err.message
    if ((rawStatus === null || rawCode === null) && message.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(message) as {
          error?: { code?: unknown; status?: unknown; message?: unknown };
        };
        if (rawStatus === null && typeof parsed.error?.code === "number") {
          rawStatus = parsed.error.code;
        }
        if (rawCode === null && typeof parsed.error?.status === "string") {
          rawCode = parsed.error.status;
        }
        if (typeof parsed.error?.message === "string") {
          extractedMsg = parsed.error.message;
        }
      } catch {
        // ignore non-JSON message
      }
    }

    if (rawStatus !== null || rawCode !== null) {
      return {
        status: rawStatus,
        code: rawCode,
        message: extractedMsg,
      };
    }
  }
  return { status: null, code: null, message };
}

export function isTransientProviderError(err: unknown): boolean {
  if (
    (err instanceof DOMException || err instanceof Error) &&
    err.name === "AbortError"
  ) {
    return false;
  }

  const { status, code, message } = extractStructuredErrorInfo(err);
  if (status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (
    code === "UNAVAILABLE" ||
    code === "DEADLINE_EXCEEDED" ||
    code === "RESOURCE_EXHAUSTED" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT"
  ) {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes("deadline_exceeded") ||
    lower.includes("deadline expired") ||
    lower.includes("resource_exhausted") ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("econnreset") ||
    lower.includes("unavailable") ||
    lower.includes("high demand")
  );
}

export function formatProviderError(err: unknown): {
  status: number;
  message: string;
} {
  if (err instanceof Error && err.name === "AbortError") {
    return {
      status: 499,
      message: "Synthesis request was cancelled.",
    };
  }

  const { status, code, message } = extractStructuredErrorInfo(err);
  const lower = message.toLowerCase();

  if (lower.includes("is not configured") || status === 401) {
    return { status: 500, message };
  }
  if (
    status === 403 ||
    code === "PERMISSION_DENIED" ||
    code === "API_KEY_INVALID"
  ) {
    return {
      status: 403,
      message:
        "Provider API authentication failed. Please check your configured server API key.",
    };
  }
  if (status === 404 || code === "NOT_FOUND") {
    return {
      status: 404,
      message:
        "Configured model name was not found by the provider. Check GEMINI_PRIMARY_MODEL / LLM_PRIMARY_MODEL.",
    };
  }
  if (status === 429 || code === "RESOURCE_EXHAUSTED") {
    return {
      status: 429,
      message:
        "Rate limit or quota exceeded on the configured AI provider. Wait briefly and retry.",
    };
  }
  if (status === 503 || code === "UNAVAILABLE") {
    return {
      status: 503,
      message:
        "The synthesis model is temporarily experiencing high demand. Please retry in a few seconds.",
    };
  }
  if (
    status === 504 ||
    status === 408 ||
    code === "DEADLINE_EXCEEDED" ||
    lower.includes("timed out")
  ) {
    return {
      status: 504,
      message:
        "Synthesis timed out while waiting for the model. Please simplify the prompt or retry.",
    };
  }
  return {
    status: status && status >= 400 && status < 600 ? status : 502,
    message:
      "Synthesis could not be completed due to an upstream model error. Please retry.",
  };
}

function extractCleanJson(rawText: string): string {
  let trimmed = rawText.trim();
  if (trimmed.startsWith("```")) {
    trimmed = trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("Request aborted by client or server deadline");
    err.name = "AbortError";
    throw err;
  }
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error("Request aborted during backoff");
      err.name = "AbortError";
      reject(err);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function withTimeoutAndAbort<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  signal?: AbortSignal
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error("Request aborted");
      err.name = "AbortError";
      reject(err);
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      reject(new HttpStatusError(504, `${label} timed out after ${ms}ms`, "DEADLINE_EXCEEDED"));
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error("Request aborted");
      err.name = "AbortError";
      reject(err);
    };

    signal?.addEventListener("abort", onAbort, { once: true });

    promise.then(
      (val) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

function defaultTimeoutForModel(model: string): number {
  return model.toLowerCase().startsWith("gemini-4") ? 58000 : 32000;
}

class GeminiProvider implements LLMProvider {
  name: ProviderName = "gemini";

  async generateStructured<T>(req: StructuredGenerationRequest<T>): Promise<T> {
    const cfg = resolveProviderConfig();
    const apiKey = (req.overrideApiKey || process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      throw new HttpStatusError(
        500,
        "GEMINI_API_KEY is not configured. Set it in your environment or Settings > Secrets."
      );
    }

    const userAgent = (process.env.GEMINI_USER_AGENT || "aistudio-build").trim();
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 95000,
        headers: userAgent ? { "User-Agent": userAgent } : undefined,
      },
    });

    const sameModel = cfg.primaryModel === cfg.fallbackModel;
    const primaryTimeout = defaultTimeoutForModel(cfg.primaryModel);
    const fallbackTimeout = defaultTimeoutForModel(cfg.fallbackModel);
    const jitter = () => Math.floor(Math.random() * 500);

    const attempts = [
      {
        model: cfg.primaryModel,
        thinkingLevel: resolveSafeThinkingLevel(cfg.primaryModel, req.preferredFlashThinking),
        timeoutMs: primaryTimeout,
        delayBeforeMs: 0,
      },
      {
        model: cfg.fallbackModel,
        thinkingLevel: resolveSafeThinkingLevel(cfg.fallbackModel, ThinkingLevel.LOW),
        timeoutMs: fallbackTimeout,
        delayBeforeMs: sameModel ? 1200 + jitter() : 350,
      },
      {
        model: cfg.primaryModel,
        thinkingLevel: resolveSafeThinkingLevel(cfg.primaryModel, req.preferredFlashThinking),
        timeoutMs: primaryTimeout,
        delayBeforeMs: 1400 + jitter(),
      },
      {
        model: cfg.fallbackModel,
        thinkingLevel: resolveSafeThinkingLevel(cfg.fallbackModel, ThinkingLevel.LOW),
        timeoutMs: fallbackTimeout,
        delayBeforeMs: 2200 + jitter(),
      },
      {
        model: cfg.primaryModel,
        thinkingLevel: resolveSafeThinkingLevel(cfg.primaryModel, req.preferredFlashThinking),
        timeoutMs: primaryTimeout,
        delayBeforeMs: 3000 + jitter(),
      },
    ];

    let lastError: unknown;
    let slowTimeouts = 0;

    for (const attempt of attempts) {
      throwIfAborted(req.signal);
      try {
        await sleepWithAbort(attempt.delayBeforeMs, req.signal);
        throwIfAborted(req.signal);

        const timeoutSignal = AbortSignal.timeout(attempt.timeoutMs);
        const attemptSignal = req.signal
          ? AbortSignal.any([req.signal, timeoutSignal])
          : timeoutSignal;

        const runStreamCall = async (): Promise<string> => {
          const stream = await ai.models.generateContentStream({
            model: attempt.model,
            contents: req.prompt,
            config: {
              abortSignal: attemptSignal,
              ...(req.systemInstruction ? { systemInstruction: req.systemInstruction } : {}),
              responseMimeType: "application/json",
              responseSchema: req.geminiSchema,
              thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
            },
          });

          let accumulated = "";
          for await (const chunk of stream) {
            throwIfAborted(req.signal);
            if (timeoutSignal.aborted) {
              throw new HttpStatusError(
                504,
                `${attempt.model} timed out after ${attempt.timeoutMs}ms`,
                "DEADLINE_EXCEEDED"
              );
            }
            if (chunk.text) {
              accumulated += chunk.text;
            }
          }
          return accumulated;
        };

        const rawText = await withTimeoutAndAbort(
          runStreamCall().catch((streamErr) => {
            if (req.signal?.aborted) {
              const abortErr = new Error("Request aborted");
              abortErr.name = "AbortError";
              throw abortErr;
            }
            if (
              timeoutSignal.aborted ||
              ((streamErr instanceof DOMException || streamErr instanceof Error) &&
                streamErr.name === "TimeoutError")
            ) {
              throw new HttpStatusError(
                504,
                `${attempt.model} timed out after ${attempt.timeoutMs}ms`,
                "DEADLINE_EXCEEDED"
              );
            }
            throw streamErr;
          }),
          attempt.timeoutMs + 1000,
          attempt.model,
          req.signal
        );

        const clean = extractCleanJson(rawText);
        if (!clean) {
          throw new HttpStatusError(502, `Model ${attempt.model} returned an empty response.`);
        }
        const parsedJson = JSON.parse(clean);
        return req.zodSchema.parse(parsedJson);
      } catch (err) {
        lastError = err;
        if (
          (err instanceof DOMException || err instanceof Error) &&
          err.name === "AbortError"
        ) {
          throw err;
        }
        const info = extractStructuredErrorInfo(err);
        if (info.status === 504 || info.code === "DEADLINE_EXCEEDED") {
          slowTimeouts++;
        }
        const isSchemaOrJson =
          err instanceof SyntaxError || err?.constructor?.name === "ZodError";
        if (!isSchemaOrJson && !isTransientProviderError(err)) {
          throw err;
        }
        console.warn(
          `[GeminiProvider] Attempt (${attempt.model}) failed: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
        if (slowTimeouts >= 2) {
          throw err;
        }
      }
    }

    throw lastError;
  }
}

class OpenAICompatibleProvider implements LLMProvider {
  name: ProviderName = "openai";

  async generateStructured<T>(req: StructuredGenerationRequest<T>): Promise<T> {
    const cfg = resolveProviderConfig();
    const apiKey = (
      req.overrideApiKey ||
      process.env.OPENAI_API_KEY ||
      process.env.LLM_API_KEY ||
      ""
    ).trim();
    if (!apiKey) {
      throw new HttpStatusError(
        500,
        "OPENAI_API_KEY (or LLM_API_KEY) is not configured for the openai provider."
      );
    }
    const baseUrl = (cfg.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.primaryModel,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `${req.systemInstruction ?? ""}\nRespond strictly with valid JSON matching the requested schema.`,
          },
          { role: "user", content: req.prompt },
        ],
      }),
      signal: req.signal
        ? AbortSignal.any([req.signal, AbortSignal.timeout(45000)])
        : AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new HttpStatusError(res.status, errText || `HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = extractCleanJson(data.choices?.[0]?.message?.content ?? "");
    if (!content) {
      throw new HttpStatusError(502, "OpenAI-compatible provider returned empty content.");
    }
    return req.zodSchema.parse(JSON.parse(content));
  }
}

class AnthropicProvider implements LLMProvider {
  name: ProviderName = "anthropic";

  async generateStructured<T>(req: StructuredGenerationRequest<T>): Promise<T> {
    const cfg = resolveProviderConfig();
    const apiKey = (req.overrideApiKey || process.env.ANTHROPIC_API_KEY || "").trim();
    if (!apiKey) {
      throw new HttpStatusError(
        500,
        "ANTHROPIC_API_KEY is not configured for the anthropic provider."
      );
    }

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: cfg.primaryModel,
        max_tokens: 4096,
        system: `${req.systemInstruction ?? ""}\nRespond strictly with a single valid JSON object and no markdown wrapper.`,
        messages: [{ role: "user", content: req.prompt }],
      }),
      signal: req.signal
        ? AbortSignal.any([req.signal, AbortSignal.timeout(45000)])
        : AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new HttpStatusError(res.status, errText || `HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      content?: { type: string; text?: string }[];
    };
    const rawText = data.content?.find((c) => c.type === "text")?.text ?? "";
    const clean = extractCleanJson(rawText);
    if (!clean) {
      throw new HttpStatusError(502, "Anthropic provider returned empty content.");
    }
    return req.zodSchema.parse(JSON.parse(clean));
  }
}

export function createConfiguredProvider(): LLMProvider {
  const cfg = resolveProviderConfig();
  if (cfg.provider === "openai") return new OpenAICompatibleProvider();
  if (cfg.provider === "anthropic") return new AnthropicProvider();
  return new GeminiProvider();
}

export function logStartupConfiguration(): void {
  const cfg = resolveProviderConfig();
  const sandboxUrl = (process.env.SANDBOX_API_URL || "").trim();
  console.log(
    `[AlgoSynth] Provider=${cfg.provider} PrimaryModel=${cfg.primaryModel} FallbackModel=${cfg.fallbackModel} KeyConfigured=${cfg.hasKey} Sandbox=${
      sandboxUrl ? "piston" : "quickjs-wasm"
    }`
  );
  if (!cfg.hasKey) {
    console.warn(
      `[AlgoSynth] Warning: API key for provider "${cfg.provider}" is not configured.`
    );
  }
}
