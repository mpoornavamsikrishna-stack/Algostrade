import { Type, ThinkingLevel } from "@google/genai";
import {
  AdversarialTestOutputSchema,
  ArenaCodeOutputSchema,
  ClarificationSchema,
  CorePipelineSchema,
  DecompileCoreSchema,
  FullCodeBundleSchema,
  OracleValidationSchema,
  RepairBundleSchema,
  ScopeCheckOutputSchema,
  TranslateSchema,
} from "../src/schemas/synthesis.ts";
import type {
  ArenaBenchmarkEntry,
  ClarificationResult,
  ScopeCheckResult,
  SynthesisResult,
  TestCaseSpec,
  TestExecutionResult,
} from "../src/types/engine.ts";
import type { LLMProvider } from "./providers.ts";
import { resolveProviderConfig } from "./providers.ts";
import {
  benchmarkJavaScriptComplexity,
  executeJavaScriptTests,
  runVerificationSuite,
} from "./sandbox.ts";

export const coreGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    analysis: {
      type: Type.OBJECT,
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
        assumptionsAndConstraints: { type: Type.ARRAY, items: { type: Type.STRING } },
        edgeCasesIdentified: { type: Type.ARRAY, items: { type: Type.STRING } },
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
      properties: {
        primaryParadigm: { type: Type.STRING },
        controlFlowSummary: { type: Type.STRING },
        constructs: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              kind: { type: Type.STRING },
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
              operationsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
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
              op: { type: Type.STRING },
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
  },
  required: ["analysis", "logic", "algorithm", "ilr"],
};

const fullCodeGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    python: { type: Type.STRING },
    javascript: { type: Type.STRING },
    typescript: { type: Type.STRING },
    java: { type: Type.STRING },
    cpp: { type: Type.STRING },
    c: { type: Type.STRING },
  },
  required: ["python", "javascript", "typescript", "java", "cpp", "c"],
};

const oracleValidationGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    entryFunctionName: { type: Type.STRING },
    referenceJs: {
      type: Type.STRING,
      description:
        "Independent brute-force or specification-first pure ES2022 JS function named entryFunctionName used as an independent oracle.",
    },
    testCases: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          name: { type: Type.STRING },
          category: { type: Type.STRING },
          inputArgsJson: { type: Type.STRING },
          expectedOutputJson: { type: Type.STRING },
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
    invariantChecks: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    "entryFunctionName",
    "referenceJs",
    "testCases",
    "performanceNotes",
    "invariantChecks",
  ],
};

const repairGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    javascript: { type: Type.STRING },
    python: { type: Type.STRING },
    typescript: { type: Type.STRING },
    repairNotes: { type: Type.STRING },
  },
  required: ["javascript", "repairNotes"],
};

const clarificationGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    isClear: { type: Type.BOOLEAN },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          question: { type: Type.STRING },
          suggestedDefault: { type: Type.STRING },
        },
        required: ["id", "question", "suggestedDefault"],
      },
    },
    inferredAssumptions: { type: Type.ARRAY, items: { type: Type.STRING } },
    scopeWarning: { type: Type.STRING },
  },
  required: ["isClear", "questions", "inferredAssumptions"],
};

const translateGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    sourceCode: { type: Type.STRING },
  },
  required: ["sourceCode"],
};

export async function runClarificationCheck(
  provider: LLMProvider,
  input: { problemStatement: string; constraintsHint?: string },
  signal?: AbortSignal,
  overrideApiKey?: string
): Promise<ClarificationResult> {
  const systemInstruction = `You inspect a user's algorithmic problem statement before synthesis.
AlgoSynth Workbench only executes pure, deterministic functions with JSON-serializable inputs and outputs (no filesystem I/O, network calls, UI, or multi-service stateful apps).
1. If the request asks for a non-algorithmic system (e.g., full web app, database service, hardware driver, video model), populate "scopeWarning" explaining that only a deterministic pure-function core can be synthesized and tested.
2. Identify 2-4 concise clarifying questions about ambiguous input types, edge cases, return shape, or tie-breaking rules, each with a sensible "suggestedDefault".
3. List 2-4 explicit "inferredAssumptions" that will be used if the user proceeds as-is.
4. Set "isClear" to true if the problem is already unambiguous.`;

  const prompt = `Problem: ${input.problemStatement}
${input.constraintsHint ? `Constraints: ${input.constraintsHint}` : ""}`;

  return provider.generateStructured({
    prompt,
    systemInstruction,
    geminiSchema: clarificationGeminiSchema,
    zodSchema: ClarificationSchema,
    preferredFlashThinking: ThinkingLevel.MINIMAL,
    signal,
    overrideApiKey,
  });
}

