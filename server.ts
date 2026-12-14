import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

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

app.disable("x-powered-by");
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
app.use(express.json({ limit: "1mb" }));

function getAiClient(timeoutMs = 45000) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please set it in the Settings > Secrets panel."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function isTransientOrUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes("503") ||
    lower.includes("504") ||
    lower.includes("500") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("deadline_exceeded") ||
    lower.includes("deadline expired") ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("aborted") ||
    lower.includes("econnreset")
  );
}

function formatGeminiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes("gemini_api_key")) {
    return { status: 500, message: raw };
  }
  if (lower.includes("403") || lower.includes("permission_denied") || lower.includes("api_key_invalid")) {
    return {
      status: 403,
      message: "API key authentication failed. Please verify your key in Settings > Secrets.",
    };
  }
  if (lower.includes("503") || lower.includes("unavailable") || lower.includes("high demand")) {
    return {
      status: 503,
      message: "The synthesis model is temporarily experiencing high demand. Please retry in a few seconds.",
    };
  }
  if (lower.includes("429") || lower.includes("resource_exhausted")) {
    return {
      status: 429,
      message: "Rate limit reached for the current API quota. Please wait briefly and try again.",
    };
  }
  if (
    lower.includes("504") ||
    lower.includes("deadline_exceeded") ||
    lower.includes("deadline expired") ||
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("aborted")
  ) {
    return {
      status: 504,
      message: "Synthesis timed out while waiting for the model. Please simplify or retry.",
    };
  }
  return {
    status: 502,
    message: "Synthesis could not be completed due to an upstream model error. Please retry.",
  };
}

function extractCleanJson(rawText: string): string {
  let trimmed = rawText.trim();
  if (trimmed.startsWith("```")) {
    trimmed = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return trimmed;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateStructuredWithFallback(params: {
  prompt: string;
  systemInstruction?: string;
  schema: Record<string, unknown>;
  preferredFlashThinking?: ThinkingLevel;
}) {
  const ai = getAiClient(60000);
  const flashThinking = params.preferredFlashThinking ?? ThinkingLevel.MINIMAL;
  const attempts: {
    model: string;
    thinkingLevel: ThinkingLevel;
    timeoutMs: number;
    delayBeforeMs: number;
  }[] = [
    { model: "gemini-3.5-flash-lite", thinkingLevel: flashThinking, timeoutMs: 55000, delayBeforeMs: 0 },
    { model: "gemini-3.5-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 55000, delayBeforeMs: 700 },
    { model: "gemini-3.5-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 55000, delayBeforeMs: 1600 },
    { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 35000, delayBeforeMs: 400 },
  ];

  let lastError: unknown;

  for (const attempt of attempts) {
    try {
      if (attempt.delayBeforeMs > 0) {
        await sleep(attempt.delayBeforeMs);
      }
      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: params.prompt,
          config: {
            ...(params.systemInstruction
              ? { systemInstruction: params.systemInstruction }
              : {}),
            responseMimeType: "application/json",
            responseSchema: params.schema,
            thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
          },
        }),
        attempt.timeoutMs,
        attempt.model
      );
      const text = extractCleanJson(response.text ?? "");
      if (!text) {
        throw new Error(`Model ${attempt.model} returned an empty response.`);
      }
      return JSON.parse(text);
    } catch (err) {
      lastError = err;
      const isJsonSyntaxErr = err instanceof SyntaxError;
      if (!isJsonSyntaxErr && !isTransientOrUnavailableError(err)) {
        throw err;
      }
      console.warn(
        `Attempt with ${attempt.model} failed (${err instanceof Error ? err.message : err}), retrying...`
      );
    }
  }

  throw lastError;
}

interface TestCaseInput {
  id: string;
  name: string;
  category: string;
  inputArgsJson: string;
  expectedOutputJson: string;
  explanation?: string;
}

interface TestRunOutput {
  id: string;
  name: string;
  category: string;
  passed: boolean;
  actualOutputJson: string;
  expectedOutputJson: string;
  durationMs: number;
  error?: string;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "number" && typeof b === "number") {
    if (Math.abs(a - b) < 1e-6) return true;
    return false;
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (
      !deepEqual(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key]
      )
    ) {
      return false;
    }
  }
  return true;
}

