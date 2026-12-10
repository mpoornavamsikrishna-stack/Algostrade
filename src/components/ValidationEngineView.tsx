import { useState } from "react";
import { AlertCircle, CheckCircle2, Play, Plus, Trash2 } from "lucide-react";
import type { TestCaseSpec, ValidationLayer } from "../types/engine";

interface ValidationEngineViewProps {
  validation: ValidationLayer;
  javascriptCode: string;
  isRunningTests: boolean;
  onUpdateJsCode: (code: string) => void;
  onRunTests: (testCases: TestCaseSpec[], jsCode: string) => Promise<void>;
}

export function ValidationEngineView({
  validation,
  javascriptCode,
  isRunningTests,
  onUpdateJsCode,
  onRunTests,
}: ValidationEngineViewProps) {
  const [testCases, setTestCases] = useState<TestCaseSpec[]>(
    validation.testCases
  );
  const [newName, setNewName] = useState("");
  const [newArgs, setNewArgs] = useState("[]");
  const [newExpected, setNewExpected] = useState("null");
  const [showSandboxCode, setShowSandboxCode] = useState(false);

  const results = validation.executionResults ?? [];
  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = results.length;
  const totalRuntimeMs = results.reduce((acc, r) => acc + r.durationMs, 0);

  const handleAddCase = () => {
    if (!newName.trim()) return;
    const added: TestCaseSpec = {
      id: `custom_${Date.now().toString(36)}`,
      name: newName.trim(),
      category: "edge",
      inputArgsJson: newArgs.trim() || "[]",
      expectedOutputJson: newExpected.trim() || "null",
      explanation: "User-defined custom test case",
    };
    const next = [...testCases, added];
    setTestCases(next);
    setNewName("");
    void onRunTests(next, javascriptCode);
  };

  const handleRemoveCase = (id: string) => {
    const next = testCases.filter((t) => t.id !== id);
    setTestCases(next);
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Layer 07 · Testing and Validation Engine
          </p>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
            Correctness, Edge Cases, and Live Verification
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Executes the synthesized <span className="font-mono text-slate-800">{validation.entryFunctionName}</span> implementation inside an isolated sandbox against nominal, boundary, edge, and stress inputs.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSandboxCode((v) => !v)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showSandboxCode ? "Hide Sandbox Code" : "Edit Sandbox Code"}
          </button>
          <button
            type="button"
            disabled={isRunningTests}
            onClick={() => onRunTests(testCases, javascriptCode)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{isRunningTests ? "Executing..." : "Run Validation"}</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">
            Verification Outcome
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
            Cumulative Execution Time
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

      {/* Optional Editable JS Sandbox */}
      {showSandboxCode && (
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Live JavaScript Execution Harness
            </h3>
            <span className="text-xs text-slate-500">
              Modify code and click Run Validation to verify behavior
            </span>
          </div>
          <textarea
            rows={10}
            value={javascriptCode}
            onChange={(e) => onUpdateJsCode(e.target.value)}
            className="w-full rounded-md border border-slate-800 bg-slate-900 p-3.5 text-xs font-mono text-slate-100 leading-6 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </section>
      )}

      {/* Test Suite Table */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Executed Test Matrix ({testCases.length})
        </h3>
        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Test Case</th>
                <th className="py-2.5 px-4">Inputs (JSON Args)</th>
                <th className="py-2.5 px-4">Expected</th>
                <th className="py-2.5 px-4">Actual</th>
                <th className="py-2.5 px-4 text-right">Time</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-3 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {testCases.map((tc) => {
                const res = results.find((r) => r.id === tc.id);
                return (
                  <tr key={tc.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-4 min-w-[180px]">
                      <div className="font-medium text-slate-900 text-xs">
                        {tc.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 capitalize">
                        {tc.category} · {tc.explanation}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-800 max-w-[200px] break-all">
                      {tc.inputArgsJson}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-800 max-w-[160px] break-all">
                      {tc.expectedOutputJson}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-800 max-w-[180px] break-all">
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
                        <span className="text-xs text-slate-500">Pending</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${tc.name}`}
                        onClick={() => handleRemoveCase(tc.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add Custom Test Case */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Add Custom Test Case
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Test Name
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Negative values check"
              className="w-full h-9 rounded-md border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Arguments JSON Array
            </label>
            <input
              type="text"
              value={newArgs}
              onChange={(e) => setNewArgs(e.target.value)}
              placeholder="[[-3, 4, 3, 90], 0]"
              className="w-full h-9 rounded-md border border-slate-300 px-3 text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Expected Output JSON
            </label>
            <input
              type="text"
              value={newExpected}
              onChange={(e) => setNewExpected(e.target.value)}
              placeholder="[0, 2]"
              className="w-full h-9 rounded-md border border-slate-300 px-3 text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              disabled={!newName.trim() || isRunningTests}
              onClick={handleAddCase}
              className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add & Run</span>
            </button>
          </div>
        </div>
      </section>

      {/* Performance & Invariants */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Performance & Scaling Evaluation
          </h3>
          <p className="text-sm text-slate-700 leading-relaxed">
            {validation.performanceNotes}
          </p>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Correctness Invariants Verified
          </h3>
          <ul className="divide-y divide-slate-100 text-sm text-slate-700">
            {validation.invariantChecks.map((check, i) => (
              <li key={i} className="py-2 first:pt-0 last:pb-0 leading-relaxed">
                {check}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
