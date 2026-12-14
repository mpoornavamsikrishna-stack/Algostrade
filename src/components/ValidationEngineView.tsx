import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FlaskConical,
  GitCompare,
  GraduationCap,
  Pin,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
} from "lucide-react";
import { CodeBlock } from "./CodeBlock";
import { DataStructureVisualizer } from "./DataStructureVisualizer";
import { ExecutionTraceViewer } from "./ExecutionTraceViewer";
import type {
  ExecutionTraceResult,
  FuzzCounterexample,
  InvariantExecutionOutcome,
  SynthesisResult,
  TestCaseSpec,
  TestExecutionResult,
} from "../types/engine";
import {
  generateGitHubCiWorkflow,
  generateUnitTestSuite,
  type TestFrameworkId,
} from "../utils/testSuiteGenerator";

interface ValidationEngineViewProps {
  result: SynthesisResult;
  isRunningTests: boolean;
  isRepairing: boolean;
  isRunningMutation: boolean;
  isVerifyingInvariants: boolean;
  isGeneratingAdversarial: boolean;
  isContractDiffing: boolean;
  isTracing: boolean;
  activeTrace: ExecutionTraceResult | null;
  isFuzzing: boolean;
  isRunningPythonWasm: boolean;
  pythonWasmStatusText: string | null;
  invariantOutcomes?: InvariantExecutionOutcome[];
  pinnedBaseline: SynthesisResult | null;
  onUpdateJsCode: (code: string) => void;
  onRunTests: (testCases: TestCaseSpec[], jsCode: string) => Promise<void>;
  onRepairTests: (testCases: TestCaseSpec[], jsCode: string) => Promise<void>;
  onTraceTest: (tc: TestCaseSpec) => Promise<void>;
  onCloseTrace: () => void;
  onRunFuzz: (iterations?: number) => Promise<void>;
  onAddCounterexample: (cx: FuzzCounterexample) => void;
  onRunPythonWasm: () => Promise<void>;
  onGenerateAdversarialTest: (scenario: string) => Promise<void>;
  onVerifyInvariants: (
    testCases: TestCaseSpec[],
    jsCode: string,
    invariants: { id: string; label: string; predicateJs: string }[]
  ) => Promise<void>;
  onRunMutationTests: (
    testCases: TestCaseSpec[],
    jsCode: string
  ) => Promise<void>;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  onRunContractDiff: (updatedConstraint: string) => Promise<void>;
  onGradePracticeSolution: (
    practiceJsCode: string,
    testCases: TestCaseSpec[]
  ) => Promise<TestExecutionResult[]>;
}

type ValidationTabId = "matrix" | "mutation_diff" | "practice" | "generator";
type CategoryFilter = "all" | "nominal" | "boundary" | "edge" | "stress";

interface EditableInvariant {
  id: string;
  label: string;
  predicateJs: string;
}

function buildDefaultInvariants(result: SynthesisResult): EditableInvariant[] {
  const list: EditableInvariant[] = [
    {
      id: "inv_defined",
      label: "Output is always defined and JSON-serializable",
      predicateJs: "(_args, output) => output !== undefined",
    },
    {
      id: "inv_pure",
      label: "Pure execution: input arguments are never mutated in place",
      predicateJs:
        "(_args, _output, argsBeforeJson, argsAfterJson) => argsBeforeJson === argsAfterJson",
    },
  ];

  // Infer structural output invariant if all nominal/boundary test expectations agree
  const parsedOutputs: unknown[] = [];
  for (const tc of result.validation.testCases.slice(0, 8)) {
    try {
      parsedOutputs.push(JSON.parse(tc.expectedOutputJson));
    } catch {
      // skip
    }
  }

  if (parsedOutputs.length > 0 && parsedOutputs.every((v) => Array.isArray(v))) {
    list.push({
      id: "inv_array_return",
      label: "Return value strictly satisfies array output contract",
      predicateJs: "(_args, output) => Array.isArray(output)",
    });
  } else if (
    parsedOutputs.length > 0 &&
    parsedOutputs.every((v) => typeof v === "number" && Number.isFinite(v))
  ) {
    list.push({
      id: "inv_finite_num",
      label: "Return value is always a finite number (never NaN or Infinity)",
      predicateJs:
        '(_args, output) => typeof output === "number" && Number.isFinite(output)',
    });
  } else if (
    parsedOutputs.length > 0 &&
    parsedOutputs.every((v) => typeof v === "boolean")
  ) {
    list.push({
      id: "inv_bool",
      label: "Return value strictly adheres to boolean output type",
      predicateJs: '(_args, output) => typeof output === "boolean"',
    });
  }

  return list;
}

function buildPracticeSkeleton(result: SynthesisResult): string {
  const params = result.ilr.parameters.map((p) => p.name).join(", ");
  return `function ${result.validation.entryFunctionName}(${params}) {\n  // Implement your solution below without peeking at reference code.\n  // Click "Grade My Solution" to run it in QuickJS against the independent oracle.\n  \n}\n`;
}

