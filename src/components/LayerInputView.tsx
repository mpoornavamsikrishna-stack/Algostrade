import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Code2,
  FileText,
  HelpCircle,
  Info,
  Play,
  RotateCcw,
  Upload,
} from "lucide-react";
import { PROBLEM_PRESETS, type ProblemPreset } from "../data/presets";
import type {
  ClarificationResult,
  ScopeCheckResult,
  SubProblemSuggestion,
} from "../types/engine";

interface LayerInputViewProps {
  problemStatement: string;
  constraintsHint: string;
  optimizationGoal: string;
  isSynthesizing: boolean;
  isDecompiling: boolean;
  isClarifying: boolean;
  isCheckingScope: boolean;
  clarification: ClarificationResult | null;
  clarificationAnswers: Record<string, string>;
  scopeCheck: ScopeCheckResult | null;
  onChangeProblem: (val: string) => void;
  onChangeConstraints: (val: string) => void;
  onChangeOptimizationGoal: (val: string) => void;
  onSelectPreset: (preset: ProblemPreset) => void;
  onClarify: () => void;
  onChangeClarificationAnswer: (id: string, val: string) => void;
  onDismissClarification: () => void;
  onDismissScopeCheck: () => void;
  onSelectSubProblem: (sub: SubProblemSuggestion) => void;
  onProceedOutOfScope: () => void;
  onImportSnapshot: (file: File) => void;
  onSynthesize: () => void;
  onDecompile: (sourceCode: string, sourceLanguage: string) => void;
  onClear: () => void;
}

const OPTIMIZATION_GOALS = [
  "Balanced time and space",
  "Optimal Time",
  "Minimal Memory",
  "Maximum Readability",
];

const DECOMPILE_LANGUAGES = [
  "auto",
  "Python",
  "JavaScript",
  "TypeScript",
  "Java",
  "C++",
  "C",
];

const SAMPLE_DECOMPILE_SNIPPET = `def max_subarray(nums):
    best = nums[0]
    cur = nums[0]
    for x in nums[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    return best`;

