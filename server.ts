import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import fs from "fs";
import path from "path";
import {
  AdversarialTestRequestSchema,
  ArenaBenchmarkRequestSchema,
  BenchmarkRequestSchema,
  DecompileRequestSchema,
  FuzzRequestSchema,
  InvariantVerifyRequestSchema,
  MutationTestRequestSchema,
  RunTestsRequestSchema,
  ScopeCheckRequestSchema,
  SynthesisRequestSchema,
  TraceRequestSchema,
} from "./src/schemas/synthesis.ts";
import {
  createConfiguredProvider,
  formatProviderError,
  logStartupConfiguration,
  resolveProviderConfig,
} from "./server/providers.ts";
import {
  runAdversarialTestGeneration,
  runArenaAlternativeBenchmark,
  runClarificationCheck,
  runDecompilePipeline,
  runInteractiveRepair,
  runScopeCheck,
  runSynthesisPipeline,
  runTranslation,
} from "./server/pipeline.ts";
import {
  benchmarkJavaScriptComplexity,
  executeInvariantChecks,
  findSafeScaleLimit,
  fuzzAgainstOracle,
  getConfiguredSandboxUrl,
  runMutationTests,
  runVerificationSuite,
  traceJavaScriptExecution,
} from "./server/sandbox.ts";

function resolveServerPort(): number {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--port=")) {
      const p = Number(arg.slice(7));
      if (Number.isInteger(p) && p > 0) return p;
    } else if (arg === "--port" && i + 1 < argv.length) {
      const p = Number(argv[i + 1]);
      if (Number.isInteger(p) && p > 0) return p;
    }
  }
  const envPort = Number(process.env.PORT);
  return Number.isInteger(envPort) && envPort > 0 ? envPort : 3000;
}

const PORT = resolveServerPort();
const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

app.use(express.json({ limit: "512kb" }));

const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AI_RATE_LIMIT_MAX || 25),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: "AI synthesis rate limit exceeded for your IP. Please wait a few minutes before retrying.",
    });
  },
});

const sandboxRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.SANDBOX_RATE_LIMIT_MAX || 45),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: "Sandbox execution rate limit exceeded. Please wait briefly before running tests again.",
    });
  },
});

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireProtectedApiAccess(req: Request, res: Response, next: NextFunction): void {
  const configuredToken = (process.env.API_ACCESS_TOKEN || "").trim();
  if (configuredToken) {
    const authHeader = req.header("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!bearer || !timingSafeEquals(bearer, configuredToken)) {
      res.status(401).json({
        error: "Unauthorized. Provide a valid Bearer API_ACCESS_TOKEN.",
      });
      return;
    }
  }

  // Block cross-origin browser submissions when Origin header is present
  const origin = req.header("origin");
  const expectedHost = (req.header("x-forwarded-host") || req.header("host") || "").toLowerCase();
  if (origin && expectedHost) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host.toLowerCase() !== expectedHost) {
        res.status(403).json({
          error: "Cross-origin API request rejected.",
        });
        return;
      }
    } catch {
      res.status(403).json({ error: "Invalid Origin header." });
      return;
    }
  }

  next();
}

function getOptionalOverrideKey(req: Request): string | undefined {
  if (process.env.ALLOW_USER_API_KEY !== "true") return undefined;
  const raw = req.header("x-llm-api-key");
  return raw && raw.trim() ? raw.trim() : undefined;
}

function createRequestAbortSignal(
  res: Response,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  const onClose = () => {
    if (!res.writableFinished) {
      controller.abort();
    }
  };
  res.on("close", onClose);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      res.off("close", onClose);
    },
  };
}

app.get("/api/health", (_req: Request, res: Response) => {
  const cfg = resolveProviderConfig();
  const sandboxUrl = getConfiguredSandboxUrl();
  res.json({
    ok: true,
    provider: cfg.provider,
    primaryModel: cfg.primaryModel,
    sandboxMode: sandboxUrl ? "piston" : "quickjs-wasm",
  });
});

