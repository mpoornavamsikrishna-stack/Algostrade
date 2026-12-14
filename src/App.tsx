import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Menu,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { PROBLEM_PRESETS, type ProblemPreset } from "./data/presets";
import type {
  AlternativeApproach,
  ArenaBenchmarkEntry,
  ClarificationResult,
  DifferentialFuzzReport,
  ExecutionTraceResult,
  FuzzCounterexample,
  InvariantExecutionOutcome,
  LanguageVerificationStatus,
  LayerId,
  MeasuredComplexityPoint,
  MutationTestReport,
  SafeScaleLimitReport,
  ScopeCheckResult,
  SubProblemSuggestion,
  SynthesisResult,
  TestCaseSpec,
  TestExecutionResult,
} from "./types/engine";
import { SynthesisSnapshotSchema } from "./schemas/synthesis";
import { LayerInputView } from "./components/LayerInputView";
import {
  AlgorithmSelectionView,
  IntermediateLogicView,
  LogicIdentificationView,
  ProblemAnalysisView,
} from "./components/PipelineLayersView";
import { CodeGenerationView } from "./components/CodeGenerationView";
import { ValidationEngineView } from "./components/ValidationEngineView";
import { FinalOutputView } from "./components/FinalOutputView";
import {
  postJson,
  RequestCancelledError,
  streamSynthesize,
} from "./utils/api";
import { runPythonWasmTests } from "./utils/pyodideRunner";

const HISTORY_STORAGE_KEY = "algosynth_history_v1";

interface LayerMeta {
  id: LayerId;
  index: string;
  title: string;
  subtitle: string;
}

const PIPELINE_LAYERS: LayerMeta[] = [
  {
    id: "input",
    index: "01",
    title: "Problem Statement Input",
    subtitle: "Describe problem & constraints",
  },
  {
    id: "analysis",
    index: "02",
    title: "Problem Analysis Engine",
    subtitle: "Requirements, inputs & outputs",
  },
  {
    id: "logic",
    index: "03",
    title: "Logic Identification Engine",
    subtitle: "Sequence, conditions & loops",
  },
  {
    id: "algorithm",
    index: "04",
    title: "Algorithm Selection Engine",
    subtitle: "Algorithms & data structures",
  },
  {
    id: "ilr",
    index: "05",
    title: "Intermediate Representation",
    subtitle: "Language-independent logic",
  },
  {
    id: "codegen",
    index: "06",
    title: "Code Generation Engine",
    subtitle: "Python, Java, C, C++, JS & more",
  },
  {
    id: "validation",
    index: "07",
    title: "Testing & Validation Engine",
    subtitle: "QuickJS sandbox & oracle",
  },
  {
    id: "output",
    index: "08",
    title: "Final Output",
    subtitle: "Unified deliverable & exports",
  },
];

