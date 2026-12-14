import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Menu,
  Trash2,
  X,
} from "lucide-react";
import { PROBLEM_PRESETS, type ProblemPreset } from "./data/presets";
import type {
  LayerId,
  SynthesisResult,
  TestCaseSpec,
  TestExecutionResult,
} from "./types/engine";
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
import { postJson, streamSynthesize } from "./utils/api";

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
    subtitle: "Correctness, edges & runtime",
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
  const [synthesisStage, setSynthesisStage] = useState<string>(
    "Analyzing requirements, logic constructs, and algorithm selection..."
  );
  const [isRunningTests, setIsRunningTests] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 8)));
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  const handleSelectPreset = (preset: ProblemPreset) => {
    setProblemStatement(preset.problemStatement);
    setConstraintsHint(preset.constraintsHint);
    setOptimizationGoal(preset.optimizationGoal);
    setErrorMsg(null);
  };

  const handleClearInput = () => {
    setProblemStatement("");
    setConstraintsHint("");
    setOptimizationGoal("Balanced time and space");
    setErrorMsg(null);
  };

  const handleSynthesize = async () => {
    if (!problemStatement.trim()) {
      setErrorMsg("Enter a problem statement before running the synthesis pipeline.");
      return;
    }

    setIsSynthesizing(true);
    setSynthesisStage("Connecting to eight-layer synthesis engine...");
    setErrorMsg(null);

    try {
      const synthesized = await streamSynthesize<SynthesisResult>(
        {
          problemStatement,
          constraintsHint,
          optimizationGoal,
        },
        (stage) => setSynthesisStage(stage)
      );

      setCurrentResult(synthesized);
      setHistory((prev) => [
        synthesized,
        ...prev.filter((item) => item.id !== synthesized.id),
      ].slice(0, 8));
      setActiveLayer("output");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to synthesize problem."
      );
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleRunTests = async (
    updatedTestCases: TestCaseSpec[],
    jsCode: string
  ) => {
    if (!currentResult) return;
    setIsRunningTests(true);
    setErrorMsg(null);

    try {
      const data = await postJson<{ executionResults: TestExecutionResult[] }>(
        "/api/run-tests",
        {
          javascriptCode: jsCode,
          entryFunctionName: currentResult.validation.entryFunctionName,
          testCases: updatedTestCases,
        },
        15000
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
        },
      };

      setCurrentResult(updatedResult);
      setHistory((prev) =>
        prev.map((item) => (item.id === updatedResult.id ? updatedResult : item))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Test execution error.");
    } finally {
      setIsRunningTests(false);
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
        prev.map((item) => (item.id === updatedResult.id ? updatedResult : item))
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not synthesize target language."
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleLoadHistoryItem = (item: SynthesisResult) => {
    setCurrentResult(item);
    setProblemStatement(item.problemStatement);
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
      setActiveLayer("input");
    }
  };

  const activeLayerIndex = PIPELINE_LAYERS.findIndex((l) => l.id === activeLayer);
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

      {/* Saved Runs History */}
      <div className="mt-6 pt-5 border-t border-slate-200 px-4 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-semibold text-slate-500">
            Recent Syntheses
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {history.length}
          </span>
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-slate-400 leading-relaxed">
            Synthesized problems are saved locally here for quick comparison.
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
                    className="p-1 text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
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

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setActiveLayer("input")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "input" ? "text-slate-900 underline underline-offset-4" : ""
            }`}
          >
            Problem Input
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("algorithm")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "algorithm" ? "text-slate-900 underline underline-offset-4" : ""
            }`}
          >
            Complexity
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("ilr")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "ilr" ? "text-slate-900 underline underline-offset-4" : ""
            }`}
          >
            Logic & IR
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("codegen")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "codegen" ? "text-slate-900 underline underline-offset-4" : ""
            }`}
          >
            Source Code
          </button>
          <button
            type="button"
            onClick={() => setActiveLayer("output")}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLayer === "output" ? "text-slate-900 underline underline-offset-4" : ""
            }`}
          >
            Final Output
          </button>
        </nav>

        <div className="shrink-0">
          {activeLayer === "input" ? (
            <button
              type="button"
              disabled={isSynthesizing || !problemStatement.trim()}
              onClick={handleSynthesize}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isSynthesizing ? "Synthesizing..." : "Run Pipeline"}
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
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {passedTests}/{totalTests} tests verified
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
                {activeLayer === "input" && problemStatement.trim() && !isSynthesizing && (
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
            <div className="space-y-6" aria-busy="true">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
                <div className="text-sm font-semibold text-slate-900">
                  Executing 8-layer synthesis pipeline
                </div>
                <p className="text-xs text-slate-600 font-medium">
                  {synthesisStage}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  {[
                    "Problem Analysis",
                    "Logic & Conditions",
                    "Algorithm & ILR",
                    "Code & Validation",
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
              onChangeProblem={setProblemStatement}
              onChangeConstraints={setConstraintsHint}
              onChangeOptimizationGoal={setOptimizationGoal}
              onSelectPreset={handleSelectPreset}
              onSynthesize={handleSynthesize}
              onClear={handleClearInput}
            />
          ) : !currentResult ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-4 max-w-xl mx-auto my-8">
              <h2 className="text-lg font-semibold text-slate-900">
                No synthesized pipeline loaded yet
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Start in Layer 01 by describing your problem statement or choosing a template, then run the pipeline to populate all eight architectural layers.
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
                <AlgorithmSelectionView data={currentResult.algorithm} />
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
                  onSelectLang={setSelectedLang}
                  onTranslateExtraLanguage={handleTranslateExtraLanguage}
                  isTranslating={isTranslating}
                />
              )}
              {activeLayer === "validation" && (
                <ValidationEngineView
                  key={currentResult.id}
                  validation={currentResult.validation}
                  javascriptCode={currentResult.code.javascript}
                  isRunningTests={isRunningTests}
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