export function ValidationEngineView({
  result,
  isRunningTests,
  isRepairing,
  isRunningMutation,
  isVerifyingInvariants,
  isGeneratingAdversarial,
  isContractDiffing,
  isTracing,
  activeTrace,
  isFuzzing,
  isRunningPythonWasm,
  pythonWasmStatusText,
  invariantOutcomes,
  pinnedBaseline,
  onUpdateJsCode,
  onRunTests,
  onRepairTests,
  onTraceTest,
  onCloseTrace,
  onRunFuzz,
  onAddCounterexample,
  onRunPythonWasm,
  onGenerateAdversarialTest,
  onVerifyInvariants,
  onRunMutationTests,
  onPinBaseline,
  onClearBaseline,
  onRunContractDiff,
  onGradePracticeSolution,
}: ValidationEngineViewProps) {
  const { validation, code } = result;
  const [activeTab, setActiveTab] = useState<ValidationTabId>("matrix");
  const [testCases, setTestCases] = useState<TestCaseSpec[]>(
    validation.testCases
  );

  // Sync local editable test cases whenever parent validation testCases update
  useEffect(() => {
    setTestCases(validation.testCases);
  }, [validation.testCases]);

  // Custom test case builder
  const [newName, setNewName] = useState("");
  const [newArgs, setNewArgs] = useState("[]");
  const [newExpected, setNewExpected] = useState("null");
  const [customCaseError, setCustomCaseError] = useState<string | null>(null);

  // Inspector & code toggles
  const [inspectedTestId, setInspectedTestId] = useState<string | null>(null);
  const [showSandboxCode, setShowSandboxCode] = useState(false);
  const [showReferenceOracle, setShowReferenceOracle] = useState(false);

  // Plain-English Adversarial Test Generator
  const [adversarialScenario, setAdversarialScenario] = useState("");

  // Executable Invariant Verifier
  const [invariants, setInvariants] = useState<EditableInvariant[]>(() =>
    buildDefaultInvariants(result)
  );
  const [newInvLabel, setNewInvLabel] = useState("");
  const [newInvPredicate, setNewInvPredicate] = useState(
    "(_args, output) => output !== null"
  );

  useEffect(() => {
    setInvariants(buildDefaultInvariants(result));
    setInspectedTestId(null);
  }, [result.id]);

  // Contract Diff state
  const [diffConstraintInput, setDiffConstraintInput] = useState(
    "Input size up to 1,000,000 items; optimize for strict O(1) auxiliary memory"
  );

  // Socratic Grader state
  const [practiceCode, setPracticeCode] = useState(() =>
    buildPracticeSkeleton(result)
  );
  const [practiceResults, setPracticeResults] = useState<
    TestExecutionResult[] | null
  >(null);
  const [isGradingPractice, setIsGradingPractice] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);

  useEffect(() => {
    setPracticeCode(buildPracticeSkeleton(result));
    setPracticeResults(null);
    setPracticeError(null);
  }, [result.id]);

  // Unit Test Generator state
  const [framework, setFramework] = useState<TestFrameworkId>("jest-js");
  const [selfContained, setSelfContained] = useState<boolean>(true);
  const [includeOracleComments, setIncludeOracleComments] =
    useState<boolean>(true);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [showCiWorkflow, setShowCiWorkflow] = useState(false);
  const [copiedCi, setCopiedCi] = useState(false);

  const results = validation.executionResults ?? [];
  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = results.length;
  const hasFailures = results.some((r) => !r.passed);
  const totalRuntimeMs = results.reduce((acc, r) => acc + r.durationMs, 0);
  const oracleMatches = results.filter(
    (r) => r.oracleStatus === "matched"
  ).length;
  const oracleChecked = results.filter(
    (r) => r.oracleStatus === "matched" || r.oracleStatus === "mismatch"
  ).length;

  const languageStatuses = validation.languageStatuses ?? [];
  const pythonStatus = languageStatuses.find(
    (s) => s.language.toLowerCase() === "python"
  );
  const unverifiedLangs = languageStatuses
    .filter((s) => s.status === "unverified")
    .map((s) => s.language);

  const filteredCases = useMemo(() => {
    if (categoryFilter === "all") return testCases;
    return testCases.filter((tc) => tc.category === categoryFilter);
  }, [testCases, categoryFilter]);

  const generatedSuite = useMemo(
    () =>
      generateUnitTestSuite({
        framework,
        entryFunctionName: validation.entryFunctionName,
        testCases: filteredCases,
        executionResults: results,
        code,
        selfContained,
        includeOracleComments,
      }),
    [
      framework,
      validation.entryFunctionName,
      filteredCases,
      results,
      code,
      selfContained,
      includeOracleComments,
    ]
  );

  const ciWorkflowYaml = useMemo(
    () => generateGitHubCiWorkflow(validation.entryFunctionName),
    [validation.entryFunctionName]
  );

  const inspectedTest = testCases.find((tc) => tc.id === inspectedTestId);
  const inspectedResult = results.find((r) => r.id === inspectedTestId);

  const handleAddCase = () => {
    setCustomCaseError(null);
    if (!newName.trim()) {
      setCustomCaseError("Enter a descriptive test case name.");
      return;
    }

    let parsedArgs: unknown;
    try {
      parsedArgs = JSON.parse(newArgs.trim() || "[]");
    } catch {
      setCustomCaseError(
        "Arguments JSON is invalid. Expected a JSON array like [[2, 7, 11], 9]."
      );
      return;
    }

    if (!Array.isArray(parsedArgs)) {
      setCustomCaseError(
        "Arguments must be a JSON array wrapping the function parameters, e.g. [[1, 2], 3]."
      );
      return;
    }

    try {
      JSON.parse(newExpected.trim() || "null");
    } catch {
      setCustomCaseError(
        'Expected Output JSON is invalid. Wrap strings in double quotes (e.g. "ok").'
      );
      return;
    }

    const added: TestCaseSpec = {
      id: `custom_${Date.now().toString(36)}`,
      name: newName.trim(),
      category: "edge",
      inputArgsJson: JSON.stringify(parsedArgs),
      expectedOutputJson: newExpected.trim() || "null",
      explanation: "User-defined custom test case",
    };
    const next = [...testCases, added];
    setTestCases(next);
    setNewName("");
    void onRunTests(next, code.javascript);
  };

  const handleRemoveCase = (id: string) => {
    const next = testCases.filter((t) => t.id !== id);
    setTestCases(next);
    if (inspectedTestId === id) {
      setInspectedTestId(null);
    }
  };

  const handleAddCustomInvariant = () => {
    if (!newInvLabel.trim() || !newInvPredicate.trim()) return;
    setInvariants((prev) => [
      ...prev,
      {
        id: `inv_${Date.now().toString(36)}`,
        label: newInvLabel.trim(),
        predicateJs: newInvPredicate.trim(),
      },
    ]);
    setNewInvLabel("");
  };

  const handleGradeClick = async () => {
    setIsGradingPractice(true);
    setPracticeError(null);
    try {
      const graded = await onGradePracticeSolution(practiceCode, testCases);
      setPracticeResults(graded);
    } catch (err) {
      setPracticeError(
        err instanceof Error ? err.message : "Could not grade practice code."
      );
    } finally {
      setIsGradingPractice(false);
    }
  };

  const handleDownloadGeneratedSuite = () => {
    const blob = new Blob([generatedSuite.sourceCode], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = generatedSuite.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyCi = async () => {
    try {
      await navigator.clipboard.writeText(ciWorkflowYaml);
      setCopiedCi(true);
      setTimeout(() => setCopiedCi(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const mutationReport = validation.mutationReport;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Layer 07 · Testing and Validation Engine
          </p>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
            Correctness, Mutation Testing, Practice &amp; Export
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Executes{" "}
            <span className="font-mono text-slate-800">
              {validation.entryFunctionName}
            </span>{" "}
            inside QuickJS WebAssembly against an independent brute-force oracle, runs mutation analysis, checks invariants, and exports Jest or PyTest suites.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeTab === "matrix" && (
            <>
              {validation.referenceJs && (
                <>
                  <button
                    type="button"
                    disabled={isFuzzing || isRunningTests || testCases.length === 0}
                    onClick={() => void onRunFuzz(100)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>
                      {isFuzzing ? "Fuzzing (100)..." : "Fuzz 100 Random Inputs"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReferenceOracle((v) => !v)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {showReferenceOracle
                      ? "Hide Oracle JS"
                      : "View Reference Oracle"}
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={isRunningPythonWasm || testCases.length === 0}
                onClick={() => void onRunPythonWasm()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                <span>
                  {isRunningPythonWasm
                    ? "Running Python..."
                    : "Verify Python (WASM)"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowSandboxCode((v) => !v)}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {showSandboxCode ? "Hide Sandbox Code" : "Edit JS Code"}
              </button>
              {hasFailures && (
                <button
                  type="button"
                  disabled={isRepairing || isRunningTests}
                  onClick={() => onRepairTests(testCases, code.javascript)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>
                    {isRepairing ? "Repairing..." : "Repair Implementation"}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={isRunningTests || isRepairing}
                onClick={() => onRunTests(testCases, code.javascript)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isRunningTests ? "Executing..." : "Run Validation"}</span>
              </button>
            </>
          )}

          {activeTab === "mutation_diff" && (
            <button
              type="button"
              disabled={isRunningMutation || testCases.length === 0}
              onClick={() => onRunMutationTests(testCases, code.javascript)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                {isRunningMutation ? "Running Mutants..." : "Run Mutation Suite"}
              </span>
            </button>
          )}

          {activeTab === "generator" && (
            <button
              type="button"
              onClick={handleDownloadGeneratedSuite}
              disabled={generatedSuite.testCount === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export {generatedSuite.fileName}</span>
            </button>
          )}
        </div>
      </div>

      {/* Validation Sub-Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Validation workspace tabs"
        className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "matrix"}
          onClick={() => setActiveTab("matrix")}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === "matrix"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
          <span>Live Test Matrix ({testCases.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "mutation_diff"}
          onClick={() => setActiveTab("mutation_diff")}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === "mutation_diff"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <GitCompare className="w-3.5 h-3.5" />
          <span>Mutation &amp; Diff</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "practice"}
          onClick={() => setActiveTab("practice")}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === "practice"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>Socratic Grader</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "generator"}
          onClick={() => setActiveTab("generator")}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === "generator"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <FileCode2 className="w-3.5 h-3.5" />
          <span>Jest / PyTest Export</span>
        </button>
      </div>

      {/* TAB 1: LIVE TEST MATRIX, VISUAL INSPECTOR, ADVERSARIAL GENERATOR & INVARIANTS */}
      {activeTab === "matrix" && (
        <div role="tabpanel" className="space-y-8">
          {/* Explicit Confidence & Provenance Banner */}
          <div
            className={`rounded-lg border px-4 py-3 text-xs leading-relaxed flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
              totalCount > 0 && passedCount === totalCount
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                : "border-amber-200 bg-amber-50/70 text-amber-950"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Confidence summary:</strong> {passedCount}/{totalCount}{" "}
                JavaScript tests passed in QuickJS WASM
                {pythonStatus && pythonStatus.status !== "unverified"
                  ? ` · Python ${pythonStatus.passedCount ?? 0}/${pythonStatus.totalCount ?? totalCount} (${pythonStatus.sandboxEngine})`
                  : ""}
                {validation.oracleSource === "independent_reference_and_spec"
                  ? ` · ${oracleMatches}/${oracleChecked || totalCount} cross-checked against independent brute-force reference oracle`
                  : " · tests are model-generated"}
                {unverifiedLangs.length > 0 &&
                  ` · ${unverifiedLangs.join(", ")} not executed (unverified)`}
                .
                {validation.repairAttempts ? (
                  <span className="block mt-1 text-slate-700">
                    Automated repair ran ({validation.repairAttempts} pass):{" "}
                    {validation.repairSummary}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">
                JavaScript Verification Outcome
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                {totalCount > 0 && passedCount === totalCount ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                )}
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                  {passedCount} / {totalCount} Passed
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">
                Cumulative QuickJS Runtime
              </div>
              <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {totalRuntimeMs.toFixed(3)} ms
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">
                Entry Function
              </div>
              <div className="mt-1.5 text-xl font-semibold font-mono text-slate-900 truncate">
                {validation.entryFunctionName}()
              </div>
            </div>
          </div>

          {/* Independent Brute-Force Oracle Code */}
          {showReferenceOracle && validation.referenceJs && (
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Independent Brute-Force Reference Oracle (Read-only)
                </h3>
                <span className="text-xs text-slate-500">
                  Generated separately from the problem specification
                </span>
              </div>
              <pre className="rounded-md bg-slate-900 p-3.5 text-xs font-mono text-slate-100 overflow-x-auto leading-6">
                {validation.referenceJs}
              </pre>
            </section>
          )}

          {/* Optional Editable JS Sandbox */}
          {showSandboxCode && (
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  QuickJS Sandbox JavaScript Source
                </h3>
                <span className="text-xs text-slate-500">
                  Edit implementation and click Run Validation or Repair
                </span>
              </div>
              <textarea
                rows={10}
                value={code.javascript}
                onChange={(e) => onUpdateJsCode(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-900 p-3.5 text-xs font-mono text-slate-100 leading-6 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </section>
          )}

          {/* Test Suite Table */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Executed Test Matrix ({testCases.length})
              </h3>
              <span className="text-xs text-slate-500">
                Click Inspect on any row to visualize arrays, matrices, intervals, or graphs
              </span>
            </div>
            <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Test Case</th>
                    <th className="py-2.5 px-4">Inputs (JSON Args)</th>
                    <th className="py-2.5 px-4">Expected</th>
                    <th className="py-2.5 px-4">Actual</th>
                    <th className="py-2.5 px-4">Oracle</th>
                    <th className="py-2.5 px-4 text-right">Time</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {testCases.map((tc) => {
                    const res = results.find((r) => r.id === tc.id);
                    const isInspecting = inspectedTestId === tc.id;
                    return (
                      <tr
                        key={tc.id}
                        className={`align-top transition-colors ${
                          isInspecting ? "bg-blue-50/40" : "hover:bg-slate-50/70"
                        }`}
                      >
                        <td className="py-3 px-4 min-w-[170px]">
                          <div className="font-medium text-slate-900 text-xs">
                            {tc.name}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 capitalize">
                            {tc.category} · {tc.explanation}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-800 max-w-[180px] break-all">
                          {tc.inputArgsJson}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-800 max-w-[140px] break-all">
                          {tc.expectedOutputJson}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-800 max-w-[160px] break-all">
                          {res ? (
                            res.error ? (
                              <span className="text-red-600">{res.error}</span>
                            ) : (
                              res.actualOutputJson
                            )
                          ) : (
                            <span className="text-slate-400">Not run</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                          {res?.oracleStatus === "matched" ? (
                            <span className="text-emerald-700">Matched</span>
                          ) : res?.oracleStatus === "mismatch" ? (
                            <span className="text-red-600">
                              Diff ({res.oracleOutputJson})
                            </span>
                          ) : res?.oracleStatus === "oracle_timeout" ? (
                            <span className="text-slate-400">Stress timeout</span>
                          ) : res?.oracleStatus === "oracle_error" ? (
                            <span className="text-slate-400">Oracle error</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-slate-600 whitespace-nowrap">
                          {res ? `${res.durationMs.toFixed(3)} ms` : "—"}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {res ? (
                            res.passed ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Passed</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                                <AlertCircle className="w-3.5 h-3.5" />
                                <span>Failed</span>
                              </span>
                            )
                          ) : (
                            <span className="text-xs text-slate-500">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isTracing}
                              aria-label={`Trace ${tc.name}`}
                              onClick={() => void onTraceTest(tc)}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border transition-colors cursor-pointer disabled:opacity-50 ${
                                activeTrace?.testId === tc.id ||
                                activeTrace?.testName === tc.name
                                  ? "border-slate-900 bg-slate-900 text-white"
                                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <Activity className="w-3 h-3" />
                              <span>Trace</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Inspect ${tc.name}`}
                              onClick={() =>
                                setInspectedTestId((prev) =>
                                  prev === tc.id ? null : tc.id
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
                                isInspecting
                                  ? "border-blue-600 bg-blue-600 text-white"
                                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <Eye className="w-3 h-3" />
                              <span>{isInspecting ? "Hide" : "Inspect"}</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${tc.name}`}
                              onClick={() => handleRemoveCase(tc.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Visual Step-Through Execution Trace Scrubber */}
          {activeTrace && (
            <ExecutionTraceViewer
              trace={activeTrace}
              javascriptCode={code.javascript}
              ilr={result.ilr}
              onClose={onCloseTrace}
            />
          )}

          {/* Auto-Detected Data Structure Visual Inspector */}
          {inspectedTest && (
            <DataStructureVisualizer
              testName={inspectedTest.name}
              inputArgsJson={inspectedTest.inputArgsJson}
              expectedOutputJson={inspectedTest.expectedOutputJson}
              actualOutputJson={inspectedResult?.actualOutputJson}
            />
          )}

          {/* Differential Fuzzing Report */}
          {validation.fuzzReport && (
            <section
              aria-label="Differential Fuzzing Report"
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Differential Fuzzing Report (Optimized JS vs Reference Oracle)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {validation.fuzzReport.note}
                  </p>
                </div>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    validation.fuzzReport.failedRuns === 0
                      ? "text-emerald-700"
                      : "text-red-600"
                  }`}
                >
                  {validation.fuzzReport.passedRuns}/{validation.fuzzReport.totalRuns}{" "}
                  matched · {validation.fuzzReport.elapsedMs} ms
                </span>
              </div>

              {validation.fuzzReport.counterexamples.length > 0 && (
                <div className="border border-red-200 rounded-md overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-red-200 bg-red-50/70 font-semibold text-red-900">
                        <th className="py-2 px-3">Run #</th>
                        <th className="py-2 px-3">Generated Inputs</th>
                        <th className="py-2 px-3">Optimized Output</th>
                        <th className="py-2 px-3">Oracle Output</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-red-100">
                      {validation.fuzzReport.counterexamples.map((cx) => (
                        <tr key={cx.iteration} className="align-top">
                          <td className="py-2 px-3 font-mono text-slate-600">
                            #{cx.iteration}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-800 max-w-[220px] break-all">
                            {cx.inputArgsJson}
                          </td>
                          <td className="py-2 px-3 font-mono text-red-700 max-w-[160px] break-all">
                            {cx.error ? cx.error : cx.candidateOutputJson}
                          </td>
                          <td className="py-2 px-3 font-mono text-emerald-700 max-w-[160px] break-all">
                            {cx.oracleOutputJson}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onAddCounterexample(cx)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add Counterexample to Tests</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Browser Python WASM (Pyodide) Live Results */}
          {(isRunningPythonWasm ||
            (pythonStatus &&
              (pythonStatus.results?.length || pythonStatus.status === "unverified" && pythonStatus.sandboxEngine === "pyodide-wasm"))) && (
            <section
              aria-label="Browser Python WASM Verification"
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Python Verification (Browser Pyodide CPython WASM)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {isRunningPythonWasm
                      ? pythonWasmStatusText || "Running CPython WASM in browser..."
                      : pythonStatus?.note}
                  </p>
                </div>
                {pythonStatus?.totalCount !== undefined && (
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      pythonStatus.status === "verified"
                        ? "text-emerald-700"
                        : "text-red-600"
                    }`}
                  >
                    {pythonStatus.passedCount}/{pythonStatus.totalCount} Passed
                  </span>
                )}
              </div>

              {pythonStatus?.results && pythonStatus.results.length > 0 && (
                <div className="border border-slate-200 rounded-md overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <th className="py-2 px-3">Test Case</th>
                        <th className="py-2 px-3">Expected</th>
                        <th className="py-2 px-3">Python Output</th>
                        <th className="py-2 px-3 text-right">Time</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pythonStatus.results.map((pr) => (
                        <tr key={pr.id} className="align-top">
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {pr.name}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-700 max-w-[160px] break-all">
                            {pr.expectedOutputJson}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-800 max-w-[180px] break-all">
                            {pr.error ? (
                              <span className="text-red-600">{pr.error}</span>
                            ) : (
                              pr.actualOutputJson
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono text-right tabular-nums text-slate-600">
                            {pr.durationMs.toFixed(3)} ms
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {pr.passed ? (
                              <span className="font-semibold text-emerald-700">
                                Passed
                              </span>
                            ) : (
                              <span className="font-semibold text-red-600">
                                Failed
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Plain-English Adversarial Test Generator & Custom JSON Builder */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Plain-English Adversarial Test Generator
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Describe a tricky scenario in plain English; the engine synthesizes JSON inputs and verifies expectations with the reference oracle.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={adversarialScenario}
                  onChange={(e) => setAdversarialScenario(e.target.value)}
                  placeholder="e.g., Duplicate negative integers summing to zero"
                  className="flex-1 h-9 rounded-md border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={
                    isGeneratingAdversarial ||
                    isRunningTests ||
                    adversarialScenario.trim().length < 3
                  }
                  onClick={async () => {
                    const scenario = adversarialScenario.trim();
                    await onGenerateAdversarialTest(scenario);
                    setAdversarialScenario("");
                  }}
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isGeneratingAdversarial ? "Synthesizing..." : "Generate & Run"}
                  </span>
                </button>
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Add Custom JSON Test Case
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Name
                  </label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      setCustomCaseError(null);
                    }}
                    placeholder="Negative pair"
                    className="w-full h-9 rounded-md border border-slate-300 px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Args Array JSON
                  </label>
                  <input
                    type="text"
                    value={newArgs}
                    onChange={(e) => {
                      setNewArgs(e.target.value);
                      setCustomCaseError(null);
                    }}
                    placeholder="[[-3, 3], 0]"
                    className="w-full h-9 rounded-md border border-slate-300 px-2.5 text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Expected JSON
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newExpected}
                      onChange={(e) => {
                        setNewExpected(e.target.value);
                        setCustomCaseError(null);
                      }}
                      placeholder="[0, 1]"
                      className="w-full h-9 rounded-md border border-slate-300 px-2.5 text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isRunningTests}
                      onClick={handleAddCase}
                      className="h-9 inline-flex items-center justify-center gap-1 px-3 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
              </div>
              {customCaseError && (
                <p role="alert" className="text-xs text-red-600 font-medium">
                  {customCaseError}
                </p>
              )}
            </section>
          </div>

          {/* Executable Property-Based Invariant Verifier */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Executable Invariant Verifier (QuickJS)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Evaluates JavaScript property predicates{" "}
                  <span className="font-mono text-slate-700">
                    (args, output, argsBeforeJson, argsAfterJson) =&gt; boolean
                  </span>{" "}
                  against every test execution.
                </p>
              </div>
              <button
                type="button"
                disabled={isVerifyingInvariants || invariants.length === 0}
                onClick={() =>
                  onVerifyInvariants(testCases, code.javascript, invariants)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {isVerifyingInvariants
                    ? "Checking Invariants..."
                    : "Verify Invariants in QuickJS"}
                </span>
              </button>
            </div>

            <div className="space-y-2.5">
              {invariants.map((inv) => {
                const outcome = invariantOutcomes?.find((o) => o.id === inv.id);
                return (
                  <div
                    key={inv.id}
                    className="rounded-md border border-slate-200 bg-slate-50/70 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-xs font-semibold text-slate-900">
                        {inv.label}
                      </div>
                      <input
                        type="text"
                        aria-label={`Predicate for ${inv.label}`}
                        value={inv.predicateJs}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setInvariants((prev) =>
                            prev.map((item) =>
                              item.id === inv.id
                                ? { ...item, predicateJs: nextVal }
                                : item
                            )
                          );
                        }}
                        className="w-full h-8 rounded border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {outcome ? (
                        outcome.passed ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 font-mono">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Passed ({outcome.checkedCount} cases)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>
                              Failed on {outcome.failingTestName ?? "case"}
                              {outcome.error ? `: ${outcome.error}` : ""}
                            </span>
                          </span>
                        )
                      ) : (
                        <span className="text-xs text-slate-400">Not executed</span>
                      )}
                      {invariants.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Delete invariant ${inv.label}`}
                          onClick={() =>
                            setInvariants((prev) =>
                              prev.filter((item) => item.id !== inv.id)
                            )
                          }
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <input
                type="text"
                value={newInvLabel}
                onChange={(e) => setNewInvLabel(e.target.value)}
                placeholder="Custom invariant description..."
                className="sm:col-span-5 h-8 rounded-md border border-slate-300 px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="text"
                value={newInvPredicate}
                onChange={(e) => setNewInvPredicate(e.target.value)}
                placeholder="(args, output) => output !== null"
                className="sm:col-span-5 h-8 rounded-md border border-slate-300 px-2.5 text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={!newInvLabel.trim() || !newInvPredicate.trim()}
                onClick={handleAddCustomInvariant}
                className="sm:col-span-2 h-8 inline-flex items-center justify-center gap-1 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Check</span>
              </button>
            </div>
          </section>

          {/* Performance & Declarative Invariants */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Performance &amp; Scaling Evaluation
              </h3>
              <p className="text-sm text-slate-700 leading-relaxed">
                {validation.performanceNotes}
              </p>
            </section>

            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Synthesized Invariant Specifications
              </h3>
              <ul className="divide-y divide-slate-100 text-sm text-slate-700">
                {validation.invariantChecks.map((check, i) => (
                  <li
                    key={i}
                    className="py-2 first:pt-0 last:pb-0 leading-relaxed"
                  >
                    {check}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: MUTATION TESTING & CONSTRAINT-CHANGE CONTRACT DIFF */}
      {activeTab === "mutation_diff" && (
        <div role="tabpanel" className="space-y-8">
          {/* Mutation Testing Section */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Test Suite Strength · Mutation Testing (QuickJS)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Injects up to 12 realistic operators and boundary faults (e.g.,{" "}
                  <span className="font-mono">&lt; → &lt;=</span>,{" "}
                  <span className="font-mono">=== → !==</span>, off-by-one loops) to verify whether your tests catch subtle bugs.
                </p>
              </div>
              <button
                type="button"
                disabled={isRunningMutation || testCases.length === 0}
                onClick={() => onRunMutationTests(testCases, code.javascript)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>
                  {isRunningMutation ? "Mutating Code..." : "Run Mutation Suite"}
                </span>
              </button>
            </div>

            {mutationReport ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="text-xs text-slate-500">Mutation Score</div>
                    <div
                      className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                        mutationReport.mutationScorePct >= 80
                          ? "text-emerald-700"
                          : "text-amber-700"
                      }`}
                    >
                      {mutationReport.mutationScorePct}%
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="text-xs text-slate-500">Killed Mutants</div>
                    <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700">
                      {mutationReport.killedCount}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="text-xs text-slate-500">Survived Mutants</div>
                    <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-amber-700">
                      {mutationReport.survivedCount}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="text-xs text-slate-500">Total Generated</div>
                    <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                      {mutationReport.totalMutants}
                    </div>
                  </div>
                </div>

                {mutationReport.mutants.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No eligible mutation points were matched in this implementation.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-md overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                          <th className="py-2 px-3">Mutation Operator</th>
                          <th className="py-2 px-3">Original Line</th>
                          <th className="py-2 px-3">Mutated Line</th>
                          <th className="py-2 px-3">Outcome</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {mutationReport.mutants.map((m) => (
                          <tr key={m.id} className="align-top hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                              {m.mutationType}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600 max-w-[220px] break-all">
                              {m.originalSnippet}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-800 max-w-[220px] break-all">
                              {m.mutatedSnippet}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {m.killed ? (
                                <span className="font-semibold text-emerald-700">
                                  Killed ({m.killedByTest})
                                </span>
                              ) : (
                                <span className="font-semibold text-amber-700">
                                  Survived — add edge test
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                Click &quot;Run Mutation Suite&quot; to test how resilient your current test matrix is against synthetic logic mutations inside QuickJS.
              </div>
            )}
          </section>

          {/* Constraint-Change Contract Diffing */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Constraint-Change Contract Diffing
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Pin the current synthesis as a baseline, apply a new resource or scale constraint, and inspect algorithm, Big-O, and code shifts side by side.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {pinnedBaseline && (
                  <button
                    type="button"
                    onClick={onClearBaseline}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded-md cursor-pointer"
                  >
                    Clear Baseline
                  </button>
                )}
                <button
                  type="button"
                  onClick={onPinBaseline}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>
                    {pinnedBaseline?.id === result.id
                      ? "Baseline Pinned"
                      : "Pin Current as Baseline"}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={diffConstraintInput}
                onChange={(e) => setDiffConstraintInput(e.target.value)}
                placeholder="Enter new scale/memory constraint to compare..."
                className="flex-1 h-9 rounded-md border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={isContractDiffing || !diffConstraintInput.trim()}
                onClick={() => onRunContractDiff(diffConstraintInput)}
                className="h-9 inline-flex items-center justify-center gap-1.5 px-4 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>
                  {isContractDiffing
                    ? "Synthesizing Diff..."
                    : "Re-Synthesize & Compare"}
                </span>
              </button>
            </div>

            {pinnedBaseline && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-2">
                  <div className="text-xs font-semibold text-slate-500">
                    Baseline Run ({pinnedBaseline.id === result.id ? "Same as current" : "Pinned prior contract"})
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {pinnedBaseline.algorithm.selectedAlgorithm}
                  </div>
                  <div className="text-xs font-mono text-slate-700 tabular-nums">
                    Time: {pinnedBaseline.algorithm.timeComplexity} · Space:{" "}
                    {pinnedBaseline.algorithm.spaceComplexity}
                  </div>
                  <div className="text-xs text-slate-600">
                    Entry:{" "}
                    <span className="font-mono">
                      {pinnedBaseline.validation.entryFunctionName}()
                    </span>{" "}
                    ·{" "}
                    {(pinnedBaseline.validation.executionResults ?? []).filter(
                      (r) => r.passed
                    ).length}
                    /{(pinnedBaseline.validation.executionResults ?? []).length}{" "}
                    passed
                  </div>
                </div>

                <div className="rounded-md border border-blue-200 bg-blue-50/40 p-4 space-y-2">
                  <div className="text-xs font-semibold text-blue-700">
                    Current Run
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {result.algorithm.selectedAlgorithm}
                  </div>
                  <div className="text-xs font-mono text-slate-800 tabular-nums">
                    Time: {result.algorithm.timeComplexity} · Space:{" "}
                    {result.algorithm.spaceComplexity}
                  </div>
                  <div className="text-xs text-slate-700">
                    Entry:{" "}
                    <span className="font-mono">
                      {result.validation.entryFunctionName}()
                    </span>{" "}
                    · {passedCount}/{totalCount} passed
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: SOCRATIC BLIND PRACTICE GRADER */}
      {activeTab === "practice" && (
        <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-4">
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Blind Practice Prompt
                </h3>
                <span className="text-xs font-mono text-slate-500">
                  Reference hidden
                </span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {result.problemStatement}
              </p>
              <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800">
                  Function Signature
                </div>
                <div className="font-mono text-blue-700">
                  {validation.entryFunctionName}(
                  {result.ilr.parameters
                    .map((p) => `${p.name}: ${p.abstractType}`)
                    .join(", ")}
                  ) → {result.ilr.returnType}
                </div>
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Progressive Socratic Hints
              </h3>
              <div className="space-y-2 text-xs">
                <details className="rounded border border-slate-200 bg-slate-50 p-3">
                  <summary className="font-semibold text-slate-800 cursor-pointer">
                    Hint 1 · Edge Cases &amp; Domain Constraints
                  </summary>
                  <ul className="mt-2 list-disc pl-4 space-y-1 text-slate-600">
                    {result.analysis.edgeCasesIdentified.map((e, idx) => (
                      <li key={idx}>{e}</li>
                    ))}
                  </ul>
                </details>

                <details className="rounded border border-slate-200 bg-slate-50 p-3">
                  <summary className="font-semibold text-slate-800 cursor-pointer">
                    Hint 2 · Target Algorithm &amp; Data Structures
                  </summary>
                  <p className="mt-2 text-slate-700 leading-relaxed">
                    Consider <strong>{result.algorithm.selectedAlgorithm}</strong> (target{" "}
                    <span className="font-mono">{result.algorithm.timeComplexity}</span> time,{" "}
                    <span className="font-mono">{result.algorithm.spaceComplexity}</span> space) using{" "}
                    {result.algorithm.dataStructures.map((d) => d.name).join(", ")}.
                  </p>
                </details>

                <details className="rounded border border-slate-200 bg-slate-50 p-3">
                  <summary className="font-semibold text-slate-800 cursor-pointer">
                    Hint 3 · Branch Conditions &amp; Control Flow
                  </summary>
                  <p className="mt-2 text-slate-700 leading-relaxed">
                    {result.logic.controlFlowSummary}
                  </p>
                </details>

                <details className="rounded border border-slate-200 bg-slate-50 p-3">
                  <summary className="font-semibold text-slate-800 cursor-pointer">
                    Hint 4 · Language-Independent Pseudocode
                  </summary>
                  <pre className="mt-2 rounded bg-slate-900 p-2.5 text-[11px] font-mono text-slate-100 overflow-x-auto">
                    {result.ilr.pseudocode}
                  </pre>
                </details>
              </div>
            </section>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Your JavaScript Implementation
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPracticeCode(buildPracticeSkeleton(result));
                      setPracticeResults(null);
                      setPracticeError(null);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded cursor-pointer"
                  >
                    Reset Skeleton
                  </button>
                  <button
                    type="button"
                    disabled={isGradingPractice || !practiceCode.trim()}
                    onClick={handleGradeClick}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {isGradingPractice ? "Grading..." : "Grade My Solution"}
                    </span>
                  </button>
                </div>
              </div>

              <textarea
                rows={12}
                value={practiceCode}
                onChange={(e) => setPracticeCode(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-950 p-3.5 text-xs font-mono text-slate-100 leading-6 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />

              {practiceError && (
                <p role="alert" className="text-xs text-red-600 font-medium">
                  {practiceError}
                </p>
              )}
            </section>

            {practiceResults && (
              <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">
                    QuickJS Practice Grading Report
                  </h4>
                  <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {practiceResults.filter((r) => r.passed).length} /{" "}
                    {practiceResults.length} Passed
                  </span>
                </div>
                <div className="border border-slate-200 rounded overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <th className="py-2 px-3">Case</th>
                        <th className="py-2 px-3">Expected</th>
                        <th className="py-2 px-3">Your Output</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {practiceResults.map((pr) => (
                        <tr key={pr.id}>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {pr.name}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-700">
                            {pr.expectedOutputJson}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-700">
                            {pr.error ? (
                              <span className="text-red-600">{pr.error}</span>
                            ) : (
                              pr.actualOutputJson
                            )}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {pr.passed ? (
                              <span className="font-semibold text-emerald-700">
                                Passed
                              </span>
                            ) : (
                              <span className="font-semibold text-red-600">
                                Failed
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: UNIT TEST SUITE & GITHUB CI GENERATOR */}
      {activeTab === "generator" && (
        <div role="tabpanel" className="space-y-5">
          {/* Framework & Export Controls */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Generated Unit Test Suite
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Synthesizes deterministic Jest or PyTest test files directly from the oracle-checked test matrix and custom test cases.
                </p>
              </div>

              {/* Target Test Framework */}
              <div
                role="group"
                aria-label="Target test framework"
                className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
              >
                {(
                  [
                    { id: "jest-js", label: "Jest (JavaScript)" },
                    { id: "jest-ts", label: "Jest (TypeScript)" },
                    { id: "pytest", label: "PyTest (Python)" },
                  ] as const
                ).map((fw) => (
                  <button
                    key={fw.id}
                    type="button"
                    onClick={() => setFramework(fw.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      framework === fw.id
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {fw.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Suite Options & Category Filter */}
            <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={selfContained}
                    onChange={(e) => setSelfContained(e.target.checked)}
                    className="accent-blue-600 rounded cursor-pointer"
                  />
                  <span>Self-contained file (embed implementation)</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={includeOracleComments}
                    onChange={(e) => setIncludeOracleComments(e.target.checked)}
                    className="accent-blue-600 rounded cursor-pointer"
                  />
                  <span>Include oracle provenance comments</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 mr-1">Filter:</span>
                {(
                  ["all", "nominal", "boundary", "edge", "stress"] as const
                ).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded border text-xs capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === cat
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Run Command Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 font-mono text-slate-700">
                <Terminal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>$ {generatedSuite.runCommand}</span>
              </div>
              <div className="flex items-center gap-3 font-mono tabular-nums text-slate-500">
                <span>
                  {generatedSuite.testCount} test
                  {generatedSuite.testCount === 1 ? "" : "s"} ·{" "}
                  {generatedSuite.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCiWorkflow((v) => !v)}
                  className="font-sans font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  {showCiWorkflow ? "Hide CI Workflow" : "Preview GitHub CI YAML"}
                </button>
              </div>
            </div>
          </section>

          {showCiWorkflow && (
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    .github/workflows/algosynth-ci.yml
                  </h4>
                  <p className="text-xs text-slate-500">
                    Included automatically in Layer 08 Export ZIP bundles for continuous Node Jest &amp; Python PyTest runs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCi()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  {copiedCi ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied YAML</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy CI YAML</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="rounded-md bg-slate-900 p-3.5 text-xs font-mono text-slate-100 overflow-x-auto leading-6">
                {ciWorkflowYaml}
              </pre>
            </section>
          )}

          {generatedSuite.testCount === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No test cases match the selected category filter. Switch filter to All or add a custom test case.
            </div>
          ) : (
            <CodeBlock
              code={generatedSuite.sourceCode}
              languageLabel={generatedSuite.languageLabel}
              fileName={generatedSuite.fileName}
              maxHeightClass="max-h-[600px]"
            />
          )}
        </div>
      )}
    </div>
  );
}
