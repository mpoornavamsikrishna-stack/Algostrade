import { useEffect, useState } from "react";
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  X,
} from "lucide-react";
import type {
  ExecutionTraceResult,
  IntermediateLogicLayer,
} from "../types/engine";

interface ExecutionTraceViewerProps {
  trace: ExecutionTraceResult;
  javascriptCode: string;
  ilr: IntermediateLogicLayer;
  onClose: () => void;
}

const EVENT_LABELS: Record<string, string> = {
  call: "Function Entry",
  loop: "Loop Iteration",
  branch: "Branch Check",
  step: "State Step",
  return: "Return",
};

export function ExecutionTraceViewer({
  trace,
  javascriptCode,
  ilr,
  onClose,
}: ExecutionTraceViewerProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const steps = trace.steps;
  const totalSteps = steps.length;
  const currentStep = steps[stepIdx] ?? null;
  const prevStep = stepIdx > 0 ? steps[stepIdx - 1] : null;
  const codeLines = javascriptCode.split(/\r?\n/);

  useEffect(() => {
    setStepIdx(0);
    setIsPlaying(false);
  }, [trace]);

  useEffect(() => {
    if (!isPlaying || totalSteps <= 1) return;
    const timer = setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= totalSteps) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 550);
    return () => clearInterval(timer);
  }, [isPlaying, totalSteps]);

  return (
    <section
      aria-label={`Visual Step-Through Trace for ${trace.testName}`}
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            Visual Step-Through Execution Trace · {trace.testName}
          </h4>
          <p className="text-xs text-slate-500 mt-0.5 font-mono">
            {trace.entryFunctionName}({trace.inputArgsJson}) →{" "}
            <strong className="text-slate-900">{trace.outputJson}</strong>
            {trace.truncated ? " · capped at 220 steps" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded-md cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span>Close Trace</span>
        </button>
      </div>

      {trace.error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {trace.error}
        </div>
      ) : totalSteps === 0 ? (
        <p className="text-xs text-slate-500">
          No step events were recorded for this execution.
        </p>
      ) : (
        <>
          {/* Scrubber Bar */}
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="First step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx(0);
                }}
                disabled={stepIdx === 0}
                className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronFirst className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Previous step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx((i) => Math.max(0, i - 1));
                }}
                disabled={stepIdx === 0}
                className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={isPlaying ? "Pause trace" : "Play trace"}
                onClick={() => {
                  if (stepIdx >= totalSteps - 1) setStepIdx(0);
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Play</span>
                  </>
                )}
              </button>
              <button
                type="button"
                aria-label="Next step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx((i) => Math.min(totalSteps - 1, i + 1));
                }}
                disabled={stepIdx >= totalSteps - 1}
                className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Last step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx(totalSteps - 1);
                }}
                disabled={stepIdx >= totalSteps - 1}
                className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLast className="w-3.5 h-3.5" />
              </button>
            </div>

            <input
              type="range"
              aria-label="Trace step scrubber"
              min={0}
              max={Math.max(0, totalSteps - 1)}
              value={stepIdx}
              onChange={(e) => {
                setIsPlaying(false);
                setStepIdx(Number(e.target.value));
              }}
              className="flex-1 accent-blue-600 cursor-pointer"
            />

            <div className="text-xs font-mono tabular-nums text-slate-700 shrink-0">
              Step <strong>{stepIdx + 1}</strong> / {totalSteps} · Line{" "}
              <strong>{currentStep?.lineNumber}</strong> ·{" "}
              {EVENT_LABELS[currentStep?.event ?? "step"] ?? currentStep?.event}
            </div>
          </div>

          {/* Code + Variable Watch + ILR Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Synchronized Source Code */}
            <div className="lg:col-span-7 rounded-md border border-slate-800 bg-slate-950 text-slate-100 overflow-x-auto max-h-[340px] overflow-y-auto font-mono text-xs leading-6 py-2">
              {codeLines.map((line, i) => {
                const lineNum = i + 1;
                const active = currentStep?.lineNumber === lineNum;
                return (
                  <div
                    key={lineNum}
                    className={`flex px-3 ${
                      active ? "bg-blue-600/30 text-white" : "text-slate-300"
                    }`}
                  >
                    <span
                      className={`w-9 shrink-0 select-none text-right pr-3 tabular-nums ${
                        active ? "text-blue-300 font-bold" : "text-slate-500"
                      }`}
                    >
                      {lineNum}
                    </span>
                    <span className="whitespace-pre">{line || " "}</span>
                  </div>
                );
              })}
            </div>

            {/* Live Variable Watch & ILR Context */}
            <div className="lg:col-span-5 space-y-4">
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
                  Variable State Snapshot
                </div>
                {Object.keys(currentStep?.variables ?? {}).length === 0 ? (
                  <div className="p-3 text-xs text-slate-500">
                    No active local variables at this step.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <tbody className="divide-y divide-slate-100">
                      {Object.entries(currentStep?.variables ?? {}).map(
                        ([varName, valStr]) => {
                          const prevVal = prevStep?.variables?.[varName];
                          const changed = prevStep !== null && prevVal !== valStr;
                          return (
                            <tr
                              key={varName}
                              className={changed ? "bg-amber-50/80" : "bg-white"}
                            >
                              <td className="py-1.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                                {varName}
                              </td>
                              <td className="py-1.5 px-3 text-slate-700 break-all">
                                {valStr}
                                {changed && (
                                  <span className="ml-2 font-sans text-[10px] font-semibold text-amber-700">
                                    changed
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        }
                      )}
                    </tbody>
                  </table>
                )}
              </div>

              <details className="border border-slate-200 rounded-md bg-slate-50 p-3 text-xs">
                <summary className="font-semibold text-slate-800 cursor-pointer">
                  ILR Pseudocode Reference ({ilr.steps.length} steps)
                </summary>
                <pre className="mt-2 rounded bg-slate-900 p-2.5 text-[11px] font-mono text-slate-100 overflow-x-auto max-h-40">
                  {ilr.pseudocode}
                </pre>
              </details>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
