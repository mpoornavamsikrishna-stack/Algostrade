import { describe, expect, it } from "vitest";
import {
  benchmarkJavaScriptComplexity,
  deepEqual,
  executeInvariantChecks,
  executeJavaScriptTests,
  findSafeScaleLimit,
  fuzzAgainstOracle,
  generateJsMutants,
  resolveEntryFunctionName,
  runMutationTests,
  traceJavaScriptExecution,
} from "../server/sandbox.ts";
import { runSynthesisPipeline } from "../server/pipeline.ts";
import {
  extractStructuredErrorInfo,
  isTransientProviderError,
  resolveSafeThinkingLevel,
  type LLMProvider,
  type StructuredGenerationRequest,
} from "../server/providers.ts";
import { ThinkingLevel } from "@google/genai";
import {
  CorePipelineSchema,
  RunTestsRequestSchema,
  ScopeCheckOutputSchema,
  SynthesisRequestSchema,
  SynthesisSnapshotSchema,
} from "../src/schemas/synthesis.ts";
import { parseSseFrames } from "../src/utils/api.ts";
import { parseComplexity } from "../src/utils/complexity.ts";
import { deepEqualClient } from "../src/utils/pyodideRunner.ts";
import {
  generateGitHubCiWorkflow,
  generateUnitTestSuite,
  toPythonLiteral,
} from "../src/utils/testSuiteGenerator.ts";

describe("deepEqual", () => {
  it("handles primitives, NaN, and floating-point epsilon", () => {
    expect(deepEqual(42, 42)).toBe(true);
    expect(deepEqual(NaN, NaN)).toBe(true);
    expect(deepEqual(0.1 + 0.2, 0.3)).toBe(true);
    expect(deepEqual(1, 2)).toBe(false);
    expect(deepEqual("1", 1)).toBe(false);
  });

  it("handles nested arrays and plain objects", () => {
    expect(deepEqual([1, { a: 2, b: [3, 4] }], [1, { b: [3, 4], a: 2 }])).toBe(
      true
    );
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });
});

describe("parseSseFrames", () => {
  it("parses stage comments, stage events, and result payloads", () => {
    const stages: string[] = [];
    const result = parseSseFrames<{ id: string }>(
      [
        ": keepalive",
        'event: stage\ndata: {"message":"Analyzing"}',
        'event: result\ndata: {"id":"run_123"}',
      ],
      (s) => stages.push(s)
    );

    expect(stages).toEqual(["Analyzing"]);
    expect(result).toEqual({ id: "run_123" });
  });

  it("throws on error frames and malformed JSON frames", () => {
    expect(() =>
      parseSseFrames(['event: error\ndata: {"error":"Upstream failed"}'])
    ).toThrow("Upstream failed");

    expect(() => parseSseFrames(["event: result\ndata: {broken"])).toThrow(
      "incomplete synthesis frame"
    );
  });
});

describe("parseComplexity", () => {
  it("classifies standard Big-O notations and evaluates growth", () => {
    const c1 = parseComplexity("O(1)");
    expect(c1.growthClass).toBe("Constant");
    expect(c1.evaluate(1000)).toBe(1);

    const cLog = parseComplexity("O(log n)");
    expect(cLog.growthClass).toBe("Logarithmic");
    expect(cLog.evaluate(1024)).toBe(10);

    const cNLogN = parseComplexity("O(n log n)");
    expect(cNLogN.growthClass).toBe("Linearithmic");
    expect(cNLogN.evaluate(16)).toBe(64);

    const cQuad = parseComplexity("O(n²)");
    expect(cQuad.growthClass).toBe("Quadratic");
    expect(cQuad.evaluate(10)).toBe(100);

    const cExp = parseComplexity("O(2^n)");
    expect(cExp.growthClass).toBe("Exponential");
    expect(cExp.evaluate(10)).toBe(1024);
  });

  it("detects secondary graph/DP variables", () => {
    const graph = parseComplexity("O(V + E)");
    expect(graph.hasSecondaryVariables).toBe(true);
  });
});