export async function runTranslation(
  provider: LLMProvider,
  input: { targetLanguage: string; title: string; ilr: unknown },
  signal?: AbortSignal,
  overrideApiKey?: string
): Promise<string> {
  const res = await provider.generateStructured({
    prompt: `Translate the following Intermediate Logic Representation (ILR) for "${input.title}" into idiomatic, complete, runnable ${input.targetLanguage} source code matching the function signature. Return JSON with a single field "sourceCode".

ILR Specification:
${JSON.stringify(input.ilr, null, 2)}`,
    geminiSchema: translateGeminiSchema,
    zodSchema: TranslateSchema,
    preferredFlashThinking: ThinkingLevel.MINIMAL,
    signal,
    overrideApiKey,
  });
  return res.sourceCode;
}

export async function runInteractiveRepair(
  provider: LLMProvider,
  input: {
    problemStatement: string;
    entryFunctionName: string;
    ilr: unknown;
    javascriptCode: string;
    pythonCode?: string;
    typescriptCode?: string;
    failingResults: TestExecutionResult[];
    testCases: TestCaseSpec[];
  },
  signal?: AbortSignal,
  overrideApiKey?: string
) {
  const failureContext = input.failingResults.map((r) => {
    const spec = input.testCases.find((t) => t.id === r.id);
    return {
      testName: r.name,
      category: r.category,
      inputArgsJson: spec?.inputArgsJson ?? "",
      expectedOutputJson: r.expectedOutputJson,
      oracleOutputJson: r.oracleOutputJson ?? null,
      actualOutputJson: r.actualOutputJson,
      error: r.error ?? null,
    };
  });

  const prompt = `Fix the JavaScript implementation (and keep Python/TypeScript aligned if provided) so all failing test cases pass deterministically.
Problem: ${input.problemStatement}
Entry Function Name: ${input.entryFunctionName}
ILR: ${JSON.stringify(input.ilr)}

Current JavaScript:
${input.javascriptCode}

Failing Test Cases:
${JSON.stringify(failureContext, null, 2)}

Return JSON with corrected "javascript" (pure ES2022 top-level function named "${input.entryFunctionName}", no export/console.log), optional updated "python" and "typescript", and concise "repairNotes".`;

  return provider.generateStructured({
    prompt,
    systemInstruction:
      "You are a deterministic bug-repair compiler. Fix algorithmic logic, edge-case handling, and signature mismatches based strictly on failing test evidence.",
    geminiSchema: repairGeminiSchema,
    zodSchema: RepairBundleSchema,
    preferredFlashThinking: ThinkingLevel.LOW,
    signal,
    overrideApiKey,
  });
}