function executeJavaScriptTests(
  javascriptCode: string,
  entryFunctionName: string,
  testCases: TestCaseInput[]
): TestRunOutput[] {
  const safeName = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(entryFunctionName)
    ? entryFunctionName
    : "solve";

  const cleanedCode = javascriptCode
    .replace(/^\s*export\s+default\s+/gm, "")
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, "");

  // Fallback detection in case the generated JS function name differed slightly from entryFunctionName
  const detectedFnMatch =
    cleanedCode.match(/(?:^|\n)\s*function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/) ??
    cleanedCode.match(/(?:^|\n)\s*(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:\(|[A-Za-z_$])/);
  const fallbackName = detectedFnMatch?.[1] ?? safeName;

  return testCases.slice(0, 25).map((tc) => {
    const start = performance.now();
    try {
      let parsedArgs: unknown;
      try {
        parsedArgs = JSON.parse(tc.inputArgsJson);
      } catch {
        throw new Error(`Invalid inputArgsJson: ${tc.inputArgsJson}`);
      }
      if (!Array.isArray(parsedArgs)) {
        parsedArgs = [parsedArgs];
      }

      let expectedVal: unknown;
      try {
        expectedVal = JSON.parse(tc.expectedOutputJson);
      } catch {
        expectedVal = tc.expectedOutputJson;
      }

      const sandbox = Object.create(null) as Record<string, unknown>;
      sandbox.__args = parsedArgs;
      sandbox.__result = undefined;
      sandbox.Math = Math;
      sandbox.Number = Number;
      sandbox.String = String;
      sandbox.Boolean = Boolean;
      sandbox.Array = Array;
      sandbox.Object = Object;
      sandbox.Map = Map;
      sandbox.Set = Set;
      sandbox.JSON = JSON;
      sandbox.Infinity = Infinity;
      sandbox.NaN = NaN;
      sandbox.parseInt = parseInt;
      sandbox.parseFloat = parseFloat;
      sandbox.isNaN = isNaN;
      sandbox.isFinite = isFinite;

      const context = vm.createContext(sandbox);
      const harness = `
        "use strict";
        ${cleanedCode}
        const __targetFn = typeof ${safeName} === "function"
          ? ${safeName}
          : (typeof ${fallbackName} === "function" ? ${fallbackName} : null);
        if (!__targetFn) {
          throw new Error("Entry function '${safeName}' was not defined.");
        }
        __result = __targetFn(...__args);
      `;

      vm.runInContext(harness, context, { timeout: 500 });
      const durationMs = Number((performance.now() - start).toFixed(3));
      const actualVal = sandbox.__result;
      const actualOutputJson =
        actualVal === undefined ? "undefined" : JSON.stringify(actualVal);
      const passed = deepEqual(actualVal, expectedVal);

      return {
        id: tc.id,
        name: tc.name,
        category: tc.category,
        passed,
        actualOutputJson,
        expectedOutputJson: tc.expectedOutputJson,
        durationMs,
      };
    } catch (err) {
      const durationMs = Number((performance.now() - start).toFixed(3));
      const message = err instanceof Error ? err.message : String(err);
      return {
        id: tc.id,
        name: tc.name,
        category: tc.category,
        passed: false,
        actualOutputJson: "Error",
        expectedOutputJson: tc.expectedOutputJson,
        durationMs,
        error: message,
      };
    }
  });
}

