import type {
  CodeGenerationLayer,
  TestCaseSpec,
  TestExecutionResult,
} from "../types/engine";

export type TestFrameworkId = "jest-js" | "jest-ts" | "pytest";

export interface GenerateSuiteOptions {
  framework: TestFrameworkId;
  entryFunctionName: string;
  testCases: TestCaseSpec[];
  executionResults?: TestExecutionResult[];
  code: Pick<CodeGenerationLayer, "javascript" | "typescript" | "python">;
  selfContained?: boolean;
  includeOracleComments?: boolean;
}

export interface GeneratedTestSuite {
  framework: TestFrameworkId;
  languageLabel: string;
  fileName: string;
  runCommand: string;
  sourceCode: string;
  testCount: number;
}

function toSafeSlug(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "case";
}

function toCamelIdentifier(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_$]/g, "");
  return cleaned || "solve";
}

function toSnakeCase(name: string): string {
  return (
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/[^A-Za-z0-9_]+/g, "_")
      .toLowerCase()
      .replace(/^_+|_+$/g, "") || "solve"
  );
}

function escapeJsString(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}

function parseJsonSafe(raw: string): { ok: boolean; value: unknown } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, value: raw };
  }
}

export function extractPythonFunctionName(
  pythonCode: string,
  entryFunctionName: string
): string {
  const snakeCandidate = entryFunctionName.replace(
    /[A-Z]/g,
    (m) => `_${m.toLowerCase()}`
  );
  const matches = [...pythonCode.matchAll(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm)].map(
    (m) => m[1]
  );

  if (matches.includes(entryFunctionName)) return entryFunctionName;
  if (matches.includes(snakeCandidate)) return snakeCandidate;
  const nonHelper = matches.filter(
    (m) => !/^(?:helper|dfs|bfs|swap|_)/i.test(m)
  );
  if (nonHelper.length > 0) return nonHelper[nonHelper.length - 1];
  return snakeCandidate || "solve";
}

export function extractJsFunctionName(
  jsCode: string,
  entryFunctionName: string
): string {
  const matches = [
    ...jsCode.matchAll(
      /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/gm
    ),
  ].map((m) => m[1]);

  if (matches.includes(entryFunctionName)) return entryFunctionName;
  const caseMatch = matches.find(
    (m) => m.toLowerCase() === entryFunctionName.toLowerCase()
  );
  if (caseMatch) return caseMatch;
  const nonHelper = matches.filter(
    (m) => !/^(?:helper|dfs|bfs|swap|cmp|compare)$/i.test(m)
  );
  if (nonHelper.length > 0) return nonHelper[nonHelper.length - 1];
  return entryFunctionName || "solve";
}

export function toPythonLiteral(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") {
    if (Number.isNaN(value)) return 'float("nan")';
    if (!Number.isFinite(value)) {
      return value > 0 ? 'float("inf")' : 'float("-inf")';
    }
    return String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => toPythonLiteral(item)).join(", ")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).map(
      ([k, v]) => `${JSON.stringify(k)}: ${toPythonLiteral(v)}`
    );
    return `{${entries.join(", ")}}`;
  }
  return "None";
}

function hasNonIntegerFloat(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isFinite(value) && !Number.isInteger(value);
  }
  if (Array.isArray(value)) {
    return value.some(hasNonIntegerFloat);
  }
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some(
      hasNonIntegerFloat
    );
  }
  return false;
}

function resolveExpectedJsonForTest(
  tc: TestCaseSpec,
  result?: TestExecutionResult
): { expectedJson: string; provenanceComment: string } {
  if (result?.oracleStatus === "matched" && result.oracleOutputJson) {
    return {
      expectedJson: tc.expectedOutputJson,
      provenanceComment: "Cross-checked with independent brute-force oracle in QuickJS",
    };
  }
  if (result?.oracleStatus === "mismatch" && result.oracleOutputJson) {
    return {
      expectedJson: result.oracleOutputJson,
      provenanceComment: `Oracle output differs from initial spec (${tc.expectedOutputJson}); using independent oracle`,
    };
  }
  if (result?.oracleStatus === "oracle_timeout") {
    return {
      expectedJson: tc.expectedOutputJson,
      provenanceComment: "Oracle timed out on stress size; spec expectation retained",
    };
  }
  return {
    expectedJson: tc.expectedOutputJson,
    provenanceComment: "Model-generated test expectation",
  };
}

