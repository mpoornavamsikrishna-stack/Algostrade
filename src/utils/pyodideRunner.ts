import type {
  LanguageVerificationStatus,
  TestCaseSpec,
  TestExecutionResult,
} from "../types/engine";
import { extractPythonFunctionName } from "./testSuiteGenerator";

interface PyodideInterface {
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (key: string, val: unknown) => void;
    delete: (key: string) => void;
  };
}

const PYODIDE_INDEX_URL = "https://cdn.jsdelivr.net/pyodide/v0.27.4/full/";
const PYODIDE_MODULE_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;

let pyodideInstancePromise: Promise<PyodideInterface> | null = null;

export function deepEqualClient(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "number" && typeof b === "number") {
    if (a === 0 && b === 0) return true;
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
    return Math.abs(a - b) < 1e-6;
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqualClient(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (
      !deepEqualClient(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k]
      )
    ) {
      return false;
    }
  }
  return true;
}

async function getPyodideRuntime(): Promise<PyodideInterface> {
  if (!pyodideInstancePromise) {
    pyodideInstancePromise = (async () => {
      const mod = (await import(
        /* @vite-ignore */ PYODIDE_MODULE_URL
      )) as {
        loadPyodide: (opts: { indexURL: string }) => Promise<PyodideInterface>;
      };
      return mod.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
    })().catch((err) => {
      pyodideInstancePromise = null;
      throw err;
    });
  }
  return pyodideInstancePromise;
}

export async function runPythonWasmTests(params: {
  pythonCode: string;
  entryFunctionName: string;
  testCases: TestCaseSpec[];
  onProgress?: (message: string) => void;
}): Promise<LanguageVerificationStatus> {
  try {
    params.onProgress?.("Loading Pyodide CPython WASM runtime...");
    const pyodide = await getPyodideRuntime();
    const pyFnName = extractPythonFunctionName(
      params.pythonCode,
      params.entryFunctionName
    );

    params.onProgress?.(
      `Executing ${params.testCases.length} test cases in CPython WASM (${pyFnName})...`
    );

    const payloadJson = JSON.stringify(
      params.testCases.map((tc) => ({
        id: tc.id,
        name: tc.name,
        category: tc.category,
        inputArgsJson: tc.inputArgsJson,
        expectedOutputJson: tc.expectedOutputJson,
      }))
    );

    pyodide.globals.set("__algosynth_py_src", params.pythonCode);
    pyodide.globals.set("__algosynth_fn_name", pyFnName);
    pyodide.globals.set("__algosynth_cases_json", payloadJson);

    const runnerScript = `
import json, time

def __algosynth_run():
    ns = {}
    exec(compile(__algosynth_py_src, "algosynth_solution.py", "exec"), ns, ns)
    fn = ns.get(__algosynth_fn_name)
    if not callable(fn):
        raise RuntimeError(f"Function '{__algosynth_fn_name}' was not defined.")
    cases = json.loads(__algosynth_cases_json)
    out = []
    for c in cases:
        t0 = time.perf_counter()
        try:
            args = json.loads(c["inputArgsJson"])
            if not isinstance(args, list):
                args = [args]
            val = fn(*args)
            if isinstance(val, tuple):
                val = list(val)
            dt = round((time.perf_counter() - t0) * 1000.0, 3)
            out.append({
                "id": c["id"],
                "name": c["name"],
                "category": c["category"],
                "outputJson": json.dumps(val),
                "durationMs": dt,
                "error": None,
            })
        except Exception as exc:
            dt = round((time.perf_counter() - t0) * 1000.0, 3)
            out.append({
                "id": c["id"],
                "name": c["name"],
                "category": c["category"],
                "outputJson": "Error",
                "durationMs": dt,
                "error": str(exc),
            })
    return json.dumps(out)

__algosynth_run()
`;

    const rawResult = String(await pyodide.runPythonAsync(runnerScript));
    const parsedRows = JSON.parse(rawResult) as Array<{
      id: string;
      name: string;
      category: string;
      outputJson: string;
      durationMs: number;
      error: string | null;
    }>;

    const results: TestExecutionResult[] = parsedRows.map((row) => {
      const spec = params.testCases.find((tc) => tc.id === row.id);
      const expectedJson = spec?.expectedOutputJson ?? "null";
      if (row.error) {
        return {
          id: row.id,
          name: row.name,
          category: row.category,
          passed: false,
          actualOutputJson: "Error",
          expectedOutputJson: expectedJson,
          durationMs: row.durationMs,
          error: row.error,
        };
      }
      let actualVal: unknown = row.outputJson;
      let expectedVal: unknown = expectedJson;
      try {
        actualVal = JSON.parse(row.outputJson);
      } catch {
        // keep string
      }
      try {
        expectedVal = JSON.parse(expectedJson);
      } catch {
        // keep string
      }
      const passed = deepEqualClient(actualVal, expectedVal);
      return {
        id: row.id,
        name: row.name,
        category: row.category,
        passed,
        actualOutputJson: row.outputJson,
        expectedOutputJson: expectedJson,
        durationMs: row.durationMs,
      };
    });

    const passedCount = results.filter((r) => r.passed).length;
    return {
      language: "Python",
      status: passedCount === results.length ? "verified" : "failed",
      sandboxEngine: "pyodide-wasm",
      passedCount,
      totalCount: results.length,
      note: `${passedCount}/${results.length} passed in browser Pyodide CPython WASM`,
      results,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Unable to load Pyodide WASM in browser.";
    return {
      language: "Python",
      status: "unverified",
      sandboxEngine: "pyodide-wasm",
      note: `Pyodide WASM unavailable (${msg}). Use exported PyTest suite or configure Piston.`,
    };
  } finally {
    try {
      const py = pyodideInstancePromise ? await pyodideInstancePromise : null;
      py?.globals.delete("__algosynth_py_src");
      py?.globals.delete("__algosynth_fn_name");
      py?.globals.delete("__algosynth_cases_json");
    } catch {
      // ignore cleanup error
    }
  }
}