app.get("/api/capabilities", (_req: Request, res: Response) => {
  const cfg = resolveProviderConfig();
  const sandboxUrl = getConfiguredSandboxUrl();
  res.json({
    provider: cfg.provider,
    primaryModel: cfg.primaryModel,
    fallbackModel: cfg.fallbackModel,
    sandboxMode: sandboxUrl ? "piston" : "quickjs-wasm",
    supportedExecutionLanguages: sandboxUrl
      ? ["JavaScript", "Python"]
      : ["JavaScript"],
    authRequired: Boolean((process.env.API_ACCESS_TOKEN || "").trim()),
  });
});

app.post(
  "/api/clarify",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 45000);
    try {
      const body = (req.body ?? {}) as {
        problemStatement?: unknown;
        constraintsHint?: unknown;
      };
      const problemStatement =
        typeof body.problemStatement === "string" ? body.problemStatement.trim() : "";
      if (!problemStatement || problemStatement.length > 6000) {
        res.status(400).json({
          error: "Provide a problemStatement between 1 and 6,000 characters.",
        });
        return;
      }
      const constraintsHint =
        typeof body.constraintsHint === "string"
          ? body.constraintsHint.trim().slice(0, 1000)
          : "";

      const provider = createConfiguredProvider();
      const result = await runClarificationCheck(
        provider,
        { problemStatement, constraintsHint },
        signal,
        getOptionalOverrideKey(req)
      );
      res.json(result);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        if (!res.writableEnded) res.status(499).json({ error: "Clarification cancelled." });
        return;
      }
      const { status, message } = formatProviderError(err);
      res.status(status).json({ error: message });
    } finally {
      cleanup();
    }
  }
);

app.post(
  "/api/synthesize",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 155000);
    try {
      const parsed = SynthesisRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid synthesis request.",
        });
        return;
      }
      const provider = createConfiguredProvider();
      const result = await runSynthesisPipeline(provider, parsed.data, {
        signal,
        overrideApiKey: getOptionalOverrideKey(req),
      });
      res.json(result);
    } catch (err) {
      console.error("Synthesis error:", err);
      const { status, message } = formatProviderError(err);
      if (!res.writableEnded) {
        res.status(status).json({ error: message });
      }
    } finally {
      cleanup();
    }
  }
);

app.post(
  "/api/synthesize-stream",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const parsed = SynthesisRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid synthesis request.",
      });
      return;
    }

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    const { signal, cleanup } = createRequestAbortSignal(res, 155000);

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded && !signal.aborted) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const keepAliveTimer = setInterval(() => {
      if (!res.writableEnded && !signal.aborted) {
        res.write(": keepalive\n\n");
      }
    }, 2000);

    try {
      const provider = createConfiguredProvider();
      const result = await runSynthesisPipeline(provider, parsed.data, {
        onStage: (stage) => sendEvent("stage", { message: stage }),
        signal,
        overrideApiKey: getOptionalOverrideKey(req),
      });
      sendEvent("result", result);
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error("Stream synthesis error:", err);
        const { message } = formatProviderError(err);
        sendEvent("error", { error: message });
      }
    } finally {
      clearInterval(keepAliveTimer);
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    }
  }
);

app.post(
  "/api/run-tests",
  requireProtectedApiAccess,
  sandboxRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const parsed = RunTestsRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid test execution payload.",
        });
        return;
      }

      const verification = await runVerificationSuite({
        javascriptCode: parsed.data.javascriptCode,
        entryFunctionName: parsed.data.entryFunctionName,
        testCases: parsed.data.testCases,
        referenceJs: parsed.data.referenceJs,
        codeByLanguage: parsed.data.codeByLanguage,
      });

      res.json(verification);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Test execution failed.";
      res.status(500).json({ error: message });
    }
  }
);