export function generateJestTestSuite(
  options: GenerateSuiteOptions
): GeneratedTestSuite {
  const isTs = options.framework === "jest-ts";
  const sourceRef = isTs ? options.code.typescript : options.code.javascript;
  const fnName = extractJsFunctionName(sourceRef, options.entryFunctionName);
  const selfContained = options.selfContained ?? true;
  const includeComments = options.includeOracleComments ?? true;
  const ext = isTs ? "ts" : "js";
  const fileName = `${fnName}.test.${ext}`;

  const headerLines: string[] = [
    `// Generated by AlgoSynth Workbench (${isTs ? "Jest + TypeScript" : "Jest + JavaScript"})`,
    `// Run: npx jest ${fileName}`,
    "",
  ];

  if (selfContained) {
    const cleaned = sourceRef
      .replace(/^\s*export\s+default\s+/gm, "")
      .replace(/^\s*export\s+/gm, "");
    headerLines.push(cleaned.trim(), "");
  } else {
    headerLines.push(`import { ${fnName} } from "./${fnName}";`, "");
  }

  const testBlocks: string[] = [
    `describe("${escapeJsString(fnName)} — Oracle & Specification Suite", () => {`,
  ];

  options.testCases.forEach((tc, idx) => {
    const execResult = options.executionResults?.find((r) => r.id === tc.id);
    const { expectedJson, provenanceComment } = resolveExpectedJsonForTest(
      tc,
      execResult
    );

    const parsedArgs = parseJsonSafe(tc.inputArgsJson);
    const argsArray = Array.isArray(parsedArgs.value)
      ? parsedArgs.value
      : [parsedArgs.value];
    const formattedArgs = argsArray.map((a) => JSON.stringify(a)).join(", ");

    const parsedExpected = parseJsonSafe(expectedJson);
    const expectedLiteral = parsedExpected.ok
      ? JSON.stringify(parsedExpected.value)
      : JSON.stringify(expectedJson);

    const assertion =
      typeof parsedExpected.value === "number" &&
      !Number.isInteger(parsedExpected.value)
        ? `expect(actual).toBeCloseTo(${expectedLiteral}, 5);`
        : parsedExpected.value === null ||
          typeof parsedExpected.value === "boolean" ||
          typeof parsedExpected.value === "number" ||
          typeof parsedExpected.value === "string"
        ? `expect(actual).toBe(${expectedLiteral});`
        : `expect(actual).toEqual(${expectedLiteral});`;

    const commentLine = includeComments
      ? `    // ${tc.explanation ? `${tc.explanation} · ` : ""}${provenanceComment}\n`
      : "";

    testBlocks.push(
      `  test("[${tc.category}] ${idx + 1}. ${escapeJsString(tc.name)}", () => {\n${commentLine}    const actual = ${fnName}(${formattedArgs});\n    ${assertion}\n  });`
    );
  });

  testBlocks.push("});", "");

  return {
    framework: options.framework,
    languageLabel: isTs ? "Jest (TypeScript)" : "Jest (JavaScript)",
    fileName,
    runCommand: `npx jest ${fileName}`,
    sourceCode: [...headerLines, ...testBlocks].join("\n"),
    testCount: options.testCases.length,
  };
}

export function generatePyTestSuite(
  options: GenerateSuiteOptions
): GeneratedTestSuite {
  const pyCode = options.code.python;
  const fnName = extractPythonFunctionName(pyCode, options.entryFunctionName);
  const selfContained = options.selfContained ?? true;
  const includeComments = options.includeOracleComments ?? true;
  const fileName = `test_${fnName}.py`;

  const lines: string[] = [
    `# Generated by AlgoSynth Workbench (PyTest)`,
    `# Run: pytest ${fileName}`,
    "import pytest",
    "",
  ];

  if (selfContained) {
    lines.push(pyCode.trim(), "");
  } else {
    lines.push(`from ${fnName} import ${fnName}`, "");
  }

  options.testCases.forEach((tc, idx) => {
    const execResult = options.executionResults?.find((r) => r.id === tc.id);
    const { expectedJson, provenanceComment } = resolveExpectedJsonForTest(
      tc,
      execResult
    );

    const parsedArgs = parseJsonSafe(tc.inputArgsJson);
    const argsArray = Array.isArray(parsedArgs.value)
      ? parsedArgs.value
      : [parsedArgs.value];
    const pyArgs = toPythonLiteral(argsArray);

    const parsedExpected = parseJsonSafe(expectedJson);
    const pyExpected = toPythonLiteral(parsedExpected.value);
    const useApprox = hasNonIntegerFloat(parsedExpected.value);

    const slug = toSafeSlug(tc.name);
    lines.push(`def test_${idx + 1}_${tc.category}_${slug}():`);
    if (includeComments) {
      lines.push(
        `    """[${tc.category}] ${tc.name}${
          tc.explanation ? ` — ${tc.explanation}` : ""
        } (${provenanceComment})"""`
      );
    }
    lines.push(`    args = ${pyArgs}`);
    lines.push(`    actual = ${fnName}(*args)`);
    if (useApprox) {
      lines.push(`    assert actual == pytest.approx(${pyExpected}, rel=1e-6)`);
    } else {
      lines.push(`    assert actual == ${pyExpected}`);
    }
    lines.push("");
  });

  return {
    framework: "pytest",
    languageLabel: "PyTest (Python)",
    fileName,
    runCommand: `pytest ${fileName}`,
    sourceCode: lines.join("\n"),
    testCount: options.testCases.length,
  };
}

export function generateUnitTestSuite(
  options: GenerateSuiteOptions
): GeneratedTestSuite {
  if (options.framework === "pytest") {
    return generatePyTestSuite(options);
  }
  return generateJestTestSuite(options);
}

export function generateGitHubCiWorkflow(entryFunctionName: string): string {
  const safeName = toCamelIdentifier(entryFunctionName);
  const pyTestFile = `tests/test_${toSnakeCase(safeName)}.py`;
  const jsTestFile = `tests/${safeName}.test.js`;

  return `name: AlgoSynth Verification CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  verify-tests:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout bundle
        uses: actions/checkout@v4

      - name: Set up Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Run Jest (JavaScript) suite
        run: npx --yes jest ${jsTestFile}

      - name: Set up Python 3.12
        uses: actions/setup-python@v5
        with:
          python-version: '3.12'

      - name: Install and run PyTest
        run: |
          python -m pip install --upgrade pip pytest
          pytest ${pyTestFile}
`;
}

