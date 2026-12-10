import { ArrowRight, Play, RotateCcw } from "lucide-react";
import { PROBLEM_PRESETS, type ProblemPreset } from "../data/presets";

interface LayerInputViewProps {
  problemStatement: string;
  constraintsHint: string;
  optimizationGoal: string;
  isSynthesizing: boolean;
  onChangeProblem: (val: string) => void;
  onChangeConstraints: (val: string) => void;
  onChangeOptimizationGoal: (val: string) => void;
  onSelectPreset: (preset: ProblemPreset) => void;
  onSynthesize: () => void;
  onClear: () => void;
}

const OPTIMIZATION_GOALS = [
  "Balanced time and space",
  "Optimal Time",
  "Minimal Memory",
  "Maximum Readability",
];

export function LayerInputView({
  problemStatement,
  constraintsHint,
  optimizationGoal,
  isSynthesizing,
  onChangeProblem,
  onChangeConstraints,
  onChangeOptimizationGoal,
  onSelectPreset,
  onSynthesize,
  onClear,
}: LayerInputViewProps) {
  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-slate-500">
          Layer 01 · Problem Statement Input
        </p>
        <h1 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Describe the algorithmic problem to synthesize
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-2xl leading-relaxed">
          Provide any natural-language specification, business rule, or computational task. The engine parses inputs and outputs, selects logic constructs and data structures, compiles a language-independent representation, generates multi-language code, and runs live validation tests.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Input Form */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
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
            <button
              type="button"
              onClick={onClear}
              disabled={isSynthesizing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={onSynthesize}
              disabled={isSynthesizing || !problemStatement.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Play className="w-4 h-4" />
              <span>
                {isSynthesizing ? "Synthesizing Pipeline..." : "Run Pipeline"}
              </span>
            </button>
          </div>
        </div>

        {/* Benchmark Presets */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Benchmark Problem Library
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {PROBLEM_PRESETS.length} templates
            </span>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white overflow-hidden">
            {PROBLEM_PRESETS.map((preset) => {
              const isSelected =
                problemStatement.trim() === preset.problemStatement.trim();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset)}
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
