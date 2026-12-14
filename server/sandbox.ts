import { getQuickJS, shouldInterruptAfterDeadline } from "quickjs-emscripten";
import type { QuickJSWASMModule } from "quickjs-emscripten";
import { performance } from "node:perf_hooks";
import type {
  DifferentialFuzzReport,
  ExecutionTraceResult,
  ExecutionTraceStep,
  FuzzCounterexample,
  InvariantExecutionOutcome,
  LanguageVerificationStatus,
  MeasuredComplexityPoint,
  MutantOutcome,
  MutationTestReport,
  OracleStatus,
  SafeScaleLimitReport,
  TestCaseSpec,
  TestExecutionResult,
} from "../src/types/engine.ts";

let quickJsModulePromise: Promise<QuickJSWASMModule> | null = null;

async function loadQuickJS(): Promise<QuickJSWASMModule> {
  if (!quickJsModulePromise) {
    quickJsModulePromise = getQuickJS();
  }
  return quickJsModulePromise;
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "number" && typeof b === "number") {
    if (a === 0 && b === 0) return true; // normalize -0 vs +0
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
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

const HELPER_NAME_RE =
  /^(?:helper|dfs|bfs|swap|cmp|compare|partition|merge|heapify|sift|siftup|siftdown|backtrack|recurse|visit|check|isvalid|validate|build|init|util)$/i;

/**
 * Extracts top-level JS function names at brace depth 0 so helper functions
 * nested inside or declared before helpers are not mistakenly selected.
 */
export function extractTopLevelFunctionNames(code: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let depth = 0;
  const lines = code.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (depth === 0 && trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("*")) {
      const fnMatch = trimmed.match(
        /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/
      );
      if (fnMatch?.[1] && !seen.has(fnMatch[1])) {
        seen.add(fnMatch[1]);
        names.push(fnMatch[1]);
      } else {
        const varMatch = trimmed.match(
          /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)\s*=>|[A-Za-z_$][A-Za-z0-9_$]*\s*=>|function\b)/
        );
        if (varMatch?.[1] && !seen.has(varMatch[1])) {
          seen.add(varMatch[1]);
          names.push(varMatch[1]);
        }
      }
    }

    // Track approximate brace depth (ignoring strings/comments coarsely for top-level detection)
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const prev = i > 0 ? line[i - 1] : "";
      if (ch === "'" && !inDouble && !inTemplate && prev !== "\\") inSingle = !inSingle;
      else if (ch === '"' && !inSingle && !inTemplate && prev !== "\\") inDouble = !inDouble;
      else if (ch === "`" && !inSingle && !inDouble && prev !== "\\") inTemplate = !inTemplate;
      else if (!inSingle && !inDouble && !inTemplate) {
        if (ch === "{") depth++;
        else if (ch === "}" && depth > 0) depth--;
      }
    }
  }

  return names;
}

export function resolveEntryFunctionName(
  code: string,
  requestedName: string
): { resolved: string; candidates: string[]; usedFallback: boolean } {
  const safeRequested = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(requestedName)
    ? requestedName
    : "solve";
  const candidates = extractTopLevelFunctionNames(code);

  if (candidates.includes(safeRequested)) {
    return { resolved: safeRequested, candidates, usedFallback: false };
  }

  const lowerReq = safeRequested.toLowerCase();
  const caseMatch = candidates.find((c) => c.toLowerCase() === lowerReq);
  if (caseMatch) {
    return { resolved: caseMatch, candidates, usedFallback: true };
  }

  const nonHelpers = candidates.filter((c) => !HELPER_NAME_RE.test(c));
  if (nonHelpers.length === 1) {
    return { resolved: nonHelpers[0], candidates, usedFallback: true };
  }
  if (candidates.length === 1) {
    return { resolved: candidates[0], candidates, usedFallback: true };
  }

  // Prefer the last non-helper top-level declaration when helpers are declared above main entry
  if (nonHelpers.length > 1) {
    return {
      resolved: nonHelpers[nonHelpers.length - 1],
      candidates,
      usedFallback: true,
    };
  }

  return { resolved: safeRequested, candidates, usedFallback: false };
}

function sanitizeModuleSyntax(code: string): string {
  return code
    .replace(/^\s*export\s+default\s+/gm, "")
    .replace(
      /^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm,
      ""
    );
}

interface QuickJsCallOutcome {
  ok: boolean;
  outputJson: string;
  parsedOutput?: unknown;
  durationMs: number;
  opsCount?: number;
  memoryBytes?: number;
  error?: string;
  timedOut?: boolean;
}

function skipStringOrComment(code: string, i: number): number | null {
  const ch = code[i];
  if (ch === "'" || ch === '"' || ch === "`") {
    let j = i + 1;
    while (j < code.length) {
      if (code[j] === "\\") {
        j += 2;
        continue;
      }
      if (code[j] === ch) return j + 1;
      j++;
    }
    return code.length;
  }
  if (ch === "/" && code[i + 1] === "/") {
    const nl = code.indexOf("\n", i + 2);
    return nl === -1 ? code.length : nl + 1;
  }
  if (ch === "/" && code[i + 1] === "*") {
    const end = code.indexOf("*/", i + 2);
    return end === -1 ? code.length : end + 2;
  }
  return null;
}

