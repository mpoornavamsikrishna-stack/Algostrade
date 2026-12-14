function sleepClient(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function extractHtmlTitle(html: string): string {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match ? match[1].trim().slice(0, 80) : "";
}

async function waitForBackendReady(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch("/api/health", {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      const text = (await res.text()).trim();
      if (res.ok && text.startsWith("{")) {
        return;
      }
    } catch {
      // ignore transient network errors while container wakes
    }
    await sleepClient(1200);
  }
}

export class HtmlGatewayResponseError extends Error {
  status: number;
  title: string;
  constructor(status: number, html: string) {
    const title = extractHtmlTitle(html);
    super(
      `The server returned an HTML page instead of API data (HTTP ${status}${
        title ? ` · "${title}"` : ""
      }). If your preview session woke from idle or expired, reload the page and try again.`
    );
    this.status = status;
    this.title = title;
  }
}

export class RequestCancelledError extends Error {
  constructor(message = "Synthesis cancelled.") {
    super(message);
    this.name = "RequestCancelledError";
  }
}

export function parseSseFrames<T>(
  frames: string[],
  onStage?: (stage: string) => void
): T | null {
  let finalResult: T | null = null;

  for (const frame of frames) {
    if (!frame.trim()) continue;
    const lines = frame.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) continue;
    const payloadStr = dataLines.join("\n");
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payloadStr) as Record<string, unknown>;
    } catch {
      throw new Error("Received an incomplete synthesis frame. Please retry.");
    }

    if (eventName === "stage" && typeof parsed.message === "string") {
      onStage?.(parsed.message);
    } else if (eventName === "error") {
      throw new Error(
        typeof parsed.error === "string"
          ? parsed.error
          : "Synthesis stream reported an error."
      );
    } else if (eventName === "result") {
      finalResult = parsed as unknown as T;
    }
  }

  return finalResult;
}

function linkAbortSignals(
  externalSignal?: AbortSignal,
  timeoutMs = 165000
): { signal: AbortSignal; cleanup: () => void; wasTimedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      window.clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export async function getJson<T>(url: string, timeoutMs = 15000): Promise<T> {
  const { signal, cleanup } = linkAbortSignals(undefined, timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
    const text = (await res.text()).trim();
    if (text.startsWith("<")) {
      throw new HtmlGatewayResponseError(res.status, text);
    }
    const parsed = text ? JSON.parse(text) : null;
    if (!res.ok) {
      throw new Error((parsed as { error?: string } | null)?.error || `HTTP ${res.status}`);
    }
    return parsed as T;
  } finally {
    cleanup();
  }
}

export async function postJson<T>(
  url: string,
  payload: unknown,
  timeoutMs = 165000,
  externalSignal?: AbortSignal
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { signal, cleanup, wasTimedOut } = linkAbortSignals(
      externalSignal,
      timeoutMs
    );

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal,
      });

      const rawText = await res.text();
      const trimmed = rawText.trim();

      if (trimmed.startsWith("<")) {
        throw new HtmlGatewayResponseError(res.status, trimmed);
      }

      let parsed: unknown = null;
      if (trimmed) {
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          throw new Error(
            `Received an unreadable response from the server (HTTP ${res.status}). Please try again.`
          );
        }
      }

      if (!res.ok) {
        const errObj = parsed as { error?: string } | null;
        throw new Error(
          errObj?.error || `Request failed with HTTP status ${res.status}.`
        );
      }

      return parsed as T;
    } catch (err) {
      lastError = err;
      if (err instanceof DOMException && err.name === "AbortError") {
        if (!wasTimedOut()) {
          throw new RequestCancelledError();
        }
        throw new Error(
          `The request timed out after ${Math.round(
            timeoutMs / 1000
          )} seconds. Try simplifying the problem description or retrying.`
        );
      }
      if (err instanceof HtmlGatewayResponseError && attempt === 0) {
        await waitForBackendReady();
        continue;
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  throw lastError;
}

export async function streamSynthesize<T>(
  payload: unknown,
  onStage?: (stage: string) => void,
  timeoutMs = 165000,
  externalSignal?: AbortSignal
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { signal, cleanup, wasTimedOut } = linkAbortSignals(
      externalSignal,
      timeoutMs
    );

    try {
      const res = await fetch("/api/synthesize-stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
        signal,
      });

      const contentType = res.headers.get("content-type") || "";
      if (
        !res.ok ||
        contentType.includes("application/json") ||
        contentType.includes("text/html")
      ) {
        const rawText = await res.text();
        const trimmed = rawText.trim();
        if (trimmed.startsWith("<")) {
          throw new HtmlGatewayResponseError(res.status, trimmed);
        }
        let parsedErrMsg = "";
        try {
          const parsedErr = JSON.parse(trimmed) as { error?: string };
          parsedErrMsg = parsedErr.error || "";
        } catch {
          parsedErrMsg = "";
        }
        throw new Error(
          parsedErrMsg || `Synthesis failed with HTTP status ${res.status}.`
        );
      }

      if (!res.body) {
        throw new Error("Streaming response body unavailable.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalResult: T | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        const maybeResult = parseSseFrames<T>(frames, onStage);
        if (maybeResult) {
          finalResult = maybeResult;
        }
      }

      if (buffer.trim()) {
        const trailingResult = parseSseFrames<T>([buffer], onStage);
        if (trailingResult) {
          finalResult = trailingResult;
        }
      }

      if (!finalResult) {
        throw new Error("Synthesis stream ended without returning a result. Please retry.");
      }

      return finalResult;
    } catch (err) {
      lastError = err;
      if (err instanceof DOMException && err.name === "AbortError") {
        if (!wasTimedOut()) {
          throw new RequestCancelledError();
        }
        throw new Error(
          `Synthesis timed out after ${Math.round(
            timeoutMs / 1000
          )} seconds. Please simplify the problem or retry.`
        );
      }
      if (err instanceof HtmlGatewayResponseError && attempt === 0) {
        onStage?.("Backend waking up — reconnecting to synthesis engine...");
        await waitForBackendReady();
        continue;
      }
      if (err instanceof HtmlGatewayResponseError) {
        return await postJson<T>(
          "/api/synthesize",
          payload,
          timeoutMs,
          externalSignal
        );
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  throw lastError;
}