app.post(
  "/api/repair",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 75000);
    try {
      const body = (req.body ?? {}) as {
        problemStatement?: string;
        entryFunctionName?: string;
        ilr?: unknown;
        javascriptCode?: string;
        pythonCode?: string;
        typescriptCode?: string;
        referenceJs?: string;
        failingResults?: unknown[];
        testCases?: unknown[];
      };

      if (
        typeof body.problemStatement !== "string" ||
        typeof body.javascriptCode !== "string" ||
        !Array.isArray(body.failingResults) ||
        !Array.isArray(body.testCases)
      ) {
        res.status(400).json({ error: "Missing required repair payload fields." });
        return;
      }

      const provider = createConfiguredProvider();
      const entryName =
        typeof body.entryFunctionName === "string" && body.entryFunctionName.trim()
          ? body.entryFunctionName.trim()
          : "solve";

      const repaired = await runInteractiveRepair(
        provider,
        {
          problemStatement: body.problemStatement,
          entryFunctionName: entryName,
          ilr: body.ilr,
          javascriptCode: body.javascriptCode,
          pythonCode: body.pythonCode,
          typescriptCode: body.typescriptCode,
          failingResults: body.failingResults as Parameters<
            typeof runInteractiveRepair
          >[1]["failingResults"],
          testCases: body.testCases as Parameters<
            typeof runInteractiveRepair
          >[1]["testCases"],
        },
        signal,
        getOptionalOverrideKey(req)
      );

      const verification = await runVerificationSuite({
        javascriptCode: repaired.javascript,
        entryFunctionName: entryName,
        testCases: body.testCases as Parameters<
          typeof runVerificationSuite
        >[0]["testCases"],
        referenceJs: body.referenceJs,
        codeByLanguage: {
          python: repaired.python ?? body.pythonCode,
          typescript: repaired.typescript ?? body.typescriptCode,
        },
      });

      res.json({
        javascript: repaired.javascript,
        python: repaired.python,
        typescript: repaired.typescript,
        repairNotes: repaired.repairNotes,
        ...verification,
      });
    } catch (err) {
      const { status, message } = formatProviderError(err);
      res.status(status).json({ error: message });
    } finally {
      cleanup();
    }
  }
);

app.post(
  "/api/benchmark-complexity",
  requireProtectedApiAccess,
  sandboxRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const parsed = BenchmarkRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid benchmark payload.",
        });
        return;
      }

      const points = await benchmarkJavaScriptComplexity(
        parsed.data.javascriptCode,
        parsed.data.entryFunctionName,
        parsed.data.sampleInputArgsJson
      );
      res.json({ points });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Complexity benchmark failed.";
      res.status(500).json({ error: message });
    }
  }
);

app.post(
  "/api/translate-language",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 45000);
    try {
      const body = (req.body ?? {}) as {
        targetLanguage?: unknown;
        title?: unknown;
        ilr?: unknown;
      };
      const targetLanguage =
        typeof body.targetLanguage === "string"
          ? body.targetLanguage.trim().slice(0, 40)
          : "";
      if (!targetLanguage || !body.ilr || typeof body.ilr !== "object") {
        res.status(400).json({ error: "targetLanguage and ilr are required." });
        return;
      }

      const provider = createConfiguredProvider();
      const sourceCode = await runTranslation(
        provider,
        {
          targetLanguage,
          title: typeof body.title === "string" ? body.title : "Algorithm",
          ilr: body.ilr,
        },
        signal,
        getOptionalOverrideKey(req)
      );

      res.json({
        language: targetLanguage,
        sourceCode,
      });
    } catch (err) {
      console.error("Translate error:", err);
      const { status, message } = formatProviderError(err);
      res.status(status).json({ error: message });
    } finally {
      cleanup();
    }
  }
);

app.post(
  "/api/decompile",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 155000);
    try {
      const parsed = DecompileRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid decompile payload.",
        });
        return;
      }
      const provider = createConfiguredProvider();
      const result = await runDecompilePipeline(provider, parsed.data, {
        signal,
        overrideApiKey: getOptionalOverrideKey(req),
      });
      res.json(result);
    } catch (err) {
      console.error("Decompile error:", err);
      const { status, message } = formatProviderError(err);
      res.status(status).json({ error: message });
    } finally {
      cleanup();
    }
  }
);

app.post(
  "/api/adversarial-tests",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 45000);
    try {
      const parsed = AdversarialTestRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error:
            parsed.error.issues[0]?.message || "Invalid adversarial test request.",
        });
        return;
      }
      const provider = createConfiguredProvider();
      const testCase = await runAdversarialTestGeneration(
        provider,
        parsed.data,
        signal,
        getOptionalOverrideKey(req)
      );
      res.json({ testCase });
    } catch (err) {
      const { status, message } = formatProviderError(err);
      res.status(status).json({ error: message });
    } finally {
      cleanup();
    }
  }
);

app.post(
  "/api/mutation-test",
  requireProtectedApiAccess,
  sandboxRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const parsed = MutationTestRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid mutation test payload.",
        });
        return;
      }
      const report = await runMutationTests(
        parsed.data.javascriptCode,
        parsed.data.entryFunctionName,
        parsed.data.testCases
      );
      res.json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Mutation testing failed.",
      });
    }
  }
);