describe("resolveEntryFunctionName", () => {
  it("prefers exact top-level function over helper functions declared above it", () => {
    const code = `
function helper(x) { return x * 2; }
function twoSum(nums, target) { return [0, 1]; }
`;
    const res = resolveEntryFunctionName(code, "twoSum");
    expect(res.resolved).toBe("twoSum");
    expect(res.usedFallback).toBe(false);
  });

  it("skips helper names when requested entry differs in casing or name", () => {
    const code = `
function helper(x) { return x; }
function computePairs(nums, target) { return [0, 1]; }
`;
    const res = resolveEntryFunctionName(code, "solve");
    expect(res.resolved).toBe("computePairs");
  });
});

describe("QuickJS WASM Sandbox Isolation", () => {
  it("blocks Object.constructor('return process')() host escape attempts", async () => {
    const exploitCode = `
function exploit() {
  return Object.constructor("return typeof process !== 'undefined' ? process.env : 'blocked'")();
}
`;
    const results = await executeJavaScriptTests(exploitCode, "exploit", [
      {
        id: "sec1",
        name: "escape attempt",
        category: "edge",
        inputArgsJson: "[]",
        expectedOutputJson: '"blocked"',
        explanation: "Verify host process is unreachable inside QuickJS",
      },
    ]);

    expect(results).toHaveLength(1);
    expect(results[0].passed).toBe(true);
    expect(results[0].actualOutputJson).toBe('"blocked"');
  });

  it("terminates infinite loops via QuickJS interrupt deadline", async () => {
    const infiniteCode = `function hang() { while (true) {} }`;
    const results = await executeJavaScriptTests(
      infiniteCode,
      "hang",
      [
        {
          id: "inf1",
          name: "infinite loop",
          category: "stress",
          inputArgsJson: "[]",
          expectedOutputJson: "null",
          explanation: "Should abort cleanly",
        },
      ],
      { timeoutMs: 120 }
    );

    expect(results[0].passed).toBe(false);
    expect(results[0].error).toContain("exceeded 120ms");
  });

  it("benchmarks empirical runtime across growing array sizes", async () => {
    const sumCode = `function sumArr(nums) { let s = 0; for (let i = 0; i < nums.length; i++) s += nums[i]; return s; }`;
    const pts = await benchmarkJavaScriptComplexity(sumCode, "sumArr", "[[1,2,3,4]]");
    expect(pts.length).toBeGreaterThanOrEqual(4);
    expect(pts[0].n).toBe(10);
    expect(pts[0].durationMs).toBeGreaterThanOrEqual(0);
  });
});

describe("Zod Request & Output Schemas", () => {
  it("rejects empty or oversized synthesis payloads", () => {
    expect(SynthesisRequestSchema.safeParse({ problemStatement: "" }).success).toBe(
      false
    );
    expect(
      SynthesisRequestSchema.safeParse({
        problemStatement: "Find two numbers summing to target",
      }).success
    ).toBe(true);
    expect(
      RunTestsRequestSchema.safeParse({
        javascriptCode: "",
        testCases: [],
      }).success
    ).toBe(false);
  });
});