const synthesisSchema = {
  type: Type.OBJECT,
  properties: {
    analysis: {
      type: Type.OBJECT,
      description: "Layer 2: Problem Analysis Engine output",
      properties: {
        title: { type: Type.STRING },
        problemDomain: { type: Type.STRING },
        summary: { type: Type.STRING },
        inputs: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              type: { type: Type.STRING },
              description: { type: Type.STRING },
              constraints: { type: Type.STRING },
            },
            required: ["name", "type", "description", "constraints"],
          },
        },
        output: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING },
            description: { type: Type.STRING },
          },
          required: ["type", "description"],
        },
        assumptionsAndConstraints: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        edgeCasesIdentified: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        "title",
        "problemDomain",
        "summary",
        "inputs",
        "output",
        "assumptionsAndConstraints",
        "edgeCasesIdentified",
      ],
    },
    logic: {
      type: Type.OBJECT,
      description: "Layer 3: Logic Identification Engine output",
      properties: {
        primaryParadigm: { type: Type.STRING },
        controlFlowSummary: { type: Type.STRING },
        constructs: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              kind: {
                type: Type.STRING,
                description:
                  "One of: sequence, condition, loop, recursion, state_transition, early_exit",
              },
              label: { type: Type.STRING },
              rule: { type: Type.STRING },
              rationale: { type: Type.STRING },
            },
            required: ["kind", "label", "rule", "rationale"],
          },
        },
        conditions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              condition: { type: Type.STRING },
              trueAction: { type: Type.STRING },
              falseAction: { type: Type.STRING },
              purpose: { type: Type.STRING },
            },
            required: ["condition", "trueAction", "falseAction", "purpose"],
          },
        },
        terminationGuarantee: { type: Type.STRING },
      },
      required: [
        "primaryParadigm",
        "controlFlowSummary",
        "constructs",
        "conditions",
        "terminationGuarantee",
      ],
    },
    algorithm: {
      type: Type.OBJECT,
      description: "Layer 4: Algorithm Selection Engine output",
      properties: {
        selectedAlgorithm: { type: Type.STRING },
        selectionRationale: { type: Type.STRING },
        dataStructures: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              role: { type: Type.STRING },
              operationsUsed: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ["name", "role", "operationsUsed"],
          },
        },
        timeComplexity: {
          type: Type.STRING,
          description: "Standard Big-O notation such as O(n), O(n log n), O(n^2), O(1), O(log n)",
        },
        spaceComplexity: {
          type: Type.STRING,
          description: "Standard Big-O notation such as O(1), O(n), O(n^2), O(log n)",
        },
        alternativesConsidered: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              timeComplexity: { type: Type.STRING },
              spaceComplexity: { type: Type.STRING },
              tradeOff: { type: Type.STRING },
            },
            required: ["name", "timeComplexity", "spaceComplexity", "tradeOff"],
          },
        },
      },
      required: [
        "selectedAlgorithm",
        "selectionRationale",
        "dataStructures",
        "timeComplexity",
        "spaceComplexity",
        "alternativesConsidered",
      ],
    },
    ilr: {
      type: Type.OBJECT,
      description: "Layer 5: Intermediate Logic Representation output",
      properties: {
        functionName: { type: Type.STRING },
        parameters: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              abstractType: { type: Type.STRING },
            },
            required: ["name", "abstractType"],
          },
        },
        returnType: { type: Type.STRING },
        variables: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              abstractType: { type: Type.STRING },
              initialValue: { type: Type.STRING },
              role: { type: Type.STRING },
            },
            required: ["name", "abstractType", "initialValue", "role"],
          },
        },
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              stepNumber: { type: Type.INTEGER },
              indentLevel: { type: Type.INTEGER },
              op: {
                type: Type.STRING,
                description:
                  "One of: INIT, ASSIGN, IF, ELSE_IF, ELSE, LOOP_FOR, LOOP_WHILE, CALL, RETURN",
              },
              statement: { type: Type.STRING },
              annotation: { type: Type.STRING },
            },
            required: ["stepNumber", "indentLevel", "op", "statement", "annotation"],
          },
        },
        pseudocode: { type: Type.STRING },
      },
      required: [
        "functionName",
        "parameters",
        "returnType",
        "variables",
        "steps",
        "pseudocode",
      ],
    },
    code: {
      type: Type.OBJECT,
      description: "Layer 6: Multi-language Code Generation Engine output",
      properties: {
        python: { type: Type.STRING },
        javascript: { type: Type.STRING },
        typescript: { type: Type.STRING },
        java: { type: Type.STRING },
        cpp: { type: Type.STRING },
        c: { type: Type.STRING },
      },
      required: ["python", "javascript", "typescript", "java", "cpp", "c"],
    },
    validation: {
      type: Type.OBJECT,
      description: "Layer 7: Testing and Validation Engine specification",
      properties: {
        entryFunctionName: { type: Type.STRING },
        testCases: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              name: { type: Type.STRING },
              category: {
                type: Type.STRING,
                description: "One of: nominal, boundary, edge, stress",
              },
              inputArgsJson: {
                type: Type.STRING,
                description:
                  "Valid JSON array string representing positional arguments to entryFunctionName, e.g. '[[2,7,11,15],9]'",
              },
              expectedOutputJson: {
                type: Type.STRING,
                description:
                  "Valid JSON string representing the exact expected return value, e.g. '[0,1]'",
              },
              explanation: { type: Type.STRING },
            },
            required: [
              "id",
              "name",
              "category",
              "inputArgsJson",
              "expectedOutputJson",
              "explanation",
            ],
          },
        },
        performanceNotes: { type: Type.STRING },
        invariantChecks: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
          required: [
            "entryFunctionName",
            "testCases",
            "performanceNotes",
            "invariantChecks",
          ],
        },
      },
      required: ["code", "validation"],
    };