export default function App() {
  const [activeLayer, setActiveLayer] = useState<LayerId>("input");
  const [problemStatement, setProblemStatement] = useState<string>(
    PROBLEM_PRESETS[0].problemStatement
  );
  const [constraintsHint, setConstraintsHint] = useState<string>(
    PROBLEM_PRESETS[0].constraintsHint
  );
  const [optimizationGoal, setOptimizationGoal] = useState<string>(
    PROBLEM_PRESETS[0].optimizationGoal
  );

  const [clarification, setClarification] =
    useState<ClarificationResult | null>(null);
  const [clarificationAnswers, setClarificationAnswers] = useState<
    Record<string, string>
  >({});
  const [isClarifying, setIsClarifying] = useState<boolean>(false);

  const [currentResult, setCurrentResult] = useState<SynthesisResult | null>(
    null
  );
  const [history, setHistory] = useState<SynthesisResult[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [selectedLang, setSelectedLang] = useState<string>("python");
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [isDecompiling, setIsDecompiling] = useState<boolean>(false);
  const [synthesisStage, setSynthesisStage] = useState<string>(
    "Analyzing requirements, logic constructs, and algorithm selection..."
  );
  const [isRunningTests, setIsRunningTests] = useState<boolean>(false);
  const [isRepairing, setIsRepairing] = useState<boolean>(false);
  const [isMeasuringRuntime, setIsMeasuringRuntime] = useState<boolean>(false);
  const [isFindingScaleLimit, setIsFindingScaleLimit] = useState<boolean>(false);
  const [isRunningMutation, setIsRunningMutation] = useState<boolean>(false);
  const [isVerifyingInvariants, setIsVerifyingInvariants] = useState<boolean>(false);
  const [isGeneratingAdversarial, setIsGeneratingAdversarial] = useState<boolean>(false);
  const [isContractDiffing, setIsContractDiffing] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [isCheckingScope, setIsCheckingScope] = useState<boolean>(false);
  const [scopeCheck, setScopeCheck] = useState<ScopeCheckResult | null>(null);
  const [isTracing, setIsTracing] = useState<boolean>(false);
  const [activeTrace, setActiveTrace] = useState<ExecutionTraceResult | null>(null);
  const [isFuzzing, setIsFuzzing] = useState<boolean>(false);
  const [benchmarkingAltName, setBenchmarkingAltName] = useState<string | null>(null);
  const [isRunningPythonWasm, setIsRunningPythonWasm] = useState<boolean>(false);
  const [pythonWasmStatusText, setPythonWasmStatusText] = useState<string | null>(null);
  const [invariantOutcomesById, setInvariantOutcomesById] = useState<
    Record<string, InvariantExecutionOutcome[]>
  >({});
  const [pinnedBaseline, setPinnedBaseline] = useState<SynthesisResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const sidebarSnapshotInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        HISTORY_STORAGE_KEY,
        JSON.stringify(history.slice(0, 8))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  const handleSelectPreset = (preset: ProblemPreset) => {
    setProblemStatement(preset.problemStatement);
    setConstraintsHint(preset.constraintsHint);
    setOptimizationGoal(preset.optimizationGoal);
    setClarification(null);
    setClarificationAnswers({});
    setScopeCheck(null);
    setErrorMsg(null);
  };

  const handleClearInput = () => {
    setProblemStatement("");
    setConstraintsHint("");
    setOptimizationGoal("Balanced time and space");
    setClarification(null);
    setClarificationAnswers({});
    setScopeCheck(null);
    setErrorMsg(null);
  };

  const handleClarify = async () => {
    if (!problemStatement.trim()) {
      setErrorMsg("Enter a problem statement before checking assumptions.");
      return;
    }
    setIsClarifying(true);
    setErrorMsg(null);
    try {
      const res = await postJson<ClarificationResult>(
        "/api/clarify",
        { problemStatement, constraintsHint },
        50000
      );
      setClarification(res);
      const defaults: Record<string, string> = {};
      for (const q of res.questions) {
        defaults[q.id] = q.suggestedDefault;
      }
      setClarificationAnswers(defaults);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not check assumptions."
      );
    } finally {
      setIsClarifying(false);
    }
  };

  const handleCancelSynthesis = () => {
    abortControllerRef.current?.abort();
  };

  const runSynthesisFlow = async (overrides?: {
    problemStatement?: string;
    constraintsHint?: string;
    optimizationGoal?: string;
    skipScopeCheck?: boolean;
  }) => {
    const stmt = (overrides?.problemStatement ?? problemStatement).trim();
    const hint = (overrides?.constraintsHint ?? constraintsHint).trim();
    const goal = overrides?.optimizationGoal ?? optimizationGoal;

    if (!stmt) {
      setErrorMsg(
        "Enter a problem statement before running the synthesis pipeline."
      );
      return;
    }

    setErrorMsg(null);

    // Automatic Out-of-Scope Sub-Problem Extractor when user jumps straight to Run Pipeline
    if (!overrides?.skipScopeCheck && !clarification && !scopeCheck) {
      setIsCheckingScope(true);
      try {
        const checked = await postJson<ScopeCheckResult>(
          "/api/check-scope",
          { problemStatement: stmt, constraintsHint: hint },
          25000
        );
        if (checked.isOutOfScope && checked.subProblems.length > 0) {
          setScopeCheck(checked);
          setIsCheckingScope(false);
          return;
        }
      } catch {
        // Non-blocking scope classifier failure falls through cleanly to synthesis
      } finally {
        setIsCheckingScope(false);
      }
    }

    setScopeCheck(null);
    setActiveTrace(null);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsSynthesizing(true);
    setSynthesisStage("Connecting to eight-layer synthesis engine...");

    const confirmedClarifications = clarification
      ? clarification.questions.map((q) => ({
          question: q.question,
          answer: (clarificationAnswers[q.id] ?? q.suggestedDefault).trim(),
        }))
      : [];

    try {
      const synthesized = await streamSynthesize<SynthesisResult>(
        {
          problemStatement: stmt,
          constraintsHint: hint,
          optimizationGoal: goal,
          clarifications: confirmedClarifications,
        },
        (stage) => setSynthesisStage(stage),
        165000,
        controller.signal
      );

      setCurrentResult(synthesized);
      setHistory((prev) =>
        [
          synthesized,
          ...prev.filter((item) => item.id !== synthesized.id),
        ].slice(0, 8)
      );
      setActiveLayer("output");
    } catch (err) {
      if (err instanceof RequestCancelledError) {
        setErrorMsg("Synthesis was cancelled.");
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Unable to synthesize problem."
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsSynthesizing(false);
    }
  };

  const handleSynthesize = () => {
    void runSynthesisFlow();
  };

  const handleSelectSubProblem = (sub: SubProblemSuggestion) => {
    setProblemStatement(sub.problemStatement);
    setConstraintsHint(sub.constraintsHint);
    if (sub.optimizationGoal) {
      setOptimizationGoal(sub.optimizationGoal);
    }
    setScopeCheck(null);
    void runSynthesisFlow({
      problemStatement: sub.problemStatement,
      constraintsHint: sub.constraintsHint,
      optimizationGoal: sub.optimizationGoal || optimizationGoal,
      skipScopeCheck: true,
    });
  };

  const handleRunTests = async (
    updatedTestCases: TestCaseSpec[],
    jsCode: string
  ) => {
    if (!currentResult) return;
    setIsRunningTests(true);
    setErrorMsg(null);

    try {
      const data = await postJson<{
        executionResults: TestExecutionResult[];
        languageStatuses: LanguageVerificationStatus[];
        sandboxEngine: string;
      }>(
        "/api/run-tests",
        {
          javascriptCode: jsCode,
          entryFunctionName: currentResult.validation.entryFunctionName,
          testCases: updatedTestCases,
          referenceJs: currentResult.validation.referenceJs,
          codeByLanguage: {
            python: currentResult.code.python,
            typescript: currentResult.code.typescript,
            java: currentResult.code.java,
            cpp: currentResult.code.cpp,
            c: currentResult.code.c,
          },
        },
        20000
      );

      const updatedResult: SynthesisResult = {
        ...currentResult,
        code: {
          ...currentResult.code,
          javascript: jsCode,
        },
        validation: {
          ...currentResult.validation,
          testCases: updatedTestCases,
          executionResults: data.executionResults,
          languageStatuses: data.languageStatuses,
        },
        meta: currentResult.meta
          ? { ...currentResult.meta, sandboxEngine: data.sandboxEngine }
          : undefined,
      };

      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Test execution error.");
    } finally {
      setIsRunningTests(false);
    }
  };

  const handleRepairTests = async (
    currentTestCases: TestCaseSpec[],
    jsCode: string
  ) => {
    if (!currentResult) return;
    const currentExec = currentResult.validation.executionResults ?? [];
    const failing = currentExec.filter((r) => !r.passed);
    if (failing.length === 0) return;

    setIsRepairing(true);
    setErrorMsg(null);

    try {
      const data = await postJson<{
        javascript: string;
        python?: string;
        typescript?: string;
        repairNotes: string;
        executionResults: TestExecutionResult[];
        languageStatuses: LanguageVerificationStatus[];
      }>(
        "/api/repair",
        {
          problemStatement: currentResult.problemStatement,
          entryFunctionName: currentResult.validation.entryFunctionName,
          ilr: currentResult.ilr,
          javascriptCode: jsCode,
          pythonCode: currentResult.code.python,
          typescriptCode: currentResult.code.typescript,
          referenceJs: currentResult.validation.referenceJs,
          failingResults: failing,
          testCases: currentTestCases,
        },
        80000
      );

      const updatedResult: SynthesisResult = {
        ...currentResult,
        code: {
          ...currentResult.code,
          javascript: data.javascript,
          ...(data.python ? { python: data.python } : {}),
          ...(data.typescript ? { typescript: data.typescript } : {}),
        },
        validation: {
          ...currentResult.validation,
          testCases: currentTestCases,
          executionResults: data.executionResults,
          languageStatuses: data.languageStatuses,
          repairAttempts: (currentResult.validation.repairAttempts ?? 0) + 1,
          repairSummary: data.repairNotes,
        },
      };

      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not repair implementation."
      );
    } finally {
      setIsRepairing(false);
    }
  };

  const handleMeasureRuntime = async () => {
    if (!currentResult) return;
    const sample =
      currentResult.validation.testCases.find(
        (t) => t.category === "nominal"
      ) ?? currentResult.validation.testCases[0];
    if (!sample) return;

    setIsMeasuringRuntime(true);
    setErrorMsg(null);
    try {
      const data = await postJson<{ points: MeasuredComplexityPoint[] }>(
        "/api/benchmark-complexity",
        {
          javascriptCode: currentResult.code.javascript,
          entryFunctionName: currentResult.validation.entryFunctionName,
          sampleInputArgsJson: sample.inputArgsJson,
        },
        15000
      );

      const updatedResult: SynthesisResult = {
        ...currentResult,
        validation: {
          ...currentResult.validation,
          measuredBenchmarks: data.points,
        },
      };
      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not benchmark runtime."
      );
    } finally {
      setIsMeasuringRuntime(false);
    }
  };

  const handleTranslateExtraLanguage = async (language: string) => {
    if (!currentResult) return;
    if (currentResult.code.extraLanguages?.[language]) {
      setSelectedLang(language);
      return;
    }

    setIsTranslating(true);
    setErrorMsg(null);

    try {
      const data = await postJson<{ language: string; sourceCode: string }>(
        "/api/translate-language",
        {
          targetLanguage: language,
          title: currentResult.analysis.title,
          ilr: currentResult.ilr,
        }
      );

      const updatedResult: SynthesisResult = {
        ...currentResult,
        code: {
          ...currentResult.code,
          extraLanguages: {
            ...(currentResult.code.extraLanguages ?? {}),
            [language]: data.sourceCode,
          },
        },
      };
      setCurrentResult(updatedResult);
      setSelectedLang(language);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not synthesize target language."
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleDecompile = async (
    sourceCode: string,
    sourceLanguage: string
  ) => {
    setIsDecompiling(true);
    setErrorMsg(null);
    try {
      const decompiled = await postJson<SynthesisResult>(
        "/api/decompile",
        { sourceCode, sourceLanguage },
        165000
      );
      setCurrentResult(decompiled);
      setProblemStatement(decompiled.problemStatement);
      setHistory((prev) =>
        [
          decompiled,
          ...prev.filter((item) => item.id !== decompiled.id),
        ].slice(0, 8)
      );
      setActiveLayer("output");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to decompile source code."
      );
    } finally {
      setIsDecompiling(false);
    }
  };

  const handleFindScaleLimit = async () => {
    if (!currentResult) return;
    const sample =
      currentResult.validation.testCases.find(
        (t) => t.category === "nominal"
      ) ?? currentResult.validation.testCases[0];
    if (!sample) return;

    setIsFindingScaleLimit(true);
    setErrorMsg(null);
    try {
      const data = await postJson<{ report: SafeScaleLimitReport }>(
        "/api/scale-limit",
        {
          javascriptCode: currentResult.code.javascript,
          entryFunctionName: currentResult.validation.entryFunctionName,
          sampleInputArgsJson: sample.inputArgsJson,
        },
        15000
      );
      const updatedResult: SynthesisResult = {
        ...currentResult,
        validation: {
          ...currentResult.validation,
          scaleLimit: data.report,
        },
      };
      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not probe safe input limit."
      );
    } finally {
      setIsFindingScaleLimit(false);
    }
  };

  const handleRunMutationTests = async (
    suiteCases: TestCaseSpec[],
    jsCode: string
  ) => {
    if (!currentResult) return;
    setIsRunningMutation(true);
    setErrorMsg(null);
    try {
      const data = await postJson<{ report: MutationTestReport }>(
        "/api/mutation-test",
        {
          javascriptCode: jsCode,
          entryFunctionName: currentResult.validation.entryFunctionName,
          testCases: suiteCases,
        },
        25000
      );
      const updatedResult: SynthesisResult = {
        ...currentResult,
        validation: {
          ...currentResult.validation,
          mutationReport: data.report,
        },
      };
      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Mutation suite execution failed."
      );
    } finally {
      setIsRunningMutation(false);
    }
  };

  const handleVerifyInvariants = async (
    suiteCases: TestCaseSpec[],
    jsCode: string,
    invariants: { id: string; label: string; predicateJs: string }[]
  ) => {
    if (!currentResult) return;
    setIsVerifyingInvariants(true);
    setErrorMsg(null);
    try {
      const data = await postJson<{ outcomes: InvariantExecutionOutcome[] }>(
        "/api/verify-invariants",
        {
          javascriptCode: jsCode,
          entryFunctionName: currentResult.validation.entryFunctionName,
          testCases: suiteCases,
          invariants,
        },
        20000
      );
      setInvariantOutcomesById((prev) => ({
        ...prev,
        [currentResult.id]: data.outcomes,
      }));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Invariant verification failed."
      );
    } finally {
      setIsVerifyingInvariants(false);
    }
  };

  const handleGenerateAdversarialTest = async (scenarioDescription: string) => {
    if (!currentResult) return;
    setIsGeneratingAdversarial(true);
    setErrorMsg(null);
    try {
      const signatureSummary = `${currentResult.validation.entryFunctionName}(${currentResult.ilr.parameters
        .map((p) => `${p.name}: ${p.abstractType}`)
        .join(", ")}) -> ${currentResult.ilr.returnType}`;

      const data = await postJson<{ testCase: TestCaseSpec }>(
        "/api/adversarial-tests",
        {
          problemStatement: currentResult.problemStatement,
          entryFunctionName: currentResult.validation.entryFunctionName,
          signatureSummary,
          scenarioDescription,
          referenceJs: currentResult.validation.referenceJs,
          javascriptCode: currentResult.code.javascript,
        },
        45000
      );

      const nextCases = [...currentResult.validation.testCases, data.testCase];
      await handleRunTests(nextCases, currentResult.code.javascript);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not synthesize adversarial test case."
      );
    } finally {
      setIsGeneratingAdversarial(false);
    }
  };

  const handleRunContractDiff = async (updatedConstraint: string) => {
    if (!currentResult) return;
    if (!pinnedBaseline) {
      setPinnedBaseline(currentResult);
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsContractDiffing(true);
    setErrorMsg(null);
    setConstraintsHint(updatedConstraint);

    try {
      const synthesized = await streamSynthesize<SynthesisResult>(
        {
          problemStatement: currentResult.problemStatement,
          constraintsHint: updatedConstraint,
          optimizationGoal,
        },
        (stage) => setSynthesisStage(stage),
        165000,
        controller.signal
      );

      setCurrentResult(synthesized);
      setHistory((prev) =>
        [
          synthesized,
          ...prev.filter((item) => item.id !== synthesized.id),
        ].slice(0, 8)
      );
    } catch (err) {
      if (!(err instanceof RequestCancelledError)) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not synthesize updated constraint contract."
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsContractDiffing(false);
    }
  };

  const handleGradePracticeSolution = async (
    practiceJsCode: string,
    suiteCases: TestCaseSpec[]
  ): Promise<TestExecutionResult[]> => {
    if (!currentResult) return [];
    const data = await postJson<{ executionResults: TestExecutionResult[] }>(
      "/api/run-tests",
      {
        javascriptCode: practiceJsCode,
        entryFunctionName: currentResult.validation.entryFunctionName,
        testCases: suiteCases,
        referenceJs: currentResult.validation.referenceJs,
      },
      20000
    );
    return data.executionResults;
  };

  const handleTraceTest = async (tc: TestCaseSpec) => {
    if (!currentResult) return;
    setIsTracing(true);
    setErrorMsg(null);
    try {
      const data = await postJson<{ trace: ExecutionTraceResult }>(
        "/api/trace",
        {
          javascriptCode: currentResult.code.javascript,
          entryFunctionName: currentResult.validation.entryFunctionName,
          inputArgsJson: tc.inputArgsJson,
          testName: tc.name,
          testId: tc.id,
        },
        15000
      );
      setActiveTrace(data.trace);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not record execution trace."
      );
    } finally {
      setIsTracing(false);
    }
  };

  const handleRunFuzz = async (iterations = 100) => {
    if (!currentResult || !currentResult.validation.referenceJs) return;
    setIsFuzzing(true);
    setErrorMsg(null);
    try {
      const data = await postJson<{ report: DifferentialFuzzReport }>(
        "/api/fuzz",
        {
          javascriptCode: currentResult.code.javascript,
          referenceJs: currentResult.validation.referenceJs,
          entryFunctionName: currentResult.validation.entryFunctionName,
          seedCases: currentResult.validation.testCases,
          iterations,
        },
        20000
      );
      const updatedResult: SynthesisResult = {
        ...currentResult,
        validation: {
          ...currentResult.validation,
          fuzzReport: data.report,
        },
      };
      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Differential fuzzing failed."
      );
    } finally {
      setIsFuzzing(false);
    }
  };

  const handleAddCounterexample = (cx: FuzzCounterexample) => {
    if (!currentResult) return;
    const added: TestCaseSpec = {
      id: `fuzz_${Date.now().toString(36)}`,
      name: `Fuzz counterexample #${cx.iteration}`,
      category: "edge",
      inputArgsJson: cx.inputArgsJson,
      expectedOutputJson: cx.oracleOutputJson,
      explanation:
        "Counterexample discovered via differential fuzzing against the independent oracle",
    };
    const nextCases = [...currentResult.validation.testCases, added];
    void handleRunTests(nextCases, currentResult.code.javascript);
  };

  const handleBenchmarkAlternative = async (alt: AlternativeApproach) => {
    if (!currentResult) return;
    const sample =
      currentResult.validation.testCases.find(
        (t) => t.category === "nominal"
      ) ?? currentResult.validation.testCases[0];
    if (!sample) return;

    setBenchmarkingAltName(alt.name);
    setErrorMsg(null);
    try {
      const signatureSummary = `${currentResult.validation.entryFunctionName}(${currentResult.ilr.parameters
        .map((p) => `${p.name}: ${p.abstractType}`)
        .join(", ")}) -> ${currentResult.ilr.returnType}`;

      const data = await postJson<{ entry: ArenaBenchmarkEntry }>(
        "/api/arena-benchmark",
        {
          problemStatement: currentResult.problemStatement,
          entryFunctionName: currentResult.validation.entryFunctionName,
          signatureSummary,
          alternativeName: alt.name,
          alternativeTimeComplexity: alt.timeComplexity,
          alternativeSpaceComplexity: alt.spaceComplexity,
          testCases: currentResult.validation.testCases,
          sampleInputArgsJson: sample.inputArgsJson,
        },
        60000
      );

      const existing = currentResult.validation.arenaBenchmarks ?? [];
      const nextArena = [
        ...existing.filter((e) => e.name !== alt.name),
        data.entry,
      ];

      const updatedResult: SynthesisResult = {
        ...currentResult,
        validation: {
          ...currentResult.validation,
          arenaBenchmarks: nextArena,
        },
      };
      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not benchmark alternative algorithm."
      );
    } finally {
      setBenchmarkingAltName(null);
    }
  };

  const handleRunPythonWasm = async () => {
    if (!currentResult) return;
    setIsRunningPythonWasm(true);
    setPythonWasmStatusText("Loading Pyodide CPython WASM runtime...");
    setErrorMsg(null);
    try {
      const pyStatus = await runPythonWasmTests({
        pythonCode: currentResult.code.python,
        entryFunctionName: currentResult.validation.entryFunctionName,
        testCases: currentResult.validation.testCases,
        onProgress: setPythonWasmStatusText,
      });

      const prevStatuses = currentResult.validation.languageStatuses ?? [];
      const hasPython = prevStatuses.some(
        (s) => s.language.toLowerCase() === "python"
      );
      const nextStatuses = hasPython
        ? prevStatuses.map((s) =>
            s.language.toLowerCase() === "python" ? pyStatus : s
          )
        : [pyStatus, ...prevStatuses];

      const updatedResult: SynthesisResult = {
        ...currentResult,
        validation: {
          ...currentResult.validation,
          languageStatuses: nextStatuses,
        },
      };
      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === updatedResult.id ? updatedResult : item
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not run browser Python WASM verification."
      );
    } finally {
      setIsRunningPythonWasm(false);
    }
  };

  const handleImportSnapshot = async (file: File) => {
    setErrorMsg(null);
    try {
      const text = await file.text();
      const rawJson = JSON.parse(text);
      const parsed = SynthesisSnapshotSchema.safeParse(rawJson);
      if (!parsed.success) {
        setErrorMsg(
          `Invalid .algosynth.json snapshot: ${parsed.error.issues[0]?.message ?? "schema mismatch"}`
        );
        return;
      }
      const imported = parsed.data as SynthesisResult;
      setCurrentResult(imported);
      setProblemStatement(imported.problemStatement);
      setScopeCheck(null);
      setActiveTrace(null);
      setHistory((prev) =>
        [imported, ...prev.filter((item) => item.id !== imported.id)].slice(
          0,
          8
        )
      );
      setActiveLayer("output");
      setMobileNavOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Could not parse snapshot file: ${err.message}`
          : "Could not import snapshot file."
      );
    }
  };

  const handleLoadHistoryItem = (item: SynthesisResult) => {
    setCurrentResult(item);
    setProblemStatement(item.problemStatement);
    setActiveTrace(null);
    setScopeCheck(null);
    setErrorMsg(null);
    if (activeLayer === "input") {
      setActiveLayer("output");
    }
    setMobileNavOpen(false);
  };

  const handleDeleteHistoryItem = (id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (currentResult?.id === id) {
      setCurrentResult(null);
      setActiveTrace(null);
      setActiveLayer("input");
    }
  };

  const activeLayerIndex = PIPELINE_LAYERS.findIndex(
    (l) => l.id === activeLayer
  );
  const prevLayer =
    activeLayerIndex > 0 ? PIPELINE_LAYERS[activeLayerIndex - 1] : null;
  const nextLayer =
    activeLayerIndex < PIPELINE_LAYERS.length - 1
      ? PIPELINE_LAYERS[activeLayerIndex + 1]
      : null;

  const passedTests = (currentResult?.validation.executionResults ?? []).filter(
    (r) => r.passed
  ).length;
  const totalTests = (currentResult?.validation.executionResults ?? []).length;

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 pt-5 pb-3">
        <div className="text-xs font-semibold text-slate-500">
          Synthesis Pipeline
        </div>
      </div>

      <nav aria-label="Pipeline Layers" className="px-2.5 space-y-0.5">
        {PIPELINE_LAYERS.map((layer) => {
          const isCurrent = activeLayer === layer.id;
          const isLocked = layer.id !== "input" && !currentResult;

          return (
            <button
              key={layer.id}
              type="button"
              onClick={() => {
                setActiveLayer(layer.id);
                setMobileNavOpen(false);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-md transition-colors flex items-start gap-3 cursor-pointer ${
                isCurrent
                  ? "bg-blue-50 text-blue-700"
                  : isLocked
                  ? "text-slate-400 hover:bg-slate-100/70"
                  : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span
                className={`font-mono text-xs font-semibold tabular-nums mt-0.5 shrink-0 ${
                  isCurrent ? "text-blue-700" : "text-slate-400"
                }`}
              >
                {layer.index}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate">
                  {layer.title}
                </div>
                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                  {layer.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Saved Runs History & Snapshot Import */}
      <div className="mt-6 pt-5 border-t border-slate-200 px-4 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-semibold text-slate-500">
            Local History ({history.length}/8)
          </span>
          <div>
            <input
              ref={sidebarSnapshotInputRef}
              type="file"
              accept=".json,.algosynth.json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void handleImportSnapshot(f);
                  e.target.value = "";
                }
              }}
            />
            <button
              type="button"
              onClick={() => sidebarSnapshotInputRef.current?.click()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>Import</span>
            </button>
          </div>
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-slate-400 leading-relaxed">
            Your last 8 synthesized runs are saved locally, or import an .algosynth.json file.
          </p>
        ) : (
          <div className="space-y-1 pb-6">
            {history.map((item) => {
              const isSelected = currentResult?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`group flex items-center justify-between gap-1 rounded-md px-2.5 py-2 text-xs transition-colors ${
                    isSelected
                      ? "bg-slate-100 text-slate-900 font-medium"
                      : "text-slate-600 hover:bg-slate-100/70"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleLoadHistoryItem(item)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="truncate">{item.analysis.title}</div>
                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      {item.algorithm.timeComplexity} · {item.ilr.functionName}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.analysis.title}`}
                    onClick={() => handleDeleteHistoryItem(item.id)}
                    className="p-1 text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            aria-label="Toggle pipeline menu"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="lg:hidden p-1.5 -ml-1 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            {mobileNavOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Menu className="w-5 h-5" />
            )}
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveLayer("input");
            }}
            className="text-base font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0"
          >
            AlgoSynth Workbench
          </a>
        </div>

        <nav
          aria-label="Primary sections"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => setActiveLayer("input")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "input"
                ? "text-slate-900 underline underline-offset-4"
                : ""
            }`}
          >
            Problem Input
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("algorithm")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "algorithm"
                ? "text-slate-900 underline underline-offset-4"
                : ""
            }`}
          >
            Complexity
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("codegen")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "codegen"
                ? "text-slate-900 underline underline-offset-4"
                : ""
            }`}
          >
            Code
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("validation")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "validation"
                ? "text-slate-900 underline underline-offset-4"
                : ""
            }`}
          >
            Tests
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("output")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "output"
                ? "text-slate-900 underline underline-offset-4"
                : ""
            }`}
          >
            Output
          </button>
        </nav>

        <div className="shrink-0">
          {isSynthesizing ? (
            <button
              type="button"
              onClick={handleCancelSynthesis}
              className="px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel Run
            </button>
          ) : activeLayer === "input" ? (
            <button
              type="button"
              disabled={!problemStatement.trim()}
              onClick={handleSynthesize}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Run Pipeline
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveLayer("input")}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New Problem
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 flex relative">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 bg-white border-r border-slate-200 sticky top-14 h-[calc(100vh-3.5rem)]">
          {renderSidebarContent()}
        </aside>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative z-50 w-72 max-w-[85vw] bg-white h-full border-r border-slate-200">
              {renderSidebarContent()}
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-10 py-8 max-w-6xl mx-auto w-full">
          {/* Active Problem Context Strip when viewing results */}
          {currentResult && activeLayer !== "input" && !isSynthesizing && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold text-slate-900 truncate max-w-xs sm:max-w-md">
                  {currentResult.analysis.title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {currentResult.algorithm.timeComplexity} time
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {currentResult.algorithm.spaceComplexity} space
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-mono tabular-nums font-medium ${
                    totalTests > 0 && passedTests === totalTests
                      ? "text-emerald-700"
                      : "text-amber-700"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {passedTests}/{totalTests} JS (QuickJS)
                    {(() => {
                      const py = currentResult.validation.languageStatuses?.find(
                        (s) => s.language.toLowerCase() === "python"
                      );
                      if (py && py.status !== "unverified") {
                        return ` · ${py.passedCount ?? 0}/${py.totalCount ?? totalTests} Python (${py.sandboxEngine})`;
                      }
                      return " · other langs unverified";
                    })()}
                  </span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveLayer("input")}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Edit Problem Statement
              </button>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {errorMsg.includes("reload the page") && (
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="px-2.5 py-1 text-xs font-semibold text-red-800 bg-white border border-red-300 hover:bg-red-100 rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Reload Page
                  </button>
                )}
                {activeLayer === "input" &&
                  problemStatement.trim() &&
                  !isSynthesizing && (
                    <button
                      type="button"
                      onClick={handleSynthesize}
                      className="px-2.5 py-1 text-xs font-semibold text-red-800 bg-white border border-red-300 hover:bg-red-100 rounded transition-colors cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => setErrorMsg(null)}
                  className="text-red-500 hover:text-red-700 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Loading Skeleton */}
          {isSynthesizing ? (
            <div className="space-y-6" aria-busy="true" aria-live="polite">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-slate-900">
                    Executing 8-layer synthesis &amp; oracle verification
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelSynthesis}
                    className="px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-xs text-slate-600 font-medium">
                  {synthesisStage}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  {[
                    "Problem Analysis",
                    "Logic & Conditions",
                    "Algorithm & ILR",
                    "Oracle & QuickJS",
                  ].map((stage) => (
                    <div
                      key={stage}
                      className="border border-slate-200 rounded-md px-3 py-2.5 bg-slate-50"
                    >
                      <div className="text-xs font-medium text-slate-700">
                        {stage}
                      </div>
                      <div className="mt-2 h-1.5 w-full bg-slate-200 rounded overflow-hidden">
                        <div className="h-full w-2/3 bg-blue-600/70 rounded animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div className="h-5 w-1/3 bg-slate-200 rounded animate-pulse" />
                <div className="h-4 w-3/4 bg-slate-100 rounded animate-pulse" />
                <div className="h-36 w-full bg-slate-900/90 rounded-lg animate-pulse" />
              </div>
            </div>
          ) : activeLayer === "input" ? (
            <LayerInputView
              problemStatement={problemStatement}
              constraintsHint={constraintsHint}
              optimizationGoal={optimizationGoal}
              isSynthesizing={isSynthesizing}
              isDecompiling={isDecompiling}
              isClarifying={isClarifying}
              isCheckingScope={isCheckingScope}
              clarification={clarification}
              clarificationAnswers={clarificationAnswers}
              scopeCheck={scopeCheck}
              onChangeProblem={(val) => {
                setProblemStatement(val);
                if (scopeCheck) setScopeCheck(null);
              }}
              onChangeConstraints={setConstraintsHint}
              onChangeOptimizationGoal={setOptimizationGoal}
              onSelectPreset={handleSelectPreset}
              onClarify={handleClarify}
              onChangeClarificationAnswer={(id, val) =>
                setClarificationAnswers((prev) => ({ ...prev, [id]: val }))
              }
              onDismissClarification={() => setClarification(null)}
              onDismissScopeCheck={() => setScopeCheck(null)}
              onSelectSubProblem={handleSelectSubProblem}
              onProceedOutOfScope={() =>
                void runSynthesisFlow({ skipScopeCheck: true })
              }
              onImportSnapshot={(file) => void handleImportSnapshot(file)}
              onSynthesize={handleSynthesize}
              onDecompile={handleDecompile}
              onClear={handleClearInput}
            />
          ) : !currentResult ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-4 max-w-xl mx-auto my-8">
              <h2 className="text-lg font-semibold text-slate-900">
                No synthesized pipeline loaded yet
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Start in Layer 01 by describing your pure-function algorithmic task or choosing a benchmark preset, then run the pipeline.
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveLayer("input")}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                >
                  Go to Layer 01 Input
                </button>
                <button
                  type="button"
                  onClick={handleSynthesize}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
                >
                  Run Current Problem
                </button>
              </div>
            </div>
          ) : (
            <>
              {activeLayer === "analysis" && (
                <ProblemAnalysisView data={currentResult.analysis} />
              )}
              {activeLayer === "logic" && (
                <LogicIdentificationView data={currentResult.logic} />
              )}
              {activeLayer === "algorithm" && (
                <AlgorithmSelectionView
                  data={currentResult.algorithm}
                  measuredBenchmarks={currentResult.validation.measuredBenchmarks}
                  arenaBenchmarks={currentResult.validation.arenaBenchmarks}
                  scaleLimit={currentResult.validation.scaleLimit}
                  onMeasureRuntime={handleMeasureRuntime}
                  onFindScaleLimit={handleFindScaleLimit}
                  onBenchmarkAlternative={handleBenchmarkAlternative}
                  benchmarkingAltName={benchmarkingAltName}
                  isMeasuringRuntime={isMeasuringRuntime}
                  isFindingScaleLimit={isFindingScaleLimit}
                />
              )}
              {activeLayer === "ilr" && (
                <IntermediateLogicView data={currentResult.ilr} />
              )}
              {activeLayer === "codegen" && (
                <CodeGenerationView
                  code={currentResult.code}
                  ilr={currentResult.ilr}
                  title={currentResult.analysis.title}
                  selectedLang={selectedLang}
                  languageStatuses={currentResult.validation.languageStatuses}
                  onSelectLang={setSelectedLang}
                  onTranslateExtraLanguage={handleTranslateExtraLanguage}
                  isTranslating={isTranslating}
                  onRunPythonWasm={handleRunPythonWasm}
                  isRunningPythonWasm={isRunningPythonWasm}
                  pythonWasmStatusText={pythonWasmStatusText}
                />
              )}
              {activeLayer === "validation" && (
                <ValidationEngineView
                  key={currentResult.id}
                  result={currentResult}
                  isRunningTests={isRunningTests}
                  isRepairing={isRepairing}
                  isRunningMutation={isRunningMutation}
                  isVerifyingInvariants={isVerifyingInvariants}
                  isGeneratingAdversarial={isGeneratingAdversarial}
                  isContractDiffing={isContractDiffing}
                  isTracing={isTracing}
                  activeTrace={
                    activeTrace?.entryFunctionName ===
                    currentResult.validation.entryFunctionName
                      ? activeTrace
                      : null
                  }
                  isFuzzing={isFuzzing}
                  isRunningPythonWasm={isRunningPythonWasm}
                  pythonWasmStatusText={pythonWasmStatusText}
                  invariantOutcomes={invariantOutcomesById[currentResult.id]}
                  pinnedBaseline={pinnedBaseline}
                  onUpdateJsCode={(nextJs) =>
                    setCurrentResult((prev) =>
                      prev
                        ? {
                            ...prev,
                            code: { ...prev.code, javascript: nextJs },
                          }
                        : prev
                    )
                  }
                  onRunTests={handleRunTests}
                  onRepairTests={handleRepairTests}
                  onTraceTest={handleTraceTest}
                  onCloseTrace={() => setActiveTrace(null)}
                  onRunFuzz={handleRunFuzz}
                  onAddCounterexample={handleAddCounterexample}
                  onRunPythonWasm={handleRunPythonWasm}
                  onGenerateAdversarialTest={handleGenerateAdversarialTest}
                  onVerifyInvariants={handleVerifyInvariants}
                  onRunMutationTests={handleRunMutationTests}
                  onPinBaseline={() => setPinnedBaseline(currentResult)}
                  onClearBaseline={() => setPinnedBaseline(null)}
                  onRunContractDiff={handleRunContractDiff}
                  onGradePracticeSolution={handleGradePracticeSolution}
                />
              )}
              {activeLayer === "output" && (
                <FinalOutputView
                  result={currentResult}
                  selectedLang={selectedLang}
                  onSelectLang={setSelectedLang}
                />
              )}

              {/* Sequential Layer Stepper Footer */}
              <div className="mt-10 pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
                {prevLayer ? (
                  <button
                    type="button"
                    onClick={() => setActiveLayer(prevLayer.id)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>
                      {prevLayer.index}. {prevLayer.title}
                    </span>
                  </button>
                ) : (
                  <div />
                )}

                {nextLayer && (
                  <button
                    type="button"
                    onClick={() => setActiveLayer(nextLayer.id)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                  >
                    <span>
                      {nextLayer.index}. {nextLayer.title}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
