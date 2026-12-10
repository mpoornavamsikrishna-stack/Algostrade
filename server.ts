import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import fs from "fs";
import path from "path";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: "1mb" }));

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please set it in the Settings > Secrets panel."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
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

  // Strip common ES module export prefixes if present so code evaluates cleanly in VM
  const cleanedCode = javascriptCode
    .replace(/^\s*export\s+default\s+/gm, "")
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, "");

  return testCases.map((tc) => {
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
        if (typeof ${safeName} !== "function") {
          throw new Error("Entry function '${safeName}' was not defined.");
        }
        __result = ${safeName}(...__args);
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
        timeComplexity: { type: Type.STRING },
        spaceComplexity: { type: Type.STRING },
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
  required: ["analysis", "logic", "algorithm", "ilr", "code", "validation"],
};

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.post("/api/synthesize", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      problemStatement?: string;
      constraintsHint?: string;
      optimizationGoal?: string;
    };

    const problemStatement = (body.problemStatement ?? "").trim();
    if (!problemStatement) {
      res.status(400).json({ error: "Please provide a problem statement." });
      return;
    }
    if (problemStatement.length > 6000) {
      res.status(400).json({
        error: "Problem statement must be 6,000 characters or fewer.",
      });
      return;
    }

    const constraintsHint = (body.constraintsHint ?? "").trim();
    const optimizationGoal = (body.optimizationGoal ?? "Balanced time and space").trim();

    const ai = getAiClient();

    const systemInstruction = `You are a deterministic algorithmic synthesis compiler implementing an eight-layer pipeline from natural-language problem statement to verified multi-language implementations.

Follow these strict engineering rules for every layer:
1. Problem Analysis Engine: Extract exact typed inputs, output specification, explicit constraints/assumptions, and edge cases (empty inputs, duplicates, negatives, zero, single-element, large scale).
2. Logic Identification Engine: Identify every control construct (sequence, condition, loop, recursion, state_transition, early_exit), explicit boolean branch conditions with true/false actions, and a formal termination guarantee.
3. Algorithm Selection Engine: Choose the optimal algorithm and concrete data structures, state exact Big-O time and space complexity, and list 2-3 alternative approaches with trade-offs.
4. Intermediate Logic Representation (ILR): Produce a strictly language-independent structured step trace (stepNumber starting at 1, indentLevel 0..4, op from INIT/ASSIGN/IF/ELSE_IF/ELSE/LOOP_FOR/LOOP_WHILE/CALL/RETURN) plus clean numbered pseudocode.
5. Code Generation Engine: Generate complete, idiomatic, bug-free implementations in Python, JavaScript, TypeScript, Java, C++, and C.
   - CRITICAL FOR JAVASCRIPT: The JavaScript code MUST define a top-level pure function with the exact camelCase name placed in validation.entryFunctionName and ilr.functionName (no 'export', no 'console.log' side effects, no external imports, standard ES2022 JS only) so it can be executed directly inside a sandboxed V8 VM against the test cases.
   - CRITICAL FOR OTHER LANGUAGES: Make every implementation complete, self-contained, and cleanly formatted (e.g. Solution class or standalone function with standard library imports/headers).
6. Testing and Validation Engine:
   - Produce 5 to 6 diverse test cases covering nominal, boundary, edge, and stress cases.
   - Every inputArgsJson MUST be a valid JSON array of positional arguments matching the JavaScript function signature (e.g., "[[2, 7, 11, 15], 9]" for two arguments).
   - Every expectedOutputJson MUST be valid JSON matching the exact return value of the JavaScript function (avoid Infinity/NaN in JSON; use null or -1 if unrepresentable).
   - Double-check your math by mentally tracing every test case through your JavaScript implementation so that every test passes accurately.`;

    const prompt = `Synthesize the full algorithmic pipeline for the following problem statement:

Problem Statement:
${problemStatement}

${constraintsHint ? `Additional Constraints / Context:\n${constraintsHint}\n` : ""}Optimization Target: ${optimizationGoal}`;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: synthesisSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    });

    const rawText = (response.text ?? "").trim();
    if (!rawText) {
      res.status(502).json({ error: "Engine returned an empty synthesis response." });
      return;
    }

    const parsed = JSON.parse(rawText);

    // Run Layer 7 real execution verification against generated JavaScript code
    const entryName =
      parsed.validation?.entryFunctionName ||
      parsed.ilr?.functionName ||
      "solve";
    const testCases: TestCaseInput[] = Array.isArray(parsed.validation?.testCases)
      ? parsed.validation.testCases
      : [];
    const jsCode: string = parsed.code?.javascript ?? "";

    const executionResults = executeJavaScriptTests(jsCode, entryName, testCases);

    res.json({
      id: `run_${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      problemStatement,
      ...parsed,
      validation: {
        ...parsed.validation,
        entryFunctionName: entryName,
        executionResults,
      },
    });
  } catch (err) {
    console.error("Synthesis error:", err);
    const message = err instanceof Error ? err.message : "Failed to synthesize problem.";
    const status = message.includes("GEMINI_API_KEY") ? 500 : 502;
    res.status(status).json({ error: message });
  }
});

app.post("/api/run-tests", (req: Request, res: Response) => {
  try {
    const body = req.body as {
      javascriptCode?: string;
      entryFunctionName?: string;
      testCases?: TestCaseInput[];
    };

    if (!body.javascriptCode || typeof body.javascriptCode !== "string") {
      res.status(400).json({ error: "Missing javascriptCode." });
      return;
    }
    if (!Array.isArray(body.testCases)) {
      res.status(400).json({ error: "Missing testCases array." });
      return;
    }

    const results = executeJavaScriptTests(
      body.javascriptCode,
      body.entryFunctionName || "solve",
      body.testCases
    );

    res.json({ executionResults: results });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Test execution failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/translate-language", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      targetLanguage?: string;
      title?: string;
      ilr?: unknown;
    };
    const targetLanguage = (body.targetLanguage ?? "").trim();
    if (!targetLanguage || !body.ilr) {
      res.status(400).json({ error: "targetLanguage and ilr are required." });
      return;
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Translate the following Intermediate Logic Representation (ILR) for "${body.title || "Algorithm"}" into idiomatic, complete, runnable ${targetLanguage} source code. Return JSON with a single field "sourceCode".

ILR Specification:
${JSON.stringify(body.ilr, null, 2)}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sourceCode: { type: Type.STRING },
          },
          required: ["sourceCode"],
        },
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim()) as {
      sourceCode?: string;
    };
    res.json({
      language: targetLanguage,
      sourceCode: parsed.sourceCode ?? "",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Language translation failed.";
    res.status(502).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`AlgoSynth Workbench server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