export function LayerInputView({
  problemStatement,
  constraintsHint,
  optimizationGoal,
  isSynthesizing,
  isDecompiling,
  isClarifying,
  isCheckingScope,
  clarification,
  clarificationAnswers,
  scopeCheck,
  onChangeProblem,
  onChangeConstraints,
  onChangeOptimizationGoal,
  onSelectPreset,
  onClarify,
  onChangeClarificationAnswer,
  onDismissClarification,
  onDismissScopeCheck,
  onSelectSubProblem,
  onProceedOutOfScope,
  onImportSnapshot,
  onSynthesize,
  onDecompile,
  onClear,
}: LayerInputViewProps) {
  const [inputMode, setInputMode] = useState<"problem" | "decompile">(
    "problem"
  );
  const [sourceCode, setSourceCode] = useState<string>("");
  const [sourceLanguage, setSourceLanguage] = useState<string>("auto");
  const snapshotInputRef = useRef<HTMLInputElement | null>(null);

  const busy = isSynthesizing || isDecompiling || isClarifying || isCheckingScope;

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-slate-500">
          Layer 01 · Problem Statement Input &amp; Reverse Decompiler
        </p>
        <h1 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Synthesize or reverse-engineer deterministic algorithms
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
          Provide an algorithmic specification with deterministic, JSON-serializable inputs and outputs—or paste existing code to decompile it into formal requirements, ILR, multi-language implementations, and a QuickJS-verified oracle suite.
        </p>
        <p className="mt-2 text-xs text-slate-500 max-w-3xl leading-relaxed">
          Execution scope: designed for pure algorithmic functions. Stateful systems, classes with side effects, filesystem or network I/O, and multi-module applications are outside execution scope.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Input Form */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            {/* Mode Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div
                role="tablist"
                aria-label="Input mode"
                className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === "problem"}
                  onClick={() => setInputMode("problem")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    inputMode === "problem"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Describe Problem</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === "decompile"}
                  onClick={() => setInputMode("decompile")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    inputMode === "decompile"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Decompile Code</span>
                </button>
              </div>

              {inputMode === "decompile" && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceCode(SAMPLE_DECOMPILE_SNIPPET);
                    setSourceLanguage("Python");
                  }}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  Load sample snippet
                </button>
              )}
            </div>

            {inputMode === "problem" ? (
              <>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      htmlFor="problem-statement-input"
                      className="block text-sm font-semibold text-slate-900"
                    >
                      Problem Statement
                    </label>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {problemStatement.length} / 6000 chars
                    </span>
                  </div>
                  <textarea
                    id="problem-statement-input"
                    rows={7}
                    value={problemStatement}
                    onChange={(e) => onChangeProblem(e.target.value)}
                    placeholder="Example: Given a directed acyclic graph of tasks with dependencies, determine a valid execution order or report if a cycle prevents completion..."
                    className="w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 leading-relaxed"
                  />
                </div>

                <div>
                  <label
                    htmlFor="constraints-hint-input"
                    className="block text-sm font-semibold text-slate-900 mb-2"
                  >
                    Constraints and Edge-Case Context{" "}
                    <span className="font-normal text-slate-500">(Optional)</span>
                  </label>
                  <input
                    id="constraints-hint-input"
                    type="text"
                    value={constraintsHint}
                    onChange={(e) => onChangeConstraints(e.target.value)}
                    placeholder="e.g., Input size up to 100,000 items; handle empty arrays and negative numbers"
                    className="w-full rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>

                <div>
                  <span className="block text-sm font-semibold text-slate-900 mb-2">
                    Optimization Priority
                  </span>
                  <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg">
                    {OPTIMIZATION_GOALS.map((goal) => {
                      const active = optimizationGoal === goal;
                      return (
                        <button
                          key={goal}
                          type="button"
                          onClick={() => onChangeOptimizationGoal(goal)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? "bg-white text-slate-900 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {goal}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClear}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClarify}
                      disabled={busy || !problemStatement.trim()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>
                        {isClarifying ? "Checking Clarity..." : "Clarify Assumptions"}
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={onSynthesize}
                    disabled={busy || !problemStatement.trim()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Play className="w-4 h-4" />
                    <span>
                      {isCheckingScope
                        ? "Checking Scope..."
                        : isSynthesizing
                        ? "Synthesizing Pipeline..."
                        : "Run Pipeline"}
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label
                    htmlFor="decompile-language-select"
                    className="text-sm font-semibold text-slate-900"
                  >
                    Source Language
                  </label>
                  <select
                    id="decompile-language-select"
                    value={sourceLanguage}
                    onChange={(e) => setSourceLanguage(e.target.value)}
                    className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                  >
                    {DECOMPILE_LANGUAGES.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang === "auto" ? "Auto-detect language" : lang}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      htmlFor="decompile-source-input"
                      className="block text-sm font-semibold text-slate-900"
                    >
                      Paste Existing Function Source
                    </label>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {sourceCode.length} / 15000 chars
                    </span>
                  </div>
                  <textarea
                    id="decompile-source-input"
                    rows={10}
                    value={sourceCode}
                    onChange={(e) => setSourceCode(e.target.value)}
                    placeholder="Paste a function in Python, JavaScript, TypeScript, Java, C++, or C to extract its specification, ILR pseudocode, Big-O complexity, cross-language equivalents, and verified QuickJS oracle tests..."
                    className="w-full rounded-md border border-slate-300 bg-slate-950 px-3.5 py-3 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 leading-6"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSourceCode("")}
                    disabled={busy || !sourceCode}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear Code</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDecompile(sourceCode, sourceLanguage)}
                    disabled={busy || sourceCode.trim().length < 5}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Code2 className="w-4 h-4" />
                    <span>
                      {isDecompiling
                        ? "Decompiling & Verifying..."
                        : "Decompile & Verify"}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Clarification & Assumptions Panel */}
          {clarification && inputMode === "problem" && (
            <section
              aria-label="Clarifying Questions and Assumptions"
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    {clarification.isClear
                      ? "Specification Check: Assumptions Confirmed"
                      : "Clarifying Questions & Inferred Assumptions"}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Confirm or adjust defaults below before running the synthesis pipeline.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onDismissClarification}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>

              {clarification.scopeWarning && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                  <strong>Scope notice:</strong> {clarification.scopeWarning}
                </div>
              )}

              {clarification.questions.length > 0 && (
                <div className="space-y-3">
                  {clarification.questions.map((q) => (
                    <div key={q.id} className="space-y-1">
                      <label
                        htmlFor={`clarify_${q.id}`}
                        className="block text-xs font-medium text-slate-800"
                      >
                        {q.question}
                      </label>
                      <input
                        id={`clarify_${q.id}`}
                        type="text"
                        value={clarificationAnswers[q.id] ?? q.suggestedDefault}
                        onChange={(e) =>
                          onChangeClarificationAnswer(q.id, e.target.value)
                        }
                        className="w-full h-9 rounded-md border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}

              {clarification.inferredAssumptions.length > 0 && (
                <div className="border-t border-slate-100 pt-3">
                  <div className="text-xs font-semibold text-slate-700 mb-1.5">
                    Default Assumptions Applied
                  </div>
                  <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                    {clarification.inferredAssumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Automatic Out-of-Scope Sub-Problem Extractor */}
          {scopeCheck?.isOutOfScope && inputMode === "problem" && (
            <section
              aria-label="Out-of-Scope Algorithmic Sub-Problem Extractor"
              className="bg-amber-50/60 border border-amber-300 rounded-lg p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Broad System Detected — Select an Algorithmic Sub-Problem
                    </h2>
                    <p className="mt-1 text-xs text-slate-700 leading-relaxed">
                      {scopeCheck.reason ||
                        "This request describes a multi-module product or system rather than a single pure function. Pick one of the extracted algorithmic cores below for fast, oracle-verified synthesis:"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDismissScopeCheck}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>

              {scopeCheck.subProblems.length > 0 && (
                <div className="space-y-2.5">
                  {scopeCheck.subProblems.map((sub) => (
                    <div
                      key={sub.id}
                      className="bg-white border border-amber-200 rounded-md p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-semibold text-slate-900">
                          {sub.title}
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {sub.problemStatement}
                        </p>
                        {sub.constraintsHint && (
                          <p className="text-[11px] font-mono text-slate-500">
                            {sub.constraintsHint}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectSubProblem(sub)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Load &amp; Synthesize</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-amber-200/70">
                <button
                  type="button"
                  onClick={onProceedOutOfScope}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer"
                >
                  Synthesize Original Prompt Anyway
                </button>
              </div>
            </section>
          )}

          {/* Privacy Notice */}
          <div className="flex items-start gap-2 text-xs text-slate-500 px-1 leading-relaxed">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
            <span>
              Privacy note: Problem statements and pasted code snippets are sent to the configured server-side AI provider for analysis. The last 8 runs are saved locally in your browser&apos;s localStorage.
            </span>
          </div>
        </div>

        {/* Benchmark Presets & Snapshot Import */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Benchmark Problem Library
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {PROBLEM_PRESETS.length} templates
              </span>
            </div>

            <div>
              <input
                ref={snapshotInputRef}
                type="file"
                accept=".json,.algosynth.json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    onImportSnapshot(f);
                    e.target.value = "";
                  }
                }}
              />
              <button
                type="button"
                onClick={() => snapshotInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import .algosynth.json</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white overflow-hidden">
            {PROBLEM_PRESETS.map((preset) => {
              const isSelected =
                problemStatement.trim() === preset.problemStatement.trim();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setInputMode("problem");
                    onSelectPreset(preset);
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                    isSelected
                      ? "bg-blue-50/70"
                      : "hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {preset.title}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {preset.domain} · {preset.optimizationGoal}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {preset.problemStatement}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