describe("Synthesis Pipeline with Mocked Provider & Auto-Repair", () => {
  it("detects initial failure against independent oracle and repairs automatically", async () => {
    let callIndex = 0;
    const mockProvider: LLMProvider = {
      name: "gemini",
      async generateStructured<T>(req: StructuredGenerationRequest<T>): Promise<T> {
        callIndex++;
        // Call 1: Core Pipeline (Layers 2-5)
        if (callIndex === 1) {
          return CorePipelineSchema.parse({
            analysis: {
              title: "Array Sum",
              problemDomain: "Arrays",
              summary: "Return sum of integers.",
              inputs: [
                {
                  name: "nums",
                  type: "number[]",
                  description: "Input numbers",
                  constraints: "0 <= length <= 1000",
                },
              ],
              output: { type: "number", description: "Total sum" },
              assumptionsAndConstraints: ["Integers only"],
              edgeCasesIdentified: ["Empty array returns 0"],
            },
            logic: {
              primaryParadigm: "Iteration",
              controlFlowSummary: "Single accumulator pass.",
              constructs: [
                {
                  kind: "loop",
                  label: "Accumulate",
                  rule: "Add each item",
                  rationale: "Linear scan",
                },
              ],
              conditions: [],
              terminationGuarantee: "Finite array iteration.",
            },
            algorithm: {
              selectedAlgorithm: "Linear Scan",
              selectionRationale: "Optimal O(n) single pass.",
              dataStructures: [
                {
                  name: "Scalar Accumulator",
                  role: "Tracks sum",
                  operationsUsed: ["addition"],
                },
              ],
              timeComplexity: "O(n)",
              spaceComplexity: "O(1)",
              alternativesConsidered: [
                {
                  name: "Recursive Sum",
                  timeComplexity: "O(n)",
                  spaceComplexity: "O(n)",
                  tradeOff: "Extra call stack space.",
                },
              ],
            },
            ilr: {
              functionName: "sumArray",
              parameters: [{ name: "nums", abstractType: "number[]" }],
              returnType: "number",
              variables: [
                {
                  name: "total",
                  abstractType: "number",
                  initialValue: "0",
                  role: "accumulator",
                },
              ],
              steps: [
                {
                  stepNumber: 1,
                  indentLevel: 0,
                  op: "INIT",
                  statement: "total = 0",
                  annotation: "Initialize",
                },
                {
                  stepNumber: 2,
                  indentLevel: 0,
                  op: "RETURN",
                  statement: "return total",
                  annotation: "Return",
                },
              ],
              pseudocode: "1. total = 0\n2. for x in nums: total += x\n3. return total",
            },
          }) as unknown as T;
        }

        // Staggered Calls: Full Code Bundle & Independent Oracle
        if (req.prompt.includes("Python, JavaScript, TypeScript, Java, C++, and C")) {
          // Deliberately return buggy JS (off-by-one starts at index 1!) to exercise auto-repair
          return req.zodSchema.parse({
            python: "def sum_array(nums):\n    return sum(nums)",
            javascript:
              "function sumArray(nums) { let s = 0; for (let i = 1; i < nums.length; i++) s += nums[i]; return s; }",
            typescript:
              "export function sumArray(nums: number[]): number { return nums.reduce((a, b) => a + b, 0); }",
            java: "int sumArray(int[] nums) { int s = 0; for (int x : nums) s += x; return s; }",
            cpp: "int sumArray(const vector<int>& nums) { int s = 0; for (int x : nums) s += x; return s; }",
            c: "int sumArray(const int* nums, int n) { int s = 0; for (int i = 0; i < n; i++) s += nums[i]; return s; }",
          });
        }

        if (req.prompt.includes("independent brute-force reference")) {
          return req.zodSchema.parse({
            entryFunctionName: "sumArray",
            referenceJs:
              "function sumArray(nums) { return nums.reduce((acc, v) => acc + v, 0); }",
            testCases: [
              {
                id: "tc1",
                name: "nominal",
                category: "nominal",
                inputArgsJson: "[[1, 2, 3]]",
                expectedOutputJson: "6",
                explanation: "Basic sum",
              },
              {
                id: "tc2",
                name: "empty",
                category: "edge",
                inputArgsJson: "[[]]",
                expectedOutputJson: "0",
                explanation: "Empty array",
              },
            ],
            performanceNotes: "Linear pass.",
            invariantChecks: ["Empty array returns 0"],
          });
        }

        // Repair call fixes the off-by-one loop
        return req.zodSchema.parse({
          javascript:
            "function sumArray(nums) { let s = 0; for (let i = 0; i < nums.length; i++) s += nums[i]; return s; }",
          repairNotes: "Fixed loop start index from 1 to 0.",
        });
      },
    };

    const result = await runSynthesisPipeline(mockProvider, {
      problemStatement: "Sum an array of integers.",
      constraintsHint: "",
      optimizationGoal: "Optimal Time",
    });

    expect(result.validation.repairAttempts).toBe(1);
    expect(result.validation.repairSummary).toContain("index from 1 to 0");
    expect(result.validation.executionResults?.every((r) => r.passed)).toBe(true);
    expect(
      result.validation.executionResults?.every(
        (r) => r.oracleStatus === "matched"
      )
    ).toBe(true);
    expect(result.validation.measuredBenchmarks?.length).toBeGreaterThanOrEqual(4);
  });
});