function findMatchingParen(code: string, openIdx: number): number {
  let depth = 0;
  let i = openIdx;
  while (i < code.length) {
    const skipped = skipStringOrComment(code, i);
    if (skipped !== null) {
      i = skipped;
      continue;
    }
    if (code[i] === "(") depth++;
    else if (code[i] === ")") {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function findSingleStatementEnd(code: string, startIdx: number): number {
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let i = startIdx;
  while (i < code.length) {
    const skipped = skipStringOrComment(code, i);
    if (skipped !== null) {
      i = skipped;
      continue;
    }
    const ch = code[i];
    if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === "[") bracketDepth++;
    else if (ch === "]" && bracketDepth > 0) bracketDepth--;
    else if (ch === "{") braceDepth++;
    else if (ch === "}") {
      if (braceDepth === 0) return i;
      braceDepth--;
      if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
        return i + 1;
      }
    } else if (
      ch === ";" &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      braceDepth === 0
    ) {
      return i + 1;
    }
    i++;
  }
  return code.length;
}

function instrumentBlockBodies(code: string): string {
  let out = "";
  let i = 0;

  while (i < code.length) {
    const skipped = skipStringOrComment(code, i);
    if (skipped !== null) {
      out += code.slice(i, skipped);
      i = skipped;
      continue;
    }

    const prevCh = i > 0 ? code[i - 1] : " ";
    const isWordStart = !/[A-Za-z0-9_$]/.test(prevCh);

    if (
      isWordStart &&
      (code.startsWith("for", i) || code.startsWith("while", i))
    ) {
      const kw = code.startsWith("for", i) ? "for" : "while";
      const afterKw = i + kw.length;
      if (!/[A-Za-z0-9_$]/.test(code[afterKw] ?? "")) {
        let p = afterKw;
        while (p < code.length && /\s/.test(code[p])) p++;
        if (code[p] === "(") {
          const closeParen = findMatchingParen(code, p);
          if (closeParen !== -1) {
            let bodyStart = closeParen + 1;
            while (bodyStart < code.length && /\s/.test(code[bodyStart])) {
              bodyStart++;
            }
            out += code.slice(i, bodyStart);
            if (code[bodyStart] === "{") {
              out += "{ __algOps++;";
              i = bodyStart + 1;
              continue;
            }
            const stmtEnd = findSingleStatementEnd(code, bodyStart);
            const innerStmt = instrumentBlockBodies(
              code.slice(bodyStart, stmtEnd)
            );
            out += `{ __algOps++; ${innerStmt} }`;
            i = stmtEnd;
            continue;
          }
        }
      }
    }

    if (isWordStart && code.startsWith("do", i)) {
      let p = i + 2;
      if (!/[A-Za-z0-9_$]/.test(code[p] ?? "")) {
        while (p < code.length && /\s/.test(code[p])) p++;
        if (code[p] === "{") {
          out += `${code.slice(i, p)}{ __algOps++;`;
          i = p + 1;
          continue;
        }
      }
    }

    if (isWordStart && code.startsWith("function", i)) {
      let p = i + 8;
      if (!/[A-Za-z0-9_$]/.test(code[p] ?? "")) {
        const parenIdx = code.indexOf("(", p);
        if (parenIdx !== -1 && parenIdx - p < 80) {
          const closeParen = findMatchingParen(code, parenIdx);
          if (closeParen !== -1) {
            let b = closeParen + 1;
            while (b < code.length && /\s/.test(code[b])) b++;
            if (code[b] === "{") {
              out += `${code.slice(i, b)}{ __algOps++;`;
              i = b + 1;
              continue;
            }
          }
        }
      }
    }

    if (code[i] === "=" && code[i + 1] === ">") {
      let b = i + 2;
      while (b < code.length && /\s/.test(code[b])) b++;
      if (code[b] === "{") {
        out += `${code.slice(i, b)}{ __algOps++;`;
        i = b + 1;
        continue;
      }
    }

    out += code[i];
    i++;
  }

  return out;
}

/**
 * Lightly instruments loops and function invocations inside sanitized JS source
 * so QuickJS reports deterministic operation counts alongside wall-clock ms.
 */
export function instrumentJsOps(code: string): string {
  return `let __algOps = 0;\n${instrumentBlockBodies(code)}`;
}

async function runSingleQuickJsInvocation(
  cleanedCode: string,
  targetFnName: string,
  inputArgsJson: string,
  timeoutMs = 500,
  memoryLimitBytes = 32 * 1024 * 1024,
  measureTelemetry = false
): Promise<QuickJsCallOutcome> {
  const qjs = await loadQuickJS();
  const runtime = qjs.newRuntime();
  runtime.setMemoryLimit(memoryLimitBytes);
  runtime.setMaxStackSize(512 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + timeoutMs));

  const ctx = runtime.newContext();
  const start = performance.now();

  try {
    const codeToRun = measureTelemetry ? instrumentJsOps(cleanedCode) : cleanedCode;
    // Pass args safely as a JS string literal inside QuickJS so no host objects cross the boundary
    const argsLiteral = JSON.stringify(inputArgsJson);
    const harness = `
      "use strict";
      ${codeToRun}
      (function() {
        if (typeof ${targetFnName} !== "function") {
          throw new Error("Entry function '${targetFnName}' is not defined.");
        }
        const __parsedArgs = JSON.parse(${argsLiteral});
        const __argsList = Array.isArray(__parsedArgs) ? __parsedArgs : [__parsedArgs];
        const __out = ${targetFnName}.apply(null, __argsList);
        ${
          measureTelemetry
            ? `return JSON.stringify({ out: __out === undefined ? "undefined" : JSON.stringify(__out), ops: typeof __algOps === "number" ? __algOps : 0 });`
            : `return __out === undefined ? "undefined" : JSON.stringify(__out);`
        }
      })();
    `;

    const evalRes = ctx.evalCode(harness, "sandbox-entry.js");
    const durationMs = Number((performance.now() - start).toFixed(3));

    if (evalRes.error) {
      const errDump = ctx.dump(evalRes.error);
      evalRes.error.dispose();
      const errMsg =
        errDump && typeof errDump === "object" && "message" in errDump
          ? String((errDump as { message?: unknown }).message)
          : String(errDump ?? "QuickJS execution error");
      const timedOut = /interrupted/i.test(errMsg);
      return {
        ok: false,
        outputJson: "Error",
        durationMs,
        timedOut,
        error: timedOut ? `Execution exceeded ${timeoutMs}ms time limit` : errMsg,
      };
    }

    const rawOutput = ctx.dump(evalRes.value);
    evalRes.value.dispose();

    let memoryBytes: number | undefined;
    if (measureTelemetry) {
      try {
        const memUsageHandle = runtime.computeMemoryUsage();
        const memDump = ctx.dump(memUsageHandle) as { malloc_size?: number; memory_used_size?: number } | undefined;
        memUsageHandle.dispose();
        if (memDump && typeof memDump.memory_used_size === "number") {
          memoryBytes = memDump.memory_used_size;
        } else if (memDump && typeof memDump.malloc_size === "number") {
          memoryBytes = memDump.malloc_size;
        }
      } catch {
        // ignore if memory computation unavailable
      }
    }

    let outputJson = typeof rawOutput === "string" ? rawOutput : JSON.stringify(rawOutput);
    let opsCount: number | undefined;

    if (measureTelemetry && typeof rawOutput === "string") {
      try {
        const envelope = JSON.parse(rawOutput) as { out?: string; ops?: number };
        outputJson = typeof envelope.out === "string" ? envelope.out : "undefined";
        opsCount = typeof envelope.ops === "number" ? Math.max(1, envelope.ops) : 1;
      } catch {
        // fallback cleanly
      }
    }

    let parsedOutput: unknown = undefined;
    if (outputJson !== "undefined") {
      try {
        parsedOutput = JSON.parse(outputJson);
      } catch {
        parsedOutput = outputJson;
      }
    }

    return {
      ok: true,
      outputJson,
      parsedOutput,
      durationMs,
      opsCount,
      memoryBytes,
    };
  } catch (err) {
    const durationMs = Number((performance.now() - start).toFixed(3));
    return {
      ok: false,
      outputJson: "Error",
      durationMs,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    ctx.dispose();
    runtime.dispose();
  }
}

export async function executeJavaScriptTests(
  javascriptCode: string,
  entryFunctionName: string,
  testCases: TestCaseSpec[],
  options?: {
    referenceJs?: string;
    timeoutMs?: number;
    oracleTimeoutMs?: number;
  }
): Promise<TestExecutionResult[]> {
  const cleanedCode = sanitizeModuleSyntax(javascriptCode);
  const { resolved: targetFnName } = resolveEntryFunctionName(
    cleanedCode,
    entryFunctionName
  );
  const timeoutMs = options?.timeoutMs ?? 500;
  const oracleTimeoutMs = options?.oracleTimeoutMs ?? 350;

  const cleanedOracle = options?.referenceJs?.trim()
    ? sanitizeModuleSyntax(options.referenceJs)
    : "";
  const oracleFnName = cleanedOracle
    ? resolveEntryFunctionName(cleanedOracle, entryFunctionName).resolved
    : "";

  const results: TestExecutionResult[] = [];

  for (const tc of testCases.slice(0, 25)) {
    let expectedVal: unknown;
    try {
      expectedVal = JSON.parse(tc.expectedOutputJson);
    } catch {
      expectedVal = tc.expectedOutputJson;
    }

    // Validate inputArgsJson before launching sandbox
    try {
      JSON.parse(tc.inputArgsJson);
    } catch {
      results.push({
        id: tc.id,
        name: tc.name,
        category: tc.category,
        passed: false,
        actualOutputJson: "Error",
        expectedOutputJson: tc.expectedOutputJson,
        durationMs: 0,
        error: `Invalid inputArgsJson: ${tc.inputArgsJson}`,
        oracleStatus: "not_checked",
      });
      continue;
    }

    const outcome = await runSingleQuickJsInvocation(
      cleanedCode,
      targetFnName,
      tc.inputArgsJson,
      timeoutMs
    );

    let oracleStatus: OracleStatus = "not_checked";
    let oracleOutputJson: string | undefined;

    if (cleanedOracle && oracleFnName) {
      const oracleOutcome = await runSingleQuickJsInvocation(
        cleanedOracle,
        oracleFnName,
        tc.inputArgsJson,
        oracleTimeoutMs
      );
      if (oracleOutcome.ok) {
        oracleOutputJson = oracleOutcome.outputJson;
        if (outcome.ok) {
          oracleStatus = deepEqual(outcome.parsedOutput, oracleOutcome.parsedOutput)
            ? "matched"
            : "mismatch";
        } else {
          oracleStatus = "mismatch";
        }
      } else if (oracleOutcome.timedOut) {
        oracleStatus = "oracle_timeout";
      } else {
        oracleStatus = "oracle_error";
      }
    }

    if (!outcome.ok) {
      results.push({
        id: tc.id,
        name: tc.name,
        category: tc.category,
        passed: false,
        actualOutputJson: "Error",
        expectedOutputJson: tc.expectedOutputJson,
        durationMs: outcome.durationMs,
        error: outcome.error,
        oracleOutputJson,
        oracleStatus,
      });
      continue;
    }

    const specMatched = deepEqual(outcome.parsedOutput, expectedVal);
    // If oracle matched the actual output and spec output also matches, full pass.
    // If oracle ran and disagreed with actual output, mark failed even if flawed spec matched!
    const passed =
      oracleStatus === "mismatch" ? false : specMatched;

    results.push({
      id: tc.id,
      name: tc.name,
      category: tc.category,
      passed,
      actualOutputJson: outcome.outputJson,
      expectedOutputJson: tc.expectedOutputJson,
      durationMs: outcome.durationMs,
      oracleOutputJson,
      oracleStatus,
      ...(oracleStatus === "mismatch" && specMatched
        ? {
            error: `Disagreed with independent brute-force reference oracle (${oracleOutputJson}).`,
          }
        : {}),
    });
  }

  return results;
}

export function getConfiguredSandboxUrl(): string | null {
  const raw = (process.env.SANDBOX_API_URL || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

interface PistonExecResponse {
  run?: {
    stdout?: string;
    stderr?: string;
    code?: number;
    signal?: string | null;
  };
  compile?: {
    stderr?: string;
    code?: number;
  };
}

function buildPythonRunner(pythonCode: string, entryFunctionName: string, testCases: TestCaseSpec[]): string {
  const casesPayload = JSON.stringify(
    testCases.map((tc) => ({
      id: tc.id,
      inputArgsJson: tc.inputArgsJson,
    }))
  );
  const snakeName = entryFunctionName.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

  return `${pythonCode}

import json, time, inspect

def __resolve_fn():
    g = globals()
    for candidate in [${JSON.stringify(entryFunctionName)}, ${JSON.stringify(snakeName)}]:
        if candidate in g and callable(g[candidate]):
            return g[candidate]
    fns = [v for k, v in g.items() if callable(v) and not k.startswith("__") and inspect.isfunction(v) and getattr(v, "__module__", "") == __name__]
    if fns:
        return fns[-1]
    raise RuntimeError("No entry function found")

__fn = __resolve_fn()
__cases = json.loads(${JSON.stringify(casesPayload)})
__out = []
for __c in __cases:
    __t0 = time.perf_counter()
    try:
        __args = json.loads(__c["inputArgsJson"])
        if not isinstance(__args, list):
            __args = [__args]
        __res = __fn(*__args)
        __dt = round((time.perf_counter() - __t0) * 1000.0, 3)
        __out.append({"id": __c["id"], "ok": True, "outputJson": json.dumps(__res), "durationMs": __dt})
    except Exception as __e:
        __dt = round((time.perf_counter() - __t0) * 1000.0, 3)
        __out.append({"id": __c["id"], "ok": False, "error": str(__e), "durationMs": __dt})

print(json.dumps(__out))
`;
}

async function executePythonWithPiston(
  sandboxUrl: string,
  pythonCode: string,
  entryFunctionName: string,
  testCases: TestCaseSpec[]
): Promise<LanguageVerificationStatus> {
  try {
    const script = buildPythonRunner(pythonCode, entryFunctionName, testCases.slice(0, 20));
    const res = await fetch(sandboxUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: "python",
        version: "*",
        files: [{ name: "main.py", content: script }],
        run_timeout: 3000,
        run_memory_limit: 128 * 1024 * 1024,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        language: "Python",
        status: "unverified",
        sandboxEngine: "piston",
        note: `Sandbox service returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as PistonExecResponse;
    const stdout = (data.run?.stdout || "").trim();
    if (!stdout) {
      return {
        language: "Python",
        status: "failed",
        sandboxEngine: "piston",
        passedCount: 0,
        totalCount: testCases.length,
        note: (data.run?.stderr || "Python sandbox returned no output").slice(0, 200),
      };
    }

    const lines = stdout.split("\n");
    const parsed = JSON.parse(lines[lines.length - 1]) as {
      id: string;
      ok: boolean;
      outputJson?: string;
      error?: string;
      durationMs: number;
    }[];

    const results: TestExecutionResult[] = testCases.slice(0, 20).map((tc) => {
      const row = parsed.find((p) => p.id === tc.id);
      if (!row || !row.ok) {
        return {
          id: tc.id,
          name: tc.name,
          category: tc.category,
          passed: false,
          actualOutputJson: "Error",
          expectedOutputJson: tc.expectedOutputJson,
          durationMs: row?.durationMs ?? 0,
          error: row?.error ?? "Execution missing",
        };
      }
      let actualVal: unknown;
      let expectedVal: unknown;
      try {
        actualVal = JSON.parse(row.outputJson ?? "null");
      } catch {
        actualVal = row.outputJson;
      }
      try {
        expectedVal = JSON.parse(tc.expectedOutputJson);
      } catch {
        expectedVal = tc.expectedOutputJson;
      }
      const passed = deepEqual(actualVal, expectedVal);
      return {
        id: tc.id,
        name: tc.name,
        category: tc.category,
        passed,
        actualOutputJson: row.outputJson ?? "null",
        expectedOutputJson: tc.expectedOutputJson,
        durationMs: row.durationMs,
      };
    });

    const passedCount = results.filter((r) => r.passed).length;
    return {
      language: "Python",
      status: passedCount === results.length ? "verified" : "failed",
      sandboxEngine: "piston",
      passedCount,
      totalCount: results.length,
      note: `${passedCount}/${results.length} passed in Piston Python container`,
      results,
    };
  } catch (err) {
    return {
      language: "Python",
      status: "unverified",
      sandboxEngine: "piston",
      note: err instanceof Error ? err.message : "Piston execution failed",
    };
  }
}

export async function runVerificationSuite(params: {
  javascriptCode: string;
  entryFunctionName: string;
  testCases: TestCaseSpec[];
  referenceJs?: string;
  codeByLanguage?: {
    python?: string;
    typescript?: string;
    java?: string;
    cpp?: string;
    c?: string;
  };
}): Promise<{
  executionResults: TestExecutionResult[];
  languageStatuses: LanguageVerificationStatus[];
  sandboxEngine: string;
}> {
  const sandboxUrl = getConfiguredSandboxUrl();
  const executionResults = await executeJavaScriptTests(
    params.javascriptCode,
    params.entryFunctionName,
    params.testCases,
    { referenceJs: params.referenceJs }
  );

  const jsPassed = executionResults.filter((r) => r.passed).length;
  const jsTotal = executionResults.length;

  const languageStatuses: LanguageVerificationStatus[] = [
    {
      language: "JavaScript",
      status: jsTotal > 0 && jsPassed === jsTotal ? "verified" : "failed",
      sandboxEngine: "quickjs-wasm",
      passedCount: jsPassed,
      totalCount: jsTotal,
      note: `${jsPassed}/${jsTotal} passed in QuickJS WASM sandbox`,
    },
  ];

  if (sandboxUrl && params.codeByLanguage?.python) {
    languageStatuses.push(
      await executePythonWithPiston(
        sandboxUrl,
        params.codeByLanguage.python,
        params.entryFunctionName,
        params.testCases
      )
    );
  } else {
    languageStatuses.push({
      language: "Python",
      status: "unverified",
      sandboxEngine: "none",
      note: "Not executed (configure SANDBOX_API_URL Piston service to execute)",
    });
  }

  for (const langLabel of ["TypeScript", "Java", "C++", "C"]) {
    languageStatuses.push({
      language: langLabel,
      status: "unverified",
      sandboxEngine: sandboxUrl ? "piston" : "none",
      note: "Unverified (static ILR-derived code; not executed in test harness)",
    });
  }

  return {
    executionResults,
    languageStatuses,
    sandboxEngine: sandboxUrl ? "quickjs-wasm + piston" : "quickjs-wasm",
  };
}

function scaleValueForBenchmark(val: unknown, targetN: number): unknown {
  if (Array.isArray(val)) {
    if (val.length === 0) {
      return Array.from({ length: targetN }, (_, i) => i + 1);
    }
    const first = val[0];
    if (Array.isArray(first)) {
      const side = Math.max(2, Math.round(Math.sqrt(targetN)));
      const innerLen = first.length === 2 ? 2 : side;
      return Array.from({ length: side }, (_, r) =>
        first.length === 2
          ? [r * 2, r * 2 + 3]
          : Array.from({ length: innerLen }, (__, c) => ((r * 7 + c * 13) % 50) + 1)
      );
    }
    const out: unknown[] = [];
    for (let i = 0; i < targetN; i++) {
      const sample = val[i % val.length];
      if (typeof sample === "number") {
        // Deterministic spread so hash/sort algorithms exercise realistic distribution
        out.push(((i * 37 + Math.round(sample)) % Math.max(10, targetN * 2)) - Math.floor(targetN / 4));
      } else if (typeof sample === "string") {
        out.push(`${sample}_${i}`);
      } else {
        out.push(sample);
      }
    }
    return out;
  }
  if (typeof val === "string") {
    if (!val) return "a".repeat(targetN);
    let s = "";
    while (s.length < targetN) s += val;
    return s.slice(0, targetN);
  }
  return val;
}

function scaleInputArgs(baseArgs: unknown[], targetN: number): unknown[] {
  let scaledPrimary = false;
  return baseArgs.map((arg) => {
    if (!scaledPrimary && (Array.isArray(arg) || (typeof arg === "string" && arg.length >= 3))) {
      scaledPrimary = true;
      return scaleValueForBenchmark(arg, targetN);
    }
    return arg;
  });
}

export async function benchmarkJavaScriptComplexity(
  javascriptCode: string,
  entryFunctionName: string,
  sampleInputArgsJson: string
): Promise<MeasuredComplexityPoint[]> {
  const cleanedCode = sanitizeModuleSyntax(javascriptCode);
  const { resolved: targetFnName } = resolveEntryFunctionName(
    cleanedCode,
    entryFunctionName
  );

  let parsedBase: unknown;
  try {
    parsedBase = JSON.parse(sampleInputArgsJson);
  } catch {
    return [];
  }
  const baseArgs = Array.isArray(parsedBase) ? parsedBase : [parsedBase];
  const hasScalableCollection = baseArgs.some(
    (a) => Array.isArray(a) || (typeof a === "string" && a.length >= 3)
  );
  if (!hasScalableCollection) {
    return [];
  }

  const benchmarkSizes = [10, 25, 50, 100, 250, 500];
  const points: MeasuredComplexityPoint[] = [];
  const startWall = performance.now();

  for (const n of benchmarkSizes) {
    if (performance.now() - startWall > 850) break;
    const scaledArgs = scaleInputArgs(baseArgs, n);
    const outcome = await runSingleQuickJsInvocation(
      cleanedCode,
      targetFnName,
      JSON.stringify(scaledArgs),
      180,
      32 * 1024 * 1024,
      true
    );
    if (!outcome.ok) break;
    points.push({
      n,
      durationMs: outcome.durationMs,
      opsCount: outcome.opsCount,
      memoryBytes: outcome.memoryBytes,
    });
    if (outcome.durationMs > 110) break;
  }

  return points;
}

export async function findSafeScaleLimit(
  javascriptCode: string,
  entryFunctionName: string,
  sampleInputArgsJson: string
): Promise<SafeScaleLimitReport> {
  const cleanedCode = sanitizeModuleSyntax(javascriptCode);
  const { resolved: targetFnName } = resolveEntryFunctionName(
    cleanedCode,
    entryFunctionName
  );

  let parsedBase: unknown;
  try {
    parsedBase = JSON.parse(sampleInputArgsJson);
  } catch {
    return {
      maxSafeN: 0,
      peakDurationMs: 0,
      peakOpsCount: 0,
      peakMemoryBytes: 0,
      limitingFactor: "error",
      note: "Sample input JSON could not be parsed.",
    };
  }
  const baseArgs = Array.isArray(parsedBase) ? parsedBase : [parsedBase];
  const hasScalableCollection = baseArgs.some(
    (a) => Array.isArray(a) || (typeof a === "string" && a.length >= 3)
  );
  if (!hasScalableCollection) {
    return {
      maxSafeN: 1,
      peakDurationMs: 0,
      peakOpsCount: 1,
      peakMemoryBytes: 0,
      limitingFactor: "scalar_only",
      note: "Function takes scalar-only inputs; scale limit does not apply.",
    };
  }

  const ladder = [50, 100, 250, 500, 1000, 2500, 5000, 10000];
  let maxSafeN = 0;
  let peakDurationMs = 0;
  let peakOpsCount = 0;
  let peakMemoryBytes = 0;
  let limitingFactor: SafeScaleLimitReport["limitingFactor"] = "passed_max_scale";
  const startWall = performance.now();

  for (const n of ladder) {
    if (performance.now() - startWall > 1800) {
      limitingFactor = "time_limit";
      break;
    }
    const scaledArgs = scaleInputArgs(baseArgs, n);
    const outcome = await runSingleQuickJsInvocation(
      cleanedCode,
      targetFnName,
      JSON.stringify(scaledArgs),
      250,
      32 * 1024 * 1024,
      true
    );
    if (!outcome.ok) {
      limitingFactor = outcome.timedOut
        ? "time_limit"
        : /memory|oom|stack/i.test(outcome.error ?? "")
        ? "memory_limit"
        : "error";
      break;
    }
    maxSafeN = n;
    peakDurationMs = outcome.durationMs;
    peakOpsCount = outcome.opsCount ?? 0;
    peakMemoryBytes = outcome.memoryBytes ?? 0;
    if (outcome.durationMs > 200) {
      limitingFactor = "time_limit";
      break;
    }
  }

  const note =
    limitingFactor === "passed_max_scale"
      ? `Cleared n = ${maxSafeN.toLocaleString()} within 250ms / 32MB QuickJS budget (${peakDurationMs.toFixed(2)} ms).`
      : limitingFactor === "time_limit"
      ? `Safe up to n = ${maxSafeN.toLocaleString()} before hitting the 250ms QuickJS runtime ceiling.`
      : limitingFactor === "memory_limit"
      ? `Safe up to n = ${maxSafeN.toLocaleString()} before reaching the 32MB QuickJS memory limit.`
      : `Stopped at n = ${maxSafeN.toLocaleString()} due to runtime exception.`;

  return {
    maxSafeN,
    peakDurationMs,
    peakOpsCount,
    peakMemoryBytes,
    limitingFactor,
    note,
  };
}

interface GeneratedMutantSpec {
  id: string;
  mutationType: string;
  originalSnippet: string;
  mutatedSnippet: string;
  mutatedCode: string;
}

export function generateJsMutants(code: string, maxMutants = 12): GeneratedMutantSpec[] {
  const specs: GeneratedMutantSpec[] = [];
  const rules: {
    type: string;
    pattern: RegExp;
    replace: string;
  }[] = [
    { type: "Relational Boundary (< to <=)", pattern: /([A-Za-z0-9_$\])]\s*)<(\s*[A-Za-z0-9_$([])/, replace: "$1<=$2" },
    { type: "Relational Boundary (<= to <)", pattern: /([A-Za-z0-9_$\])]\s*)<=(\s*[A-Za-z0-9_$([])/, replace: "$1<$2" },
    { type: "Relational Boundary (> to >=)", pattern: /([A-Za-z0-9_$\])]\s*)>(\s*[A-Za-z0-9_$([])/, replace: "$1>=$2" },
    { type: "Equality Negation (=== to !==)", pattern: /===/, replace: "!==" },
    { type: "Equality Negation (!== to ===)", pattern: /!==/, replace: "===" },
    { type: "Arithmetic Flip (+ to -)", pattern: /([A-Za-z0-9_$\])]\s*)\+(\s*[A-Za-z0-9_$([])/, replace: "$1-$2" },
    { type: "Arithmetic Flip (- to +)", pattern: /([A-Za-z0-9_$\])]\s*)-(\s*[A-Za-z0-9_$([])/, replace: "$1+$2" },
    { type: "Logical Flip (&& to ||)", pattern: /&&/, replace: "||" },
    { type: "Boolean Return Flip (true to false)", pattern: /\breturn\s+true\b/, replace: "return false" },
    { type: "Boolean Return Flip (false to true)", pattern: /\breturn\s+false\b/, replace: "return true" },
    { type: "Loop Off-By-One (let i = 0 to 1)", pattern: /\b(let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*0\b/, replace: "$1 $2 = 1" },
    { type: "Increment Step (i++ to i += 2)", pattern: /([A-Za-z_$][A-Za-z0-9_$]*)\+\+/, replace: "$1 += 2" },
  ];

  const lines = code.split(/\r?\n/);
  for (let lineIdx = 0; lineIdx < lines.length && specs.length < maxMutants; lineIdx++) {
    const line = lines[lineIdx];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*")) continue;

    for (const rule of rules) {
      if (specs.length >= maxMutants) break;
      const match = line.match(rule.pattern);
      if (!match) continue;
      const mutatedLine = line.replace(rule.pattern, rule.replace);
      if (mutatedLine === line) continue;

      const copy = [...lines];
      copy[lineIdx] = mutatedLine;
      const mutatedCode = copy.join("\n");
      specs.push({
        id: `m_${specs.length + 1}`,
        mutationType: rule.type,
        originalSnippet: `L${lineIdx + 1}: ${trimmed.slice(0, 72)}`,
        mutatedSnippet: `L${lineIdx + 1}: ${mutatedLine.trim().slice(0, 72)}`,
        mutatedCode,
      });
    }
  }

  return specs;
}

export async function runMutationTests(
  javascriptCode: string,
  entryFunctionName: string,
  testCases: TestCaseSpec[]
): Promise<MutationTestReport> {
  const cleanedCode = sanitizeModuleSyntax(javascriptCode);
  const { resolved: targetFnName } = resolveEntryFunctionName(
    cleanedCode,
    entryFunctionName
  );
  const mutants = generateJsMutants(cleanedCode, 12);
  const evalCases = testCases.filter((tc) => tc.category !== "stress").slice(0, 10);
  const suiteCases = evalCases.length > 0 ? evalCases : testCases.slice(0, 8);

  const outcomes: MutantOutcome[] = [];

  for (const mutant of mutants) {
    let killed = false;
    let killedByTest: string | undefined;
    let mutantError: string | undefined;

    for (const tc of suiteCases) {
      let expectedVal: unknown;
      try {
        expectedVal = JSON.parse(tc.expectedOutputJson);
      } catch {
        expectedVal = tc.expectedOutputJson;
      }

      const res = await runSingleQuickJsInvocation(
        mutant.mutatedCode,
        targetFnName,
        tc.inputArgsJson,
        150,
        32 * 1024 * 1024,
        false
      );

      if (!res.ok) {
        killed = true;
        killedByTest = tc.name;
        mutantError = res.error;
        break;
      }

      if (!deepEqual(res.parsedOutput, expectedVal)) {
        killed = true;
        killedByTest = tc.name;
        break;
      }
    }

    outcomes.push({
      id: mutant.id,
      mutationType: mutant.mutationType,
      originalSnippet: mutant.originalSnippet,
      mutatedSnippet: mutant.mutatedSnippet,
      killed,
      killedByTest,
      error: mutantError,
    });
  }

  const killedCount = outcomes.filter((o) => o.killed).length;
  const totalMutants = outcomes.length;
  const survivedCount = totalMutants - killedCount;
  const mutationScorePct =
    totalMutants > 0 ? Math.round((killedCount / totalMutants) * 100) : 100;

  return {
    totalMutants,
    killedCount,
    survivedCount,
    mutationScorePct,
    mutants: outcomes,
  };
}

export async function executeInvariantChecks(
  javascriptCode: string,
  entryFunctionName: string,
  testCases: TestCaseSpec[],
  invariants: { id: string; label: string; predicateJs: string }[]
): Promise<InvariantExecutionOutcome[]> {
  const cleanedCode = sanitizeModuleSyntax(javascriptCode);
  const { resolved: targetFnName } = resolveEntryFunctionName(
    cleanedCode,
    entryFunctionName
  );
  const suiteCases = testCases.slice(0, 12);
  const outcomes: InvariantExecutionOutcome[] = [];

  for (const inv of invariants.slice(0, 12)) {
    let passed = true;
    let checkedCount = 0;
    let failingTestName: string | undefined;
    let errMsg: string | undefined;

    for (const tc of suiteCases) {
      const qjs = await loadQuickJS();
      const runtime = qjs.newRuntime();
      runtime.setMemoryLimit(32 * 1024 * 1024);
      runtime.setMaxStackSize(512 * 1024);
      runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 250));
      const ctx = runtime.newContext();

      try {
        const argsLiteral = JSON.stringify(tc.inputArgsJson);
        const harness = `
          "use strict";
          ${cleanedCode}
          (function() {
            const __args = JSON.parse(${argsLiteral});
            const __argsList = Array.isArray(__args) ? __args : [__args];
            const __snapshotBefore = JSON.stringify(__argsList);
            const __output = ${targetFnName}.apply(null, __argsList);
            const __predFn = (${inv.predicateJs});
            if (typeof __predFn !== "function") {
              throw new Error("Invariant predicate must be a function (args, output, argsBeforeJson, argsAfterJson) => boolean");
            }
            const __ok = Boolean(__predFn(__argsList, __output, __snapshotBefore, JSON.stringify(__argsList)));
            return __ok;
          })();
        `;
        const evalRes = ctx.evalCode(harness, "invariant-check.js");
        checkedCount++;

        if (evalRes.error) {
          const dump = ctx.dump(evalRes.error);
          evalRes.error.dispose();
          passed = false;
          failingTestName = tc.name;
          errMsg =
            dump && typeof dump === "object" && "message" in dump
              ? String((dump as { message?: unknown }).message)
              : String(dump ?? "Invariant error");
          break;
        }

        const boolVal = Boolean(ctx.dump(evalRes.value));
        evalRes.value.dispose();
        if (!boolVal) {
          passed = false;
          failingTestName = tc.name;
          break;
        }
      } catch (err) {
        passed = false;
        failingTestName = tc.name;
        errMsg = err instanceof Error ? err.message : String(err);
        break;
      } finally {
        ctx.dispose();
        runtime.dispose();
      }
    }

    outcomes.push({
      id: inv.id,
      label: inv.label,
      predicateJs: inv.predicateJs,
      passed,
      checkedCount,
      failingTestName,
      error: errMsg,
    });
  }

  return outcomes;
}

const TRACE_RESERVED_WORDS = new Set([
  "function", "return", "let", "const", "var", "for", "while", "do", "if", "else",
  "switch", "case", "default", "break", "continue", "true", "false", "null",
  "undefined", "typeof", "new", "in", "of", "try", "catch", "finally", "throw",
  "Math", "Array", "Map", "Set", "Object", "JSON", "Number", "String", "Boolean",
]);

function extractTrackedIdentifiers(code: string): string[] {
  const found = new Set<string>();
  // Function parameter lists
  for (const m of code.matchAll(/function\s+[A-Za-z_$][A-Za-z0-9_$]*\s*\(([^)]*)\)/g)) {
    const params = m[1].split(",");
    for (const p of params) {
      const cleaned = p.replace(/=.*$/, "").replace(/[^A-Za-z0-9_$]/g, "").trim();
      if (cleaned && !TRACE_RESERVED_WORDS.has(cleaned)) found.add(cleaned);
    }
  }
  // let/const/var scalar declarations and destructured names
  for (const m of code.matchAll(/\b(?:let|const|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
    if (!TRACE_RESERVED_WORDS.has(m[1])) found.add(m[1]);
  }
  for (const m of code.matchAll(/\b(?:let|const|var)\s*[\[{]([^\]{}]+)[\]}]/g)) {
    for (const part of m[1].split(",")) {
      const cleaned = part.replace(/=.*$/, "").trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(cleaned) && !TRACE_RESERVED_WORDS.has(cleaned)) {
        found.add(cleaned);
      }
    }
  }
  return Array.from(found).slice(0, 16);
}

function buildSnapshotExpr(vars: string[], extraReturnExpr?: string): string {
  const grabs = vars
    .map((v) => `try{if(typeof ${v}!=="undefined")__s.${v}=__fmt(${v});}catch(_){}`)
    .join("");
  const retPart = extraReturnExpr ? `__s["return"]=__fmt(${extraReturnExpr});` : "";
  return `(()=>{const __s={};${grabs}${retPart}return __s;})()`;
}

function instrumentCodeForTrace(cleanedCode: string): string {
  const tracked = extractTrackedIdentifiers(cleanedCode);
  const snapExpr = buildSnapshotExpr(tracked);
  const lines = cleanedCode.split(/\r?\n/);
  const outLines: string[] = [];
  let braceDepth = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    const raw = lines[idx];
    const trimmed = raw.trim();

    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
      outLines.push(raw);
      continue;
    }

    const openBraces = (raw.match(/\{/g) ?? []).length;
    const closeBraces = (raw.match(/\}/g) ?? []).length;
    const prevDepth = braceDepth;
    braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);

    const summaryLit = JSON.stringify(trimmed.slice(0, 80));

    // Single-line simple return inside function body
    const retMatch = raw.match(/^(\s*)return\s+([^;]+);\s*$/);
    if (retMatch && prevDepth >= 1 && !retMatch[2].includes("{") && !retMatch[2].includes("}")) {
      const retSnap = buildSnapshotExpr(tracked, "__trRet");
      outLines.push(
        `${retMatch[1]}{ const __trRet = (${retMatch[2]}); __trace(${lineNo}, "return", ${summaryLit}, ${retSnap}); return __trRet; }`
      );
      continue;
    }

    // Function entry header ending in '{'
    if (
      prevDepth === 0 &&
      /^(?:async\s+)?function\s+[A-Za-z_$][A-Za-z0-9_$]*\s*\([^)]*\)\s*\{\s*$/.test(trimmed)
    ) {
      outLines.push(`${raw} __trace(${lineNo}, "call", ${summaryLit}, ${snapExpr});`);
      continue;
    }

    // Loop header ending in '{'
    if (
      prevDepth >= 1 &&
      (/^(?:for|while)\s*\(.*\)\s*\{\s*$/.test(trimmed) || trimmed === "do {")
    ) {
      outLines.push(`${raw} __trace(${lineNo}, "loop", ${summaryLit}, ${snapExpr});`);
      continue;
    }

    // Branch header ending in '{'
    if (
      prevDepth >= 1 &&
      /^(?:\}?\s*else\s+if\s*\(.*\)\s*\{\s*$|if\s*\(.*\)\s*\{\s*$|\}?\s*else\s*\{\s*$)/.test(trimmed)
    ) {
      outLines.push(`${raw} __trace(${lineNo}, "branch", ${summaryLit}, ${snapExpr});`);
      continue;
    }

    // Regular single-line statement inside body
    const isSingleLineStmt =
      prevDepth >= 1 &&
      trimmed.endsWith(";") &&
      !trimmed.startsWith("for") &&
      !trimmed.startsWith("while") &&
      !trimmed.startsWith("if") &&
      !trimmed.startsWith("else") &&
      !trimmed.startsWith("return") &&
      !trimmed.startsWith("break") &&
      !trimmed.startsWith("continue") &&
      !trimmed.startsWith("throw") &&
      openBraces === closeBraces &&
      (trimmed.match(/;/g) ?? []).length === 1;

    if (isSingleLineStmt) {
      outLines.push(`${raw} __trace(${lineNo}, "step", ${summaryLit}, ${snapExpr});`);
      continue;
    }

    outLines.push(raw);
  }

  return outLines.join("\n");
}

export async function traceJavaScriptExecution(params: {
  javascriptCode: string;
  entryFunctionName: string;
  inputArgsJson: string;
  testName?: string;
  testId?: string;
}): Promise<ExecutionTraceResult> {
  const cleanedCode = sanitizeModuleSyntax(params.javascriptCode);
  const { resolved: targetFnName } = resolveEntryFunctionName(
    cleanedCode,
    params.entryFunctionName
  );
  const instrumented = instrumentCodeForTrace(cleanedCode);

  const qjs = await loadQuickJS();
  const runtime = qjs.newRuntime();
  runtime.setMemoryLimit(32 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 400));
  const ctx = runtime.newContext();

  const runHarness = (codeBody: string, captureSteps: boolean): string => {
    const argsLiteral = JSON.stringify(params.inputArgsJson);
    return `
      "use strict";
      const __traceSteps = [];
      let __traceTruncated = false;
      function __fmt(val) {
        if (val === undefined) return "undefined";
        if (val === null || typeof val === "number" || typeof val === "boolean") return String(val);
        if (typeof val === "string") return val.length > 40 ? JSON.stringify(val.slice(0, 37) + "...") : JSON.stringify(val);
        try {
          if (val instanceof Map) return "Map(" + JSON.stringify(Array.from(val.entries()).slice(0, 8)) + ")";
          if (val instanceof Set) return "Set(" + JSON.stringify(Array.from(val.values()).slice(0, 10)) + ")";
          const s = JSON.stringify(val);
          return s && s.length > 84 ? s.slice(0, 81) + "..." : (s || String(val));
        } catch (_) {
          return "[Object]";
        }
      }
      function __trace(lineNumber, event, summary, variables) {
        if (__traceSteps.length >= 220) {
          __traceTruncated = true;
          return;
        }
        __traceSteps.push({
          stepIndex: __traceSteps.length,
          lineNumber,
          event,
          summary,
          variables: variables || {},
        });
      }
      ${codeBody}
      (function() {
        if (typeof ${targetFnName} !== "function") {
          throw new Error("Entry function '${targetFnName}' is not defined.");
        }
        const __parsedArgs = JSON.parse(${argsLiteral});
        const __argsList = Array.isArray(__parsedArgs) ? __parsedArgs : [__parsedArgs];
        ${
          !captureSteps
            ? `__trace(1, "call", "Invoke ${targetFnName}", { args: __fmt(__argsList) });`
            : ""
        }
        const __out = ${targetFnName}.apply(null, __argsList);
        ${
          !captureSteps
            ? `__trace(1, "return", "Return value", { return: __fmt(__out) });`
            : ""
        }
        const __outJson = __out === undefined ? "undefined" : JSON.stringify(__out);
        return JSON.stringify({
          outputJson: __outJson,
          truncated: __traceTruncated,
          steps: __traceSteps,
        });
      })();
    `;
  };

  try {
    let evalRes = ctx.evalCode(runHarness(instrumented, true), "trace-instrumented.js");
    if (evalRes.error) {
      evalRes.error.dispose();
      // Fallback cleanly to un-instrumented execution trace if custom code had unusual syntax
      evalRes = ctx.evalCode(runHarness(cleanedCode, false), "trace-fallback.js");
    }

    if (evalRes.error) {
      const errDump = ctx.dump(evalRes.error);
      evalRes.error.dispose();
      const errMsg =
        errDump && typeof errDump === "object" && "message" in errDump
          ? String((errDump as { message?: unknown }).message)
          : String(errDump ?? "Trace execution error");
      return {
        testId: params.testId,
        testName: params.testName || "Selected Test",
        entryFunctionName: targetFnName,
        inputArgsJson: params.inputArgsJson,
        outputJson: "Error",
        error: /interrupted/i.test(errMsg)
          ? "Trace exceeded 400ms execution limit"
          : errMsg,
        truncated: false,
        steps: [],
      };
    }

    const raw = ctx.dump(evalRes.value);
    evalRes.value.dispose();
    const parsed = JSON.parse(String(raw)) as {
      outputJson: string;
      truncated: boolean;
      steps: ExecutionTraceStep[];
    };

    return {
      testId: params.testId,
      testName: params.testName || "Selected Test",
      entryFunctionName: targetFnName,
      inputArgsJson: params.inputArgsJson,
      outputJson: parsed.outputJson,
      truncated: Boolean(parsed.truncated),
      steps: parsed.steps ?? [],
    };
  } finally {
    ctx.dispose();
    runtime.dispose();
  }
}

function createMulberryPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateFuzzArgsFromSeeds(
  seedArrays: unknown[][],
  iteration: number,
  rand: () => number
): unknown[] {
  const firstSeed = seedArrays[0] ?? [];
  const randInt = (min: number, max: number) =>
    Math.floor(rand() * (max - min + 1)) + min;

  const generated: unknown[] = [];

  for (let argIdx = 0; argIdx < firstSeed.length; argIdx++) {
    const samples = seedArrays
      .map((arr) => arr[argIdx])
      .filter((v) => v !== undefined);
    const sample = samples[iteration % Math.max(1, samples.length)] ?? firstSeed[argIdx];

    if (Array.isArray(sample)) {
      const firstElem = sample.find((e) => e !== undefined) ?? 0;

      // Interval list [[start, end], ...]
      if (
        Array.isArray(firstElem) &&
        firstElem.length === 2 &&
        typeof firstElem[0] === "number" &&
        typeof firstElem[1] === "number"
      ) {
        const len = iteration === 0 ? 0 : randInt(1, 10);
        const intervals: [number, number][] = [];
        for (let i = 0; i < len; i++) {
          const s = randInt(-10, 25);
          const e = s + randInt(0, 12);
          intervals.push([s, e]);
        }
        generated.push(intervals);
      } else if (Array.isArray(firstElem)) {
        // 2D numeric matrix
        const rows = randInt(1, 5);
        const cols = randInt(1, 5);
        const flatNums = samples
          .flat(2)
          .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
        const minV = flatNums.length > 0 && Math.min(...flatNums) < 0 ? -10 : 0;
        const maxV = flatNums.length > 0 ? Math.max(10, Math.min(50, Math.max(...flatNums))) : 10;
        generated.push(
          Array.from({ length: rows }, () =>
            Array.from({ length: cols }, () => randInt(minV, maxV))
          )
        );
      } else if (typeof firstElem === "string") {
        const len = iteration === 0 ? 0 : randInt(1, 10);
        const pool = samples
          .flat()
          .filter((s): s is string => typeof s === "string");
        generated.push(
          Array.from({ length: len }, () =>
            pool.length > 0 && rand() < 0.7
              ? pool[randInt(0, pool.length - 1)]
              : String.fromCharCode(97 + randInt(0, 5))
          )
        );
      } else {
        // 1D numeric array: include empty, single, sorted, duplicate, and negative variations
        const nums = samples
          .flat()
          .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
        const hasNeg = nums.some((n) => n < 0);
        const minV = hasNeg ? -20 : 0;
        const maxV = Math.max(15, Math.min(40, nums.length > 0 ? Math.max(...nums) : 20));
        const len = iteration === 0 ? 0 : iteration === 1 ? 1 : randInt(2, 16);
        const arr = Array.from({ length: len }, () => randInt(minV, maxV));
        if (iteration % 5 === 0) arr.sort((a, b) => a - b);
        generated.push(arr);
      }
    } else if (typeof sample === "string") {
      // Infer alphabet from seed strings (e.g., brackets, digits, lowercase)
      const seedChars = Array.from(
        new Set(
          samples
            .filter((s): s is string => typeof s === "string")
            .join("")
            .split("")
        )
      );
      const alphabet =
        seedChars.length >= 2 ? seedChars.join("") : "abcdxyz";
      const len = iteration === 0 ? 0 : randInt(1, 14);
      let str = "";
      for (let i = 0; i < len; i++) {
        str += alphabet[randInt(0, alphabet.length - 1)];
      }
      generated.push(str);
    } else if (typeof sample === "number") {
      const prevArray = generated.find((g) => Array.isArray(g)) as number[] | undefined;
      if (prevArray && prevArray.length >= 2 && rand() < 0.55) {
        const a = prevArray[randInt(0, prevArray.length - 1)];
        const b = prevArray[randInt(0, prevArray.length - 1)];
        generated.push(rand() < 0.5 ? a + b : randInt(1, Math.max(1, prevArray.length)));
      } else {
        const numSamples = samples.filter(
          (n): n is number => typeof n === "number" && Number.isFinite(n)
        );
        const minV = numSamples.some((n) => n < 0) ? -25 : 0;
        const maxV = Math.max(25, ...numSamples.map((n) => Math.min(50, Math.abs(n))));
        generated.push(randInt(minV, maxV));
      }
    } else if (typeof sample === "boolean") {
      generated.push(rand() < 0.5);
    } else {
      generated.push(sample);
    }
  }

  return generated;
}

export async function fuzzAgainstOracle(params: {
  javascriptCode: string;
  referenceJs: string;
  entryFunctionName: string;
  seedCases: TestCaseSpec[];
  iterations?: number;
}): Promise<DifferentialFuzzReport> {
  const iterations = Math.min(200, Math.max(10, params.iterations ?? 100));
  const cleanedCand = sanitizeModuleSyntax(params.javascriptCode);
  const cleanedOracle = sanitizeModuleSyntax(params.referenceJs);

  const { resolved: candFn } = resolveEntryFunctionName(
    cleanedCand,
    params.entryFunctionName
  );
  const { resolved: oracleFn } = resolveEntryFunctionName(
    cleanedOracle,
    params.entryFunctionName
  );

  const seedArrays: unknown[][] = [];
  for (const tc of params.seedCases) {
    if (tc.category === "stress") continue;
    try {
      const parsed = JSON.parse(tc.inputArgsJson);
      seedArrays.push(Array.isArray(parsed) ? parsed : [parsed]);
    } catch {
      // skip invalid
    }
  }
  if (seedArrays.length === 0) {
    return {
      totalRuns: 0,
      passedRuns: 0,
      failedRuns: 0,
      elapsedMs: 0,
      counterexamples: [],
      note: "No valid JSON seed inputs available for differential fuzzing.",
    };
  }

  const rand = createMulberryPrng(0x9e3779b9);
  const fuzzInputs: string[] = [];
  for (let i = 0; i < iterations; i++) {
    fuzzInputs.push(JSON.stringify(generateFuzzArgsFromSeeds(seedArrays, i, rand)));
  }

  const qjs = await loadQuickJS();
  const candRt = qjs.newRuntime();
  candRt.setMemoryLimit(32 * 1024 * 1024);
  candRt.setMaxStackSize(512 * 1024);
  candRt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 1200));
  const candCtx = candRt.newContext();

  const oracleRt = qjs.newRuntime();
  oracleRt.setMemoryLimit(32 * 1024 * 1024);
  oracleRt.setMaxStackSize(512 * 1024);
  oracleRt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 1200));
  const oracleCtx = oracleRt.newContext();

  const startWall = performance.now();

  const evalBatch = (
    ctx: ReturnType<QuickJSWASMModule["newContext"]>,
    code: string,
    fnName: string
  ): Array<{ ok: boolean; outJson: string; err?: string }> => {
    const batchHarness = `
      "use strict";
      ${code}
      (function() {
        if (typeof ${fnName} !== "function") {
          throw new Error("Entry function '${fnName}' is not defined.");
        }
        const __inputs = ${JSON.stringify(fuzzInputs)};
        const __results = [];
        for (let __k = 0; __k < __inputs.length; __k++) {
          try {
            const __args = JSON.parse(__inputs[__k]);
            const __val = ${fnName}.apply(null, Array.isArray(__args) ? __args : [__args]);
            __results.push({ ok: true, outJson: __val === undefined ? "undefined" : JSON.stringify(__val) });
          } catch (e) {
            __results.push({ ok: false, outJson: "Error", err: e && e.message ? String(e.message) : String(e) });
          }
        }
        return JSON.stringify(__results);
      })();
    `;
    const res = ctx.evalCode(batchHarness, "fuzz-batch.js");
    if (res.error) {
      const dump = ctx.dump(res.error);
      res.error.dispose();
      const msg =
        dump && typeof dump === "object" && "message" in dump
          ? String((dump as { message?: unknown }).message)
          : String(dump ?? "Fuzz runtime error");
      return fuzzInputs.map(() => ({ ok: false, outJson: "Error", err: msg }));
    }
    const raw = ctx.dump(res.value);
    res.value.dispose();
    return JSON.parse(String(raw)) as Array<{ ok: boolean; outJson: string; err?: string }>;
  };

  try {
    const candResults = evalBatch(candCtx, cleanedCand, candFn);
    const oracleResults = evalBatch(oracleCtx, cleanedOracle, oracleFn);

    let passedRuns = 0;
    const counterexamples: FuzzCounterexample[] = [];

    for (let i = 0; i < fuzzInputs.length; i++) {
      const c = candResults[i];
      const o = oracleResults[i];
      if (!c || !o) continue;

      if (!c.ok && !o.ok) {
        // Both threw on invalid generated edge input -> consistent behavior
        passedRuns++;
        continue;
      }

      let cParsed: unknown = c.outJson;
      let oParsed: unknown = o.outJson;
      try {
        cParsed = c.ok && c.outJson !== "undefined" ? JSON.parse(c.outJson) : c.outJson;
      } catch {
        // keep string
      }
      try {
        oParsed = o.ok && o.outJson !== "undefined" ? JSON.parse(o.outJson) : o.outJson;
      } catch {
        // keep string
      }

      if (c.ok && o.ok && deepEqual(cParsed, oParsed)) {
        passedRuns++;
      } else if (o.ok && counterexamples.length < 5) {
        counterexamples.push({
          iteration: i + 1,
          inputArgsJson: fuzzInputs[i],
          candidateOutputJson: c.outJson,
          oracleOutputJson: o.outJson,
          error: c.err,
        });
      }
    }

    const totalRuns = fuzzInputs.length;
    const failedRuns = totalRuns - passedRuns;
    const elapsedMs = Number((performance.now() - startWall).toFixed(2));

    return {
      totalRuns,
      passedRuns,
      failedRuns,
      elapsedMs,
      counterexamples,
      note:
        failedRuns === 0
          ? `${passedRuns}/${totalRuns} randomized inputs matched the independent brute-force oracle in ${elapsedMs}ms.`
          : `Discovered ${failedRuns} counterexample(s) across ${totalRuns} randomized inputs in ${elapsedMs}ms.`,
    };
  } finally {
    candCtx.dispose();
    candRt.dispose();
    oracleCtx.dispose();
    oracleRt.dispose();
  }
}