export async function runSynthesisPipeline(
  provider: LLMProvider,
  input: {
    problemStatement: string;
    constraintsHint: string;
    optimizationGoal: string;
    clarifications?: { question: string; answer: string }[];
  },
  options?: {
    onStage?: (stage: string) => void;
    signal?: AbortSignal;
    overrideApiKey?: string;
    skipBenchmark?: boolean;
  }
): Promise<SynthesisResult> {
  const { problemStatement, constraintsHint, optimizationGoal, clarifications = [] } =
    input;
  const onStage = options?.onStage;
  const signal = options?.signal;
  const overrideApiKey = options?.overrideApiKey;

  const clarificationBlock =
    clarifications.length > 0
      ? `\nConfirmed Clarifications:\n${clarifications
          .map((c) => `- ${c.question} -> ${c.answer}`)
          .join("\n")}`
      : "";

  onStage?.("Analyzing requirements, logic constructs, and algorithm selection...");

  const coreSystemInstruction = `You are a deterministic algorithmic synthesis compiler implementing Layers 2 to 5 of an eight-layer pipeline. Keep every description concise (1-2 sentences max) and technically precise.
Scope note: Formalize a pure, deterministic algorithmic function with JSON-serializable inputs and outputs.
1. Problem Analysis Engine: Extract typed inputs, output specification, assumptions/constraints, and key edge cases.
2. Logic Identification Engine: Identify 3-5 control constructs (sequence, condition, loop, recursion, state_transition, early_exit), explicit boolean branch conditions, and a termination guarantee.
3. Algorithm Selection Engine: Choose the optimal algorithm and data structures, state standard Big-O time and space complexity (e.g. O(n), O(n log n), O(n^2), O(1)), and list 2 alternative approaches.
4. Intermediate Logic Representation (ILR): Produce a camelCase functionName, parameters, returnType, variables, 5-10 ordered ILR steps (stepNumber from 1, indentLevel 0..3, op from INIT/ASSIGN/IF/ELSE_IF/ELSE/LOOP_FOR/LOOP_WHILE/CALL/RETURN), and concise numbered pseudocode.`;

  const corePrompt = `Analyze and build Layers 2-5 (Analysis, Logic, Algorithm, ILR) for:
Problem: ${problemStatement}
${constraintsHint ? `Constraints: ${constraintsHint}\n` : ""}${clarificationBlock}
Optimization Target: ${optimizationGoal}`;

  const coreResult = await provider.generateStructured({
    prompt: corePrompt,
    systemInstruction: coreSystemInstruction,
    geminiSchema: coreGeminiSchema,
    zodSchema: CorePipelineSchema,
    preferredFlashThinking: ThinkingLevel.LOW,
    signal,
    overrideApiKey,
  });

  onStage?.("Generating multi-language code & independent verification oracle...");

  const fnName = coreResult.ilr.functionName || "solve";
  const ilrJson = JSON.stringify(coreResult.ilr);
  const signatureSummary = `${fnName}(${coreResult.ilr.parameters
    .map((p) => `${p.name}: ${p.abstractType}`)
    .join(", ")}) -> ${coreResult.ilr.returnType}`;

  const codeSystemInstruction = `You are a deterministic multi-language code generation compiler.
1. Generate clean, concise implementations (under 35 lines each, no main() boilerplate) in Python, JavaScript, TypeScript, Java, C++, and C matching the provided ILR specification.
2. CRITICAL FOR JAVASCRIPT: Define a top-level pure function named "${fnName}" (no 'export', no 'console.log', standard ES2022 JS only) so it runs in an isolated QuickJS WASM sandbox.`;

  // Independent Oracle prompt intentionally receives ONLY problem spec + signature, NOT optimized code!
  const oracleSystemInstruction = `You are an independent verification oracle and test author. You do NOT see the optimized implementation.
1. Write "referenceJs": a simple, concise brute-force or specification-direct pure ES2022 JavaScript function named "${fnName}" (no export, no console.log). Prioritize correctness and simplicity over speed.
2. Generate 6 diverse test cases covering: 2 nominal, 2 boundary, 1 edge (empty/single/zero/negative as applicable), and 1 compact stress input (e.g., 60-120 elements for collections).
3. Every "inputArgsJson" must be a valid JSON array matching positional arguments for ${signatureSummary}, and "expectedOutputJson" must be valid JSON matching the exact return value (avoid Infinity/NaN). Keep explanations to 1 short sentence.`;

  const sharedCodePrompt = `Problem: ${problemStatement}
Function Signature: ${signatureSummary}
ILR Specification:
${ilrJson}`;

  const staggerWait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        const err = new Error("Request aborted");
        err.name = "AbortError";
        reject(err);
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        const err = new Error("Request aborted");
        err.name = "AbortError";
        reject(err);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  const [codeBundle, oracleResult] = await Promise.all([
    provider.generateStructured({
      prompt: `Generate Python, JavaScript, TypeScript, Java, C++, and C implementations.\n\n${sharedCodePrompt}`,
      systemInstruction: codeSystemInstruction,
      geminiSchema: fullCodeGeminiSchema,
      zodSchema: FullCodeBundleSchema,
      preferredFlashThinking: ThinkingLevel.MINIMAL,
      signal,
      overrideApiKey,
    }),
    staggerWait(350).then(() =>
      provider.generateStructured({
        prompt: `Write an independent brute-force reference JS oracle and 6 test cases for:\nProblem: ${problemStatement}\n${
          constraintsHint ? `Constraints: ${constraintsHint}\n` : ""
        }${clarificationBlock}\nFunction Signature: ${signatureSummary}\nEntry Name: ${fnName}`,
        systemInstruction: oracleSystemInstruction,
        geminiSchema: oracleValidationGeminiSchema,
        zodSchema: OracleValidationSchema,
        preferredFlashThinking: ThinkingLevel.LOW,
        signal,
        overrideApiKey,
      })
    ),
  ]);

  onStage?.("Executing QuickJS WASM sandbox & cross-checking independent oracle...");

  const entryName = oracleResult.entryFunctionName || fnName;
  let currentJs = codeBundle.javascript;
  let currentPython = codeBundle.python;
  let currentTs = codeBundle.typescript;
  const testCases = oracleResult.testCases;
  const referenceJs = oracleResult.referenceJs || "";

  let verification = await runVerificationSuite({
    javascriptCode: currentJs,
    entryFunctionName: entryName,
    testCases,
    referenceJs,
    codeByLanguage: {
      python: currentPython,
      typescript: currentTs,
      java: codeBundle.java,
      cpp: codeBundle.cpp,
      c: codeBundle.c,
    },
  });

  let repairAttempts = 0;
  let repairSummary: string | undefined;
  const failing = verification.executionResults.filter((r) => !r.passed);

  if (failing.length > 0) {
    onStage?.(
      `${failing.length} test(s) failed initial verification — running automated repair pass...`
    );
    try {
      const repaired = await runInteractiveRepair(
        provider,
        {
          problemStatement,
          entryFunctionName: entryName,
          ilr: coreResult.ilr,
          javascriptCode: currentJs,
          pythonCode: currentPython,
          typescriptCode: currentTs,
          failingResults: failing,
          testCases,
        },
        signal,
        overrideApiKey
      );
      repairAttempts = 1;
      repairSummary = repaired.repairNotes;
      currentJs = repaired.javascript;
      if (repaired.python) currentPython = repaired.python;
      if (repaired.typescript) currentTs = repaired.typescript;

      verification = await runVerificationSuite({
        javascriptCode: currentJs,
        entryFunctionName: entryName,
        testCases,
        referenceJs,
        codeByLanguage: {
          python: currentPython,
          typescript: currentTs,
          java: codeBundle.java,
          cpp: codeBundle.cpp,
          c: codeBundle.c,
        },
      });
    } catch (repairErr) {
      if (repairErr instanceof Error && repairErr.name === "AbortError") {
        throw repairErr;
      }
      repairSummary = "Automated repair pass could not complete; review failing cases in Layer 07.";
    }
  }

  let measuredBenchmarks: { n: number; durationMs: number }[] = [];
  if (!options?.skipBenchmark && testCases.length > 0) {
    onStage?.("Measuring empirical JS runtime scaling across input sizes...");
    const sampleCase =
      testCases.find((t) => t.category === "nominal") ?? testCases[0];
    measuredBenchmarks = await benchmarkJavaScriptComplexity(
      currentJs,
      entryName,
      sampleCase.inputArgsJson
    );
  }

  const providerCfg = resolveProviderConfig();

  return {
    id: `run_${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    problemStatement,
    analysis: coreResult.analysis,
    logic: coreResult.logic,
    algorithm: coreResult.algorithm,
    ilr: coreResult.ilr,
    code: {
      python: currentPython,
      javascript: currentJs,
      typescript: currentTs,
      java: codeBundle.java,
      cpp: codeBundle.cpp,
      c: codeBundle.c,
    },
    validation: {
      entryFunctionName: entryName,
      referenceJs: referenceJs || undefined,
      oracleSource: referenceJs ? "independent_reference_and_spec" : "spec_only",
      repairAttempts,
      repairSummary,
      testCases,
      performanceNotes: oracleResult.performanceNotes,
      invariantChecks: oracleResult.invariantChecks,
      executionResults: verification.executionResults,
      languageStatuses: verification.languageStatuses,
      measuredBenchmarks,
    },
    meta: {
      provider: provider.name,
      model: providerCfg.primaryModel,
      sandboxEngine: verification.sandboxEngine,
      clarificationsApplied: clarifications.map((c) => `${c.question}: ${c.answer}`),
      sourceMode: "problem",
    },
  };
}

const decompileCoreGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    inferredProblemStatement: { type: Type.STRING },
    core: coreGeminiSchema,
  },
  required: ["inferredProblemStatement", "core"],
};

const adversarialTestGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    category: { type: Type.STRING },
    inputArgsJson: { type: Type.STRING },
    expectedOutputJson: { type: Type.STRING },
    explanation: { type: Type.STRING },
  },
  required: ["name", "category", "inputArgsJson", "expectedOutputJson", "explanation"],
};

export async function runDecompilePipeline(
  provider: LLMProvider,
  input: { sourceCode: string; sourceLanguage?: string },
  options?: {
    signal?: AbortSignal;
    overrideApiKey?: string;
  }
): Promise<SynthesisResult> {
  const signal = options?.signal;
  const overrideApiKey = options?.overrideApiKey;

  const decompilePrompt = `Reverse-engineer the following ${
    input.sourceLanguage && input.sourceLanguage !== "auto" ? input.sourceLanguage : "source"
  } implementation into:
1. "inferredProblemStatement": a clear 1-3 sentence algorithmic problem specification matching what this code computes.
2. "core": full Layers 2-5 (Problem Analysis, Logic Identification, Algorithm Selection with time/space Big-O and 2 alternatives, and language-independent ILR). Keep descriptions concise.

Source Code:
${input.sourceCode}`;

  const decompiled = await provider.generateStructured({
    prompt: decompilePrompt,
    systemInstruction:
      "You are a reverse-engineering algorithmic decompiler. Extract exact problem specification, control flow constructs, Big-O complexity, and language-independent ILR from pasted code.",
    geminiSchema: decompileCoreGeminiSchema,
    zodSchema: DecompileCoreSchema,
    preferredFlashThinking: ThinkingLevel.LOW,
    signal,
    overrideApiKey,
  });

  const coreResult = decompiled.core;
  const fnName = coreResult.ilr.functionName || "solve";
  const signatureSummary = `${fnName}(${coreResult.ilr.parameters
    .map((p) => `${p.name}: ${p.abstractType}`)
    .join(", ")}) -> ${coreResult.ilr.returnType}`;

  const sharedCodePrompt = `Problem: ${decompiled.inferredProblemStatement}
Function Signature: ${signatureSummary}
ILR Specification:
${JSON.stringify(coreResult.ilr)}
Reference Source Provided By User:
${input.sourceCode}`;

  const [codeBundle, oracleResult] = await Promise.all([
    provider.generateStructured({
      prompt: `Normalize and translate this decompiled logic into Python, JavaScript, TypeScript, Java, C++, and C.\n\n${sharedCodePrompt}`,
      systemInstruction: `You are a deterministic multi-language code compiler.
1. Generate clean implementations (under 35 lines each, no main()) matching the ILR and pasted code semantics.
2. CRITICAL FOR JAVASCRIPT: Define a top-level pure function named "${fnName}" (no export, no console.log, pure ES2022 JS).`,
      geminiSchema: fullCodeGeminiSchema,
      zodSchema: FullCodeBundleSchema,
      preferredFlashThinking: ThinkingLevel.MINIMAL,
      signal,
      overrideApiKey,
    }),
    provider.generateStructured({
      prompt: `Write an independent reference JS oracle and 6 test cases for:\nProblem: ${decompiled.inferredProblemStatement}\nSignature: ${signatureSummary}\nEntry Name: ${fnName}`,
      systemInstruction: `You are an independent test author. Write "referenceJs" (top-level pure JS function named "${fnName}") and 6 diverse test cases (2 nominal, 2 boundary, 1 edge, 1 compact stress).`,
      geminiSchema: oracleValidationGeminiSchema,
      zodSchema: OracleValidationSchema,
      preferredFlashThinking: ThinkingLevel.LOW,
      signal,
      overrideApiKey,
    }),
  ]);

  const entryName = oracleResult.entryFunctionName || fnName;
  const verification = await runVerificationSuite({
    javascriptCode: codeBundle.javascript,
    entryFunctionName: entryName,
    testCases: oracleResult.testCases,
    referenceJs: oracleResult.referenceJs,
    codeByLanguage: {
      python: codeBundle.python,
      typescript: codeBundle.typescript,
      java: codeBundle.java,
      cpp: codeBundle.cpp,
      c: codeBundle.c,
    },
  });

  const sampleCase =
    oracleResult.testCases.find((t) => t.category === "nominal") ??
    oracleResult.testCases[0];
  const measuredBenchmarks = sampleCase
    ? await benchmarkJavaScriptComplexity(
        codeBundle.javascript,
        entryName,
        sampleCase.inputArgsJson
      )
    : [];

  const providerCfg = resolveProviderConfig();

  return {
    id: `run_${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    problemStatement: decompiled.inferredProblemStatement,
    analysis: coreResult.analysis,
    logic: coreResult.logic,
    algorithm: coreResult.algorithm,
    ilr: coreResult.ilr,
    code: codeBundle,
    validation: {
      entryFunctionName: entryName,
      referenceJs: oracleResult.referenceJs || undefined,
      oracleSource: oracleResult.referenceJs
        ? "independent_reference_and_spec"
        : "spec_only",
      testCases: oracleResult.testCases,
      performanceNotes: oracleResult.performanceNotes,
      invariantChecks: oracleResult.invariantChecks,
      executionResults: verification.executionResults,
      languageStatuses: verification.languageStatuses,
      measuredBenchmarks,
    },
    meta: {
      provider: provider.name,
      model: providerCfg.primaryModel,
      sandboxEngine: verification.sandboxEngine,
      sourceMode: "decompiled",
    },
  };
}

export async function runAdversarialTestGeneration(
  provider: LLMProvider,
  input: {
    problemStatement: string;
    entryFunctionName: string;
    signatureSummary: string;
    scenarioDescription: string;
    referenceJs?: string;
    javascriptCode?: string;
  },
  signal?: AbortSignal,
  overrideApiKey?: string
): Promise<TestCaseSpec> {
  const generated = await provider.generateStructured({
    prompt: `Generate 1 concrete test case matching this adversarial scenario description:
Scenario: ${input.scenarioDescription}
Problem: ${input.problemStatement}
Function Signature: ${input.signatureSummary}
Requirements:
- "inputArgsJson" MUST be a valid JSON array matching the positional arguments of ${input.signatureSummary}.
- "expectedOutputJson" MUST be valid JSON matching the exact return value.
- "category" should be one of "edge", "boundary", "stress", or "nominal".`,
    systemInstruction:
      "You are an adversarial algorithm test engineer. Produce strictly valid JSON arguments and exact expected output for the requested edge or stress scenario.",
    geminiSchema: adversarialTestGeminiSchema,
    zodSchema: AdversarialTestOutputSchema,
    preferredFlashThinking: ThinkingLevel.LOW,
    signal,
    overrideApiKey,
  });

  const candidate: TestCaseSpec = {
    id: `adv_${Date.now().toString(36)}`,
    name: generated.name,
    category: generated.category,
    inputArgsJson: generated.inputArgsJson,
    expectedOutputJson: generated.expectedOutputJson,
    explanation: generated.explanation,
  };

  // If we have an independent brute-force reference oracle, run it inside QuickJS to ground expectedOutputJson
  if (input.referenceJs?.trim()) {
    const oracleCheck = await executeJavaScriptTests(
      input.referenceJs,
      input.entryFunctionName,
      [candidate],
      { timeoutMs: 450 }
    );
    const row = oracleCheck[0];
    if (
      row &&
      row.actualOutputJson !== "Error" &&
      row.actualOutputJson !== "undefined"
    ) {
      try {
        JSON.parse(row.actualOutputJson);
        candidate.expectedOutputJson = row.actualOutputJson;
        candidate.explanation = `${generated.explanation} (Expected output verified by reference oracle)`;
      } catch {
        // retain model expectation
      }
    }
  }

  return candidate;
}

const scopeCheckGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    isOutOfScope: { type: Type.BOOLEAN },
    reason: { type: Type.STRING },
    subProblems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          problemStatement: { type: Type.STRING },
          constraintsHint: { type: Type.STRING },
          optimizationGoal: { type: Type.STRING },
        },
        required: [
          "id",
          "title",
          "problemStatement",
          "constraintsHint",
          "optimizationGoal",
        ],
      },
    },
  },
  required: ["isOutOfScope", "subProblems"],
};