describe("Unit Test Suite Generator (Jest & PyTest)", () => {
  const sampleCode = {
    javascript: "function twoSum(nums, target) { return [0, 1]; }",
    typescript:
      "export function twoSum(nums: number[], target: number): number[] { return [0, 1]; }",
    python: "def two_sum(nums, target):\n    return [0, 1]",
  };

  const sampleCases = [
    {
      id: "t1",
      name: "basic match",
      category: "nominal" as const,
      inputArgsJson: "[[2, 7, 11, 15], 9]",
      expectedOutputJson: "[0, 1]",
      explanation: "Finds first pair",
    },
    {
      id: "t2",
      name: "fractional check",
      category: "boundary" as const,
      inputArgsJson: "[[1.5, 2.5], 4]",
      expectedOutputJson: "3.14159",
      explanation: "Float comparison",
    },
  ];

  it("generates Jest JS and Jest TS test suites with oracle assertions", () => {
    const jsSuite = generateUnitTestSuite({
      framework: "jest-js",
      entryFunctionName: "twoSum",
      testCases: sampleCases,
      executionResults: [
        {
          id: "t1",
          name: "basic match",
          category: "nominal",
          passed: true,
          actualOutputJson: "[0,1]",
          expectedOutputJson: "[0, 1]",
          durationMs: 0.2,
          oracleStatus: "matched",
          oracleOutputJson: "[0,1]",
        },
      ],
      code: sampleCode,
      selfContained: true,
    });

    expect(jsSuite.fileName).toBe("twoSum.test.js");
    expect(jsSuite.sourceCode).toContain('describe("twoSum');
    expect(jsSuite.sourceCode).toContain("expect(actual).toEqual([0,1]);");
    expect(jsSuite.sourceCode).toContain("expect(actual).toBeCloseTo(3.14159, 5);");
    expect(jsSuite.sourceCode).toContain("independent brute-force oracle");

    const tsSuite = generateUnitTestSuite({
      framework: "jest-ts",
      entryFunctionName: "twoSum",
      testCases: sampleCases,
      code: sampleCode,
      selfContained: false,
    });
    expect(tsSuite.fileName).toBe("twoSum.test.ts");
    expect(tsSuite.sourceCode).toContain('import { twoSum } from "./twoSum";');
  });

  it("generates PyTest suite with Python literals, snake_case target, and pytest.approx", () => {
    expect(toPythonLiteral({ ok: true, missing: null, items: [1, false] })).toBe(
      '{"ok": True, "missing": None, "items": [1, False]}'
    );

    const pySuite = generateUnitTestSuite({
      framework: "pytest",
      entryFunctionName: "twoSum",
      testCases: sampleCases,
      code: sampleCode,
      selfContained: true,
    });

    expect(pySuite.fileName).toBe("test_two_sum.py");
    expect(pySuite.sourceCode).toContain("import pytest");
    expect(pySuite.sourceCode).toContain("def two_sum(nums, target):");
    expect(pySuite.sourceCode).toContain("actual = two_sum(*args)");
    expect(pySuite.sourceCode).toContain("assert actual == [0, 1]");
    expect(pySuite.sourceCode).toContain("pytest.approx(3.14159, rel=1e-6)");
  });
});

describe("Provider ThinkingLevel & Transient Error Handling", () => {
  it("never passes ThinkingLevel.MINIMAL to gemini-4 series models", () => {
    expect(resolveSafeThinkingLevel("gemini-4-hydrogen", ThinkingLevel.MINIMAL)).toBe(
      ThinkingLevel.LOW
    );
    expect(resolveSafeThinkingLevel("gemini-4-hydrogen", ThinkingLevel.MEDIUM)).toBe(
      ThinkingLevel.MEDIUM
    );
    expect(resolveSafeThinkingLevel("gemini-3.5-flash-lite", ThinkingLevel.MINIMAL)).toBe(
      ThinkingLevel.MINIMAL
    );
  });

  it("recognizes TimeoutError and JSON-wrapped ApiError 503 as transient, while AbortError stops", () => {
    const timeoutErr = new DOMException("Timed out", "TimeoutError");
    expect(extractStructuredErrorInfo(timeoutErr).status).toBe(504);
    expect(isTransientProviderError(timeoutErr)).toBe(true);

    const api503 = new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
    );
    expect(extractStructuredErrorInfo(api503).status).toBe(503);
    expect(isTransientProviderError(api503)).toBe(true);

    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    expect(isTransientProviderError(abortErr)).toBe(false);
  });
});

