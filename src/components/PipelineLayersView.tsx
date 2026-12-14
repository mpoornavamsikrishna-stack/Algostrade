import { CodeBlock } from "./CodeBlock";
import { ComplexityVisualizer } from "./ComplexityVisualizer";
import { formatOpsCount, parseComplexity } from "../utils/complexity";
import type {
  AlgorithmSelectionLayer,
  AlternativeApproach,
  ArenaBenchmarkEntry,
  IntermediateLogicLayer,
  LogicIdentificationLayer,
  MeasuredComplexityPoint,
  ProblemAnalysisLayer,
  SafeScaleLimitReport,
} from "../types/engine";

/* -------------------------------------------------------------------------- */
/* Layer 02: Problem Analysis Engine                                          */
/* -------------------------------------------------------------------------- */

export function ProblemAnalysisView({ data }: { data: ProblemAnalysisLayer }) {
  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-slate-500">
          Layer 02 · Problem Analysis Engine · {data.problemDomain}
        </p>
        <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
          {data.title}
        </h2>
        <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
          {data.summary}
        </p>
      </div>

      {/* Inputs Specification Table */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Input Parameters ({data.inputs.length})
        </h3>
        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Parameter</th>
                <th className="py-2.5 px-4">Abstract Type</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4">Value Constraints</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.inputs.map((inp, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                    {inp.name}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-blue-700 whitespace-nowrap">
                    {inp.type}
                  </td>
                  <td className="py-3 px-4 text-slate-700 leading-relaxed">
                    {inp.description}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 leading-relaxed">
                    {inp.constraints}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Output Specification */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <h3 className="text-sm font-semibold text-slate-900">
          Expected Output Specification
        </h3>
        <div className="mt-3 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-6">
          <span className="font-mono text-xs font-semibold text-blue-700 shrink-0">
            {data.output.type}
          </span>
          <p className="text-sm text-slate-700 leading-relaxed">
            {data.output.description}
          </p>
        </div>
      </section>

      {/* Constraints & Edge Cases */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Assumptions and Invariants
          </h3>
          <ul className="divide-y divide-slate-100 text-sm text-slate-700">
            {data.assumptionsAndConstraints.map((item, i) => (
              <li key={i} className="py-2.5 first:pt-0 last:pb-0 leading-relaxed">
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Extracted Edge Cases
          </h3>
          <ul className="divide-y divide-slate-100 text-sm text-slate-700">
            {data.edgeCasesIdentified.map((edge, i) => (
              <li key={i} className="py-2.5 first:pt-0 last:pb-0 leading-relaxed">
                {edge}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Layer 03: Logic Identification Engine                                      */
/* -------------------------------------------------------------------------- */

const KIND_LABELS: Record<string, string> = {
  sequence: "Sequence",
  condition: "Condition",
  loop: "Iteration Loop",
  recursion: "Recursion",
  state_transition: "State Transition",
  early_exit: "Early Exit",
};

export function LogicIdentificationView({
  data,
}: {
  data: LogicIdentificationLayer;
}) {
  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-slate-500">
          Layer 03 · Logic Identification Engine
        </p>
        <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
          {data.primaryParadigm}
        </h2>
        <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
          {data.controlFlowSummary}
        </p>
      </div>

      {/* Control Constructs */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Control-Flow Constructs ({data.constructs.length})
        </h3>
        <div className="border border-slate-200 rounded-lg bg-white divide-y divide-slate-200">
          {data.constructs.map((c, idx) => (
            <div key={idx} className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-3">
                <div className="text-xs font-medium text-blue-700">
                  {KIND_LABELS[c.kind] ?? c.kind}
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {c.label}
                </div>
              </div>
              <div className="md:col-span-4 font-mono text-xs bg-slate-50 border border-slate-200 rounded px-3 py-2 text-slate-800 self-start">
                {c.rule}
              </div>
              <div className="md:col-span-5 text-sm text-slate-600 leading-relaxed">
                {c.rationale}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Branching & Conditions Table */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Decision Conditions and Branch Actions
        </h3>
        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Boolean Condition</th>
                <th className="py-2.5 px-4">When True</th>
                <th className="py-2.5 px-4">When False</th>
                <th className="py-2.5 px-4">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.conditions.map((cond, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70 align-top">
                  <td className="py-3 px-4 font-mono text-xs text-slate-900 font-medium">
                    {cond.condition}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 leading-relaxed">
                    {cond.trueAction}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 leading-relaxed">
                    {cond.falseAction}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 leading-relaxed">
                    {cond.purpose}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Termination Guarantee */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <h3 className="text-sm font-semibold text-slate-900">
          Termination Guarantee
        </h3>
        <p className="mt-2 text-sm text-slate-700 leading-relaxed">
          {data.terminationGuarantee}
        </p>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Layer 04: Algorithm Selection Engine                                       */
/* -------------------------------------------------------------------------- */

export function AlgorithmSelectionView({
  data,
  measuredBenchmarks,
  arenaBenchmarks,
  scaleLimit,
  onMeasureRuntime,
  onFindScaleLimit,
  onBenchmarkAlternative,
  benchmarkingAltName,
  isMeasuringRuntime,
  isFindingScaleLimit,
}: {
  data: AlgorithmSelectionLayer;
  measuredBenchmarks?: MeasuredComplexityPoint[];
  arenaBenchmarks?: ArenaBenchmarkEntry[];
  scaleLimit?: SafeScaleLimitReport;
  onMeasureRuntime?: () => Promise<void>;
  onFindScaleLimit?: () => Promise<void>;
  onBenchmarkAlternative?: (alt: AlternativeApproach) => Promise<void>;
  benchmarkingAltName?: string | null;
  isMeasuringRuntime?: boolean;
  isFindingScaleLimit?: boolean;
}) {
  const scaleBenchmarks = [10, 100, 1000, 10000];
  const comparisonRows = [
    {
      name: data.selectedAlgorithm,
      isSelected: true,
      timeNotation: data.timeComplexity,
      spaceNotation: data.spaceComplexity,
      parsedTime: parseComplexity(data.timeComplexity),
      parsedSpace: parseComplexity(data.spaceComplexity),
    },
    ...data.alternativesConsidered.map((alt) => ({
      name: alt.name,
      isSelected: false,
      timeNotation: alt.timeComplexity,
      spaceNotation: alt.spaceComplexity,
      parsedTime: parseComplexity(alt.timeComplexity),
      parsedSpace: parseComplexity(alt.spaceComplexity),
    })),
  ];

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-slate-500">
          Layer 04 · Algorithm Selection Engine
        </p>
        <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
          {data.selectedAlgorithm}
        </h2>
        <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
          {data.selectionRationale}
        </p>
      </div>

      {/* Complexity Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">
            Time Complexity
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.timeComplexity}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">
            Space Complexity
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.spaceComplexity}
          </div>
        </div>
      </div>

      {/* Interactive Complexity Growth Visualizer */}
      <ComplexityVisualizer
        algorithmName={data.selectedAlgorithm}
        timeComplexity={data.timeComplexity}
        spaceComplexity={data.spaceComplexity}
        alternatives={data.alternativesConsidered}
        measuredBenchmarks={measuredBenchmarks}
        arenaBenchmarks={arenaBenchmarks}
        scaleLimit={scaleLimit}
        onMeasureRuntime={onMeasureRuntime}
        onFindScaleLimit={onFindScaleLimit}
        isMeasuringRuntime={isMeasuringRuntime}
        isFindingScaleLimit={isFindingScaleLimit}
      />

      {/* At-Scale Growth Comparison Table */}
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            At-Scale Time &amp; Space Projection Matrix
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Estimated relative time operations (T) and memory units (S) across benchmark input sizes n.
          </p>
        </div>
        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Algorithm</th>
                <th className="py-2.5 px-4">Asymptotic Bounds</th>
                {scaleBenchmarks.map((nVal) => (
                  <th
                    key={nVal}
                    className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap"
                  >
                    n = {nVal.toLocaleString()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {comparisonRows.map((row, idx) => (
                <tr
                  key={idx}
                  className={
                    row.isSelected
                      ? "bg-blue-50/35 align-top"
                      : "hover:bg-slate-50/70 align-top"
                  }
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">
                      {row.name}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      {row.isSelected ? "Selected Approach" : "Evaluated Alternative"}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                    <div className="text-blue-700">
                      T: {row.timeNotation}
                    </div>
                    <div className="mt-0.5 text-emerald-700">
                      S: {row.spaceNotation}
                    </div>
                  </td>
                  {scaleBenchmarks.map((nVal) => (
                    <td
                      key={nVal}
                      className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap"
                    >
                      <div className="text-slate-900">
                        {formatOpsCount(row.parsedTime.evaluate(nVal))} ops
                      </div>
                      <div className="mt-0.5 text-slate-500">
                        {formatOpsCount(row.parsedSpace.evaluate(nVal))} units
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Data Structures */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Selected Data Structures
        </h3>
        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Data Structure</th>
                <th className="py-2.5 px-4">Role in Algorithm</th>
                <th className="py-2.5 px-4">Primary Operations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.dataStructures.map((ds, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70 align-top">
                  <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                    {ds.name}
                  </td>
                  <td className="py-3 px-4 text-slate-700 leading-relaxed">
                    {ds.role}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">
                    {ds.operationsUsed.join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Alternatives Comparison */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Alternative Approaches Evaluated
          </h3>
          {onBenchmarkAlternative && (
            <span className="text-xs text-slate-500">
              Compile any alternative into JS to benchmark head-to-head in QuickJS above
            </span>
          )}
        </div>
        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Approach</th>
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-4">Space</th>
                <th className="py-2.5 px-4">Trade-Off Analysis</th>
                {onBenchmarkAlternative && (
                  <th className="py-2.5 px-4 text-right">Arena</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.alternativesConsidered.map((alt, idx) => {
                const alreadyBenchmarked = arenaBenchmarks?.some(
                  (b) => b.name === alt.name
                );
                const isRunningThis = benchmarkingAltName === alt.name;
                return (
                  <tr key={idx} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {alt.name}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {alt.timeComplexity}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {alt.spaceComplexity}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 leading-relaxed">
                      {alt.tradeOff}
                    </td>
                    {onBenchmarkAlternative && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={Boolean(benchmarkingAltName)}
                          onClick={() => void onBenchmarkAlternative(alt)}
                          className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer disabled:opacity-50 ${
                            alreadyBenchmarked
                              ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {isRunningThis
                            ? "Compiling..."
                            : alreadyBenchmarked
                            ? "Re-Benchmark"
                            : "Arena Benchmark"}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Layer 05: Intermediate Logic Representation (ILR)                          */
/* -------------------------------------------------------------------------- */

const OP_COLORS: Record<string, string> = {
  INIT: "text-sky-300",
  ASSIGN: "text-slate-300",
  IF: "text-amber-300",
  ELSE_IF: "text-amber-300",
  ELSE: "text-amber-300",
  LOOP_FOR: "text-violet-300",
  LOOP_WHILE: "text-violet-300",
  CALL: "text-cyan-300",
  RETURN: "text-emerald-300",
};

export function IntermediateLogicView({
  data,
}: {
  data: IntermediateLogicLayer;
}) {
  const sigParams = data.parameters
    .map((p) => `${p.name}: ${p.abstractType}`)
    .join(", ");

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-slate-500">
          Layer 05 · Intermediate Logic Representation
        </p>
        <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 font-mono">
          {data.functionName}({sigParams}) → {data.returnType}
        </h2>
        <p className="mt-2 text-sm text-slate-600 max-w-3xl leading-relaxed">
          Structured, language-independent operational representation bridging control logic and target language syntax.
        </p>
      </div>

      {/* State & Variables */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Abstract State Variables
        </h3>
        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Identifier</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Initial Value</th>
                <th className="py-2.5 px-4">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.variables.map((v, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900">
                    {v.name}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-blue-700">
                    {v.abstractType}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-700">
                    {v.initialValue}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    {v.role}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Structured ILR Step Sequence */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Structured Operation Graph ({data.steps.length} operations)
        </h3>
        <div className="rounded-lg border border-slate-800 bg-slate-900 text-slate-100 overflow-x-auto">
          <table className="w-full border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <th className="py-2.5 px-4 text-right w-12">Step</th>
                <th className="py-2.5 px-4 text-left w-28">Opcode</th>
                <th className="py-2.5 px-4 text-left">Operation</th>
                <th className="py-2.5 px-4 text-left">Semantic Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {data.steps.map((step) => (
                <tr key={step.stepNumber} className="hover:bg-slate-800/40">
                  <td className="py-2.5 px-4 text-right text-slate-500 tabular-nums">
                    {String(step.stepNumber).padStart(2, "0")}
                  </td>
                  <td
                    className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
                      OP_COLORS[step.op] ?? "text-slate-300"
                    }`}
                  >
                    {step.op}
                  </td>
                  <td className="py-2.5 px-4 text-slate-100 whitespace-pre">
                    <span
                      style={{
                        paddingLeft: `${Math.min(step.indentLevel, 5) * 18}px`,
                      }}
                    >
                      {step.statement}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-400 font-sans text-xs">
                    {step.annotation}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Formal Pseudocode */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Formal Language-Independent Pseudocode
        </h3>
        <CodeBlock
          code={data.pseudocode}
          languageLabel="Pseudocode"
          fileName={`${data.functionName}.pseudo.txt`}
        />
      </section>
    </div>
  );
}