app.post(
  "/api/verify-invariants",
  requireProtectedApiAccess,
  sandboxRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const parsed = InvariantVerifyRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error:
            parsed.error.issues[0]?.message || "Invalid invariant verification payload.",
        });
        return;
      }
      const outcomes = await executeInvariantChecks(
        parsed.data.javascriptCode,
        parsed.data.entryFunctionName,
        parsed.data.testCases,
        parsed.data.invariants
      );
      res.json({ outcomes });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Invariant verification failed.",
      });
    }
  }
);

app.post(
  "/api/scale-limit",
  requireProtectedApiAccess,
  sandboxRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const parsed = BenchmarkRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid scale limit payload.",
        });
        return;
      }
      const report = await findSafeScaleLimit(
        parsed.data.javascriptCode,
        parsed.data.entryFunctionName,
        parsed.data.sampleInputArgsJson
      );
      res.json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Scale limit probe failed.",
      });
    }
  }
);

app.post(
  "/api/trace",
  requireProtectedApiAccess,
  sandboxRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const parsed = TraceRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid trace payload.",
        });
        return;
      }
      const trace = await traceJavaScriptExecution(parsed.data);
      res.json({ trace });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Execution trace failed.",
      });
    }
  }
);

app.post(
  "/api/fuzz",
  requireProtectedApiAccess,
  sandboxRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const parsed = FuzzRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid differential fuzz payload.",
        });
        return;
      }
      const report = await fuzzAgainstOracle(parsed.data);
      res.json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Differential fuzzing failed.",
      });
    }
  }
);

app.post(
  "/api/arena-benchmark",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 60000);
    try {
      const parsed = ArenaBenchmarkRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid arena benchmark payload.",
        });
        return;
      }
      const provider = createConfiguredProvider();
      const entry = await runArenaAlternativeBenchmark(
        provider,
        parsed.data,
        signal,
        getOptionalOverrideKey(req)
      );
      res.json({ entry });
    } catch (err) {
      const { status, message } = formatProviderError(err);
      res.status(status).json({ error: message });
    } finally {
      cleanup();
    }
  }
);

app.post(
  "/api/check-scope",
  requireProtectedApiAccess,
  aiRateLimiter,
  async (req: Request, res: Response) => {
    const { signal, cleanup } = createRequestAbortSignal(res, 30000);
    try {
      const parsed = ScopeCheckRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid scope check payload.",
        });
        return;
      }
      const provider = createConfiguredProvider();
      const result = await runScopeCheck(
        provider,
        parsed.data,
        signal,
        getOptionalOverrideKey(req)
      );
      res.json(result);
    } catch (err) {
      const { status, message } = formatProviderError(err);
      res.status(status).json({ error: message });
    } finally {
      cleanup();
    }
  }
);

// Ensure unknown /api/* routes always return JSON rather than SPA HTML
app.all("/api/*", (_req: Request, res: Response) => {
  res.status(404).json({ error: "API endpoint not found." });
});

// Handle malformed JSON request bodies with clean JSON instead of Express HTML error pages
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (
    err &&
    typeof err === "object" &&
    "type" in err &&
    (err as { type?: string }).type === "entity.parse.failed"
  ) {
    res.status(400).json({ error: "Invalid JSON request body." });
    return;
  }
  next(err);
});

async function startServer() {
  logStartupConfiguration();

  let viteMiddleware: ((req: Request, res: Response, next: NextFunction) => void) | null = null;
  let viteReadyPromise: Promise<void> | null = null;

  if (process.env.NODE_ENV !== "production") {
    const viteReady = import("vite").then(async ({ createServer: createViteServer }) => {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });
      viteMiddleware = vite.middlewares;
    });
    viteReadyPromise = viteReady;

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!viteMiddleware && viteReadyPromise) {
          await viteReadyPromise;
        }
        if (viteMiddleware) {
          viteMiddleware(req, res, next);
          return;
        }
        next();
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (!fs.existsSync(distDir)) {
      console.warn(
        "Warning: dist directory not found. Run 'npm run build' before starting in production."
      );
    }
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`AlgoSynth Workbench server running on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