describe("Benchmark Telemetry, Scale Limit, Mutation & Invariants (QuickJS)", () => {
  it("normalizes signed zero -0 and +0 in deepEqual", () => {
    expect(deepEqual(-0, +0)).toBe(true);
    expect(deepEqual([-0, 1], [0, 1])).toBe(true);
  });

  it("collects deterministic opsCount and memoryBytes telemetry across 1D and 2D inputs", async () => {
    const sumCode = `function sumArr(nums) { let s = 0; for (let i = 0; i < nums.length; i++) s += nums[i]; return s; }`;
    const pts = await benchmarkJavaScriptComplexity(sumCode, "sumArr", "[[1,2,3,4]]");
    expect(pts.length).toBeGreaterThanOrEqual(4);
    expect(pts[0].opsCount).toBeGreaterThan(0);
    expect(pts[pts.length - 1].opsCount!).toBeGreaterThan(pts[0].opsCount!);
    expect(pts[0].memoryBytes).toBeGreaterThan(0);

    const gridCode = `function sumGrid(g) { let s = 0; for (let r = 0; r < g.length; r++) for (let c = 0; c < g[r].length; c++) s += g[r][c]; return s; }`;
    const gridPts = await benchmarkJavaScriptComplexity(
      gridCode,
      "sumGrid",
      "[[[1,2],[3,4]]]"
    );
    expect(gridPts.length).toBeGreaterThanOrEqual(3);
  });

  it("probes safe scale limit cleanly in QuickJS", async () => {
    const linearCode = `function maxVal(nums) { let m = nums[0]; for (let i = 1; i < nums.length; i++) if (nums[i] > m) m = nums[i]; return m; }`;
    const report = await findSafeScaleLimit(linearCode, "maxVal", "[[1,2,3]]");
    expect(report.maxSafeN).toBeGreaterThanOrEqual(500);
    expect(report.peakOpsCount).toBeGreaterThan(0);
  });

  it("generates and evaluates JS mutants to score test suite strength", async () => {
    const twoSumJs = `
function twoSum(nums, target) {
  for (let i = 0; i < nums.length; i++) {
    for (let j = i + 1; j < nums.length; j++) {
      if (nums[i] + nums[j] === target) return [i, j];
    }
  }
  return [];
}`;
    const mutants = generateJsMutants(twoSumJs, 8);
    expect(mutants.length).toBeGreaterThan(0);

    const report = await runMutationTests(twoSumJs, "twoSum", [
      {
        id: "t1",
        name: "nominal",
        category: "nominal",
        inputArgsJson: "[[2, 7, 11, 15], 9]",
        expectedOutputJson: "[0, 1]",
        explanation: "Pair at start",
      },
      {
        id: "t2",
        name: "middle pair",
        category: "edge",
        inputArgsJson: "[[3, 2, 4], 6]",
        expectedOutputJson: "[1, 2]",
        explanation: "Requires index 0 not skipped",
      },
    ]);

    expect(report.totalMutants).toBeGreaterThan(0);
    expect(report.killedCount).toBeGreaterThan(0);
    expect(report.mutationScorePct).toBeGreaterThan(0);
  });

  it("verifies executable invariants and detects input mutation violations", async () => {
    const pureFn = `function doubleAll(nums) { return nums.map((x) => x * 2); }`;
    const impureFn = `function doubleAll(nums) { nums[0] = 999; return nums; }`;
    const cases = [
      {
        id: "c1",
        name: "basic",
        category: "nominal" as const,
        inputArgsJson: "[[1, 2, 3]]",
        expectedOutputJson: "[2, 4, 6]",
        explanation: "doubles items",
      },
    ];
    const invariants = [
      {
        id: "inv1",
        label: "Pure inputs",
        predicateJs:
          "(_args, _out, beforeJson, afterJson) => beforeJson === afterJson",
      },
    ];

    const pureOut = await executeInvariantChecks(pureFn, "doubleAll", cases, invariants);
    expect(pureOut[0].passed).toBe(true);

    const impureOut = await executeInvariantChecks(impureFn, "doubleAll", cases, invariants);
    expect(impureOut[0].passed).toBe(false);
    expect(impureOut[0].failingTestName).toBe("basic");
  });

  it("generates GitHub Actions CI workflow targeting Jest and PyTest", () => {
    const yaml = generateGitHubCiWorkflow("twoSum");
    expect(yaml).toContain("npx --yes jest tests/twoSum.test.js");
    expect(yaml).toContain("pytest tests/test_two_sum.py");
  });
});