const corePipelineSchema = {
  type: Type.OBJECT,
  properties: {
    analysis: synthesisSchema.properties.analysis,
    logic: synthesisSchema.properties.logic,
    algorithm: synthesisSchema.properties.algorithm,
    ilr: synthesisSchema.properties.ilr,
  },
  required: ["analysis", "logic", "algorithm", "ilr"],
};

const scriptAndValidationSchema = {
  type: Type.OBJECT,
  properties: {
    code: {
      type: Type.OBJECT,
      properties: {
        python: { type: Type.STRING },
        javascript: { type: Type.STRING },
        typescript: { type: Type.STRING },
      },
      required: ["python", "javascript", "typescript"],
    },
    validation: synthesisSchema.properties.validation,
  },
  required: ["code", "validation"],
};

const systemsCodeSchema = {
  type: Type.OBJECT,
  properties: {
    java: { type: Type.STRING },
    cpp: { type: Type.STRING },
    c: { type: Type.STRING },
  },
  required: ["java", "cpp", "c"],
};

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

async function runSynthesisPipeline(
  input: {
    problemStatement: string;
    constraintsHint: string;
    optimizationGoal: string;
  },
  onStage?: (stage: string) => void
) {
  const { problemStatement, constraintsHint, optimizationGoal } = input;

  onStage?.("Analyzing requirements, logic constructs, and algorithm selection...");

  const coreSystemInstruction = `You are a deterministic algorithmic synthesis compiler implementing Layers 2 to 5 of an eight-layer pipeline. Keep every description concise (1-2 sentences max) and technically precise.
1. Problem Analysis Engine: Extract typed inputs, output specification, assumptions/constraints, and key edge cases. For broad domain prompts, formalize a compact deterministic algorithmic core with primitive/array/object inputs and outputs.
2. Logic Identification Engine: Identify 3-5 control constructs (sequence, condition, loop, recursion, state_transition, early_exit), explicit boolean branch conditions, and a termination guarantee.
3. Algorithm Selection Engine: Choose the optimal algorithm and data structures, state standard Big-O time and space complexity (e.g. O(n), O(n log n), O(n^2), O(1)), and list 2 alternative approaches.
4. Intermediate Logic Representation (ILR): Produce a camelCase functionName, parameters, returnType, variables, 5-10 ordered ILR steps (stepNumber from 1, indentLevel 0..3, op from INIT/ASSIGN/IF/ELSE_IF/ELSE/LOOP_FOR/LOOP_WHILE/CALL/RETURN), and concise numbered pseudocode.`;

  const corePrompt = `Analyze and build Layers 2-5 (Analysis, Logic, Algorithm, ILR) for:
Problem: ${problemStatement}
${constraintsHint ? `Constraints: ${constraintsHint}\n` : ""}Optimization Target: ${optimizationGoal}`;

  const coreResult = (await generateStructuredWithFallback({
    prompt: corePrompt,
    systemInstruction: coreSystemInstruction,
    schema: corePipelineSchema,
    preferredFlashThinking: ThinkingLevel.LOW,
  })) as {
    analysis: Record<string, unknown>;
    logic: Record<string, unknown>;
    algorithm: Record<string, unknown>;
    ilr: {
      functionName?: string;
      parameters?: unknown;
      returnType?: string;
      pseudocode?: string;
    };
  };

  onStage?.("Generating multi-language syntax and validation test cases...");

  const fnName = coreResult.ilr?.functionName || "solve";
  const ilrJson = JSON.stringify(coreResult.ilr);

  const scriptSystemInstruction = `You are a deterministic code generation and test validation compiler.
1. Generate clean, concise implementations (under 35 lines each) in Python, JavaScript, and TypeScript matching the provided ILR specification.
2. CRITICAL FOR JAVASCRIPT: Define a top-level pure function named "${fnName}" (no 'export', no 'console.log', standard ES2022 JS only) so it executes directly inside a sandboxed V8 VM.
3. Generate 4 diverse test cases (nominal, boundary, edge, stress). Every inputArgsJson must be a valid JSON array of positional arguments matching the JS function signature, and every expectedOutputJson must be valid JSON matching the exact deterministic JS return value (avoid Infinity/NaN).`;

  const systemsSystemInstruction = `You are a deterministic systems-language code compiler.
Generate clean, concise implementations (under 40 lines each, no main() boilerplate) in Java, C++, and C matching the provided ILR specification and function name "${fnName}".`;

  const sharedCodePrompt = `Problem: ${problemStatement}
Function Name: ${fnName}
ILR Specification:
${ilrJson}`;

  const [scriptResult, systemsResult] = await Promise.all([
    generateStructuredWithFallback({
      prompt: `Generate Python, JavaScript, TypeScript code and 4 verified test cases.\n\n${sharedCodePrompt}`,
      systemInstruction: scriptSystemInstruction,
      schema: scriptAndValidationSchema,
    }) as Promise<{
      code: { python: string; javascript: string; typescript: string };
      validation: {
        entryFunctionName?: string;
        testCases?: TestCaseInput[];
        performanceNotes?: string;
        invariantChecks?: string[];
      };
    }>,
    generateStructuredWithFallback({
      prompt: `Generate Java, C++, and C code.\n\n${sharedCodePrompt}`,
      systemInstruction: systemsSystemInstruction,
      schema: systemsCodeSchema,
    }) as Promise<{ java: string; cpp: string; c: string }>,
  ]);

  onStage?.("Executing sandboxed verification suite...");

  const entryName =
    scriptResult.validation?.entryFunctionName ||
    coreResult.ilr?.functionName ||
    "solve";
  const testCases: TestCaseInput[] = Array.isArray(scriptResult.validation?.testCases)
    ? scriptResult.validation.testCases
    : [];
  const jsCode: string = scriptResult.code?.javascript ?? "";

  const executionResults = executeJavaScriptTests(jsCode, entryName, testCases);

  return {
    id: `run_${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    problemStatement,
    analysis: coreResult.analysis,
    logic: coreResult.logic,
    algorithm: coreResult.algorithm,
    ilr: coreResult.ilr,
    code: {
      python: scriptResult.code.python,
      javascript: scriptResult.code.javascript,
      typescript: scriptResult.code.typescript,
      java: systemsResult.java,
      cpp: systemsResult.cpp,
      c: systemsResult.c,
    },
    validation: {
      ...scriptResult.validation,
      entryFunctionName: entryName,
      executionResults,
    },
  };
}

function validateSynthesisBody(body: unknown): {
  error?: string;
  problemStatement: string;
  constraintsHint: string;
  optimizationGoal: string;
} {
  const b = (body ?? {}) as {
    problemStatement?: unknown;
    constraintsHint?: unknown;
    optimizationGoal?: unknown;
  };
  const problemStatement =
    typeof b.problemStatement === "string" ? b.problemStatement.trim() : "";
  if (!problemStatement) {
    return {
      error: "Please provide a problem statement.",
      problemStatement: "",
      constraintsHint: "",
      optimizationGoal: "",
    };
  }
  if (problemStatement.length > 6000) {
    return {
      error: "Problem statement must be 6,000 characters or fewer.",
      problemStatement: "",
      constraintsHint: "",
      optimizationGoal: "",
    };
  }
  const constraintsHint =
    typeof b.constraintsHint === "string" ? b.constraintsHint.trim().slice(0, 1000) : "";
  const optimizationGoal =
    typeof b.optimizationGoal === "string" && b.optimizationGoal.trim()
      ? b.optimizationGoal.trim().slice(0, 120)
      : "Balanced time and space";
  return { problemStatement, constraintsHint, optimizationGoal };
}

app.post("/api/synthesize", async (req: Request, res: Response) => {
  try {
    const validated = validateSynthesisBody(req.body);
    if (validated.error) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const result = await runSynthesisPipeline(validated);
    res.json(result);
  } catch (err) {
    console.error("Synthesis error:", err);
    const { status, message } = formatGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post("/api/synthesize-stream", async (req: Request, res: Response) => {
  const validated = validateSynthesisBody(req.body);
  if (validated.error) {
    res.status(400).json({ error: validated.error });
    return;
  }

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  const keepAliveTimer = setInterval(() => {
    if (!res.writableEnded) {
      res.write(": keepalive\n\n");
    }
  }, 2000);

  try {
    const result = await runSynthesisPipeline(validated, (stage) => {
      sendEvent("stage", { message: stage });
    });
    sendEvent("result", result);
  } catch (err) {
    console.error("Stream synthesis error:", err);
    const { message } = formatGeminiErrorMessage(err);
    sendEvent("error", { error: message });
  } finally {
    clearInterval(keepAliveTimer);
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post("/api/run-tests", (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      javascriptCode?: unknown;
      entryFunctionName?: unknown;
      testCases?: unknown;
    };

    if (typeof body.javascriptCode !== "string" || !body.javascriptCode.trim()) {
      res.status(400).json({ error: "Missing javascriptCode." });
      return;
    }
    if (body.javascriptCode.length > 50000) {
      res.status(400).json({ error: "Sandbox code exceeds maximum 50KB size limit." });
      return;
    }
    if (!Array.isArray(body.testCases)) {
      res.status(400).json({ error: "Missing testCases array." });
      return;
    }

    const entryName =
      typeof body.entryFunctionName === "string" && body.entryFunctionName.trim()
        ? body.entryFunctionName.trim()
        : "solve";

    const results = executeJavaScriptTests(
      body.javascriptCode,
      entryName,
      body.testCases as TestCaseInput[]
    );

    res.json({ executionResults: results });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Test execution failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/translate-language", async (req: Request, res: Response) => {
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

    const parsed = (await generateStructuredWithFallback({
      prompt: `Translate the following Intermediate Logic Representation (ILR) for "${typeof body.title === "string" ? body.title : "Algorithm"}" into idiomatic, complete, runnable ${targetLanguage} source code. Return JSON with a single field "sourceCode".

ILR Specification:
${JSON.stringify(body.ilr, null, 2)}`,
      schema: {
        type: Type.OBJECT,
        properties: {
          sourceCode: { type: Type.STRING },
        },
        required: ["sourceCode"],
      },
    })) as { sourceCode?: string };

    res.json({
      language: targetLanguage,
      sourceCode: parsed.sourceCode ?? "",
    });
  } catch (err) {
    console.error("Translate error:", err);
    const { status, message } = formatGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// Ensure unknown /api/* routes always return JSON rather than SPA HTML
app.all("/api/*", (_req: Request, res: Response) => {
  res.status(404).json({ error: "API endpoint not found." });
});

// Handle malformed JSON request bodies with clean JSON instead of Express HTML error pages
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ error: "Invalid JSON request body." });
    return;
  }
  next(err);
});

async function startServer() {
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
      console.warn("Warning: dist directory not found. Run 'npm run build' before starting in production.");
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