const arenaCodeGeminiSchema = {
  type: Type.OBJECT,
  properties: {
    javascript: { type: Type.STRING },
  },
  required: ["javascript"],
};

export async function runScopeCheck(
  provider: LLMProvider,
  input: { problemStatement: string; constraintsHint?: string },
  signal?: AbortSignal,
  overrideApiKey?: string
): Promise<ScopeCheckResult> {
  return provider.generateStructured({
    prompt: `Classify whether this request fits a single pure deterministic function with JSON inputs and outputs, OR whether it asks for an out-of-scope broad product/system (such as a full web app, SaaS platform, distributed database, 3D video generator LLM, hardware driver, or multi-service architecture).
Problem: ${input.problemStatement}
${input.constraintsHint ? `Constraints: ${input.constraintsHint}` : ""}`,
    systemInstruction: `You are a scope classifier for a deterministic algorithmic synthesis workbench.
1. Set "isOutOfScope": true ONLY if the user clearly asks for a broad multi-component application, ML/video model, UI product, or I/O system that cannot be captured as a pure algorithmic function. Normal DSA / math / business-rule functions MUST have "isOutOfScope": false.
2. When "isOutOfScope": true, populate "reason" (1 concise sentence) and extract 2-3 concrete, self-contained pure algorithmic "subProblems" directly relevant to their domain, each runnable as a deterministic function with JSON inputs/outputs.`,
    geminiSchema: scopeCheckGeminiSchema,
    zodSchema: ScopeCheckOutputSchema,
    preferredFlashThinking: ThinkingLevel.MINIMAL,
    signal,
    overrideApiKey,
  });
}