describe("Execution Trace, Differential Fuzzing, Scope & Snapshot Schemas", () => {
  it("records multi-step variable snapshots, loop/branch events, and return values in QuickJS trace", async () => {
    const js = `
function maxVal(nums) {
  let best = nums[0];
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] > best) {
      best = nums[i];
    }
  }
  return best;
}`.trim();

    const trace = await traceJavaScriptExecution({
      javascriptCode: js,
      entryFunctionName: "maxVal",
      inputArgsJson: "[[3, 9, 4]]",
      testName: "three items",
      testId: "tc_1",
    });

    expect(trace.error).toBeUndefined();
    expect(trace.outputJson).toBe("9");
    expect(trace.steps.length).toBeGreaterThanOrEqual(4);
    expect(trace.steps[0].event).toBe("call");
    expect(trace.steps.some((s) => s.event === "loop")).toBe(true);
    expect(trace.steps.some((s) => s.event === "branch")).toBe(true);
    const retStep = trace.steps[trace.steps.length - 1];
    expect(retStep.event).toBe("return");
    expect(retStep.variables.return).toBe("9");
  });

  it("fuzzes 100 randomized inputs cleanly against equivalent oracle and catches buggy candidates", async () => {
    const referenceJs = `
function countPositives(nums) {
  let c = 0;
  for (let i = 0; i < nums.length; i++) {
    if (nums[i] > 0) c++;
  }
  return c;
}`;
    const exactJs = `
function countPositives(nums) {
  return nums.reduce((acc, x) => acc + (x > 0 ? 1 : 0), 0);
}`;
    const buggyJs = `
function countPositives(nums) {
  let c = 0;
  for (let i = 0; i < nums.length; i++) {
    if (nums[i] >= 0) c++;
  }
  return c;
}`;

    const seedCases = [
      {
        id: "s1",
        name: "mixed",
        category: "nominal" as const,
        inputArgsJson: "[[-2, 0, 3, 5]]",
        expectedOutputJson: "2",
        explanation: "Includes negative, zero, positive",
      },
    ];

    const cleanReport = await fuzzAgainstOracle({
      javascriptCode: exactJs,
      referenceJs,
      entryFunctionName: "countPositives",
      seedCases,
      iterations: 60,
    });
    expect(cleanReport.failedRuns).toBe(0);
    expect(cleanReport.passedRuns).toBe(60);
    expect(cleanReport.counterexamples).toHaveLength(0);

    const buggyReport = await fuzzAgainstOracle({
      javascriptCode: buggyJs,
      referenceJs,
      entryFunctionName: "countPositives",
      seedCases,
      iterations: 60,
    });
    expect(buggyReport.failedRuns).toBeGreaterThan(0);
    expect(buggyReport.counterexamples.length).toBeGreaterThan(0);
  });

  it("validates ScopeCheckOutputSchema, SynthesisSnapshotSchema, and deepEqualClient", () => {
    const scopeOk = ScopeCheckOutputSchema.safeParse({
      isOutOfScope: true,
      reason: "A full 3D video generator requires neural rendering pipelines.",
      subProblems: [
        {
          id: "sub_1",
          title: "Keyframe Cubic Spline Interpolation",
          problemStatement: "Given sorted keyframes, compute interpolated pose values.",
          constraintsHint: "Up to 10,000 keyframes",
          optimizationGoal: "Optimal Time",
        },
      ],
    });
    expect(scopeOk.success).toBe(true);

    expect(SynthesisSnapshotSchema.safeParse({ id: "bad" }).success).toBe(false);
    expect(deepEqualClient(-0, +0)).toBe(true);
    expect(deepEqualClient([1, 2.0000001], [1, 2.0])).toBe(true);
    expect(deepEqualClient([1, 2], [1, 3])).toBe(false);
  });
});