export async function runArenaAlternativeBenchmark(
  provider: LLMProvider,
  input: {
    problemStatement: string;
    entryFunctionName: string;
    signatureSummary: string;
    alternativeName: string;
    alternativeTimeComplexity: string;
    alternativeSpaceComplexity: string;
    testCases: TestCaseSpec[];
    sampleInputArgsJson: string;
  },
  signal?: AbortSignal,
  overrideApiKey?: string
): Promise<ArenaBenchmarkEntry> {
  const generated = await provider.generateStructured({
    prompt: `Implement the alternative algorithmic approach "${input.alternativeName}" (expected ${input.alternativeTimeComplexity} time, ${input.alternativeSpaceComplexity} space) in pure ES2022 JavaScript.
Problem: ${input.problemStatement}
Signature: ${input.signatureSummary}
CRITICAL: Define a top-level pure function named "${input.entryFunctionName}" (no export, no console.log, under 45 lines).`,
    systemInstruction:
      "You are a comparative algorithm compiler. Implement ONLY the specified alternative algorithmic strategy cleanly in pure ES2022 JS so it can be benchmarked head-to-head in QuickJS.",
    geminiSchema: arenaCodeGeminiSchema,
    zodSchema: ArenaCodeOutputSchema,
    preferredFlashThinking: ThinkingLevel.MINIMAL,
    signal,
    overrideApiKey,
  });

  const nonStressCases = input.testCases.filter((tc) => tc.category !== "stress");
  const evalCases = nonStressCases.length > 0 ? nonStressCases : input.testCases.slice(0, 4);

  const testResults = await executeJavaScriptTests(
    generated.javascript,
    input.entryFunctionName,
    evalCases,
    { timeoutMs: 500 }
  );

  const measuredBenchmarks = await benchmarkJavaScriptComplexity(
    generated.javascript,
    input.entryFunctionName,
    input.sampleInputArgsJson
  );

  return {
    id: `arena_${Date.now().toString(36)}`,
    name: input.alternativeName,
    timeComplexity: input.alternativeTimeComplexity,
    spaceComplexity: input.alternativeSpaceComplexity,
    javascriptCode: generated.javascript,
    passedCount: testResults.filter((r) => r.passed).length,
    totalCount: testResults.length,
    measuredBenchmarks,
  };
}

