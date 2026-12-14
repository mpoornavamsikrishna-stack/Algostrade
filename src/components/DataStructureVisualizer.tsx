import { useMemo } from "react";

interface DataStructureVisualizerProps {
  testName: string;
  inputArgsJson: string;
  expectedOutputJson: string;
  actualOutputJson?: string;
}

type DetectedStructure =
  | { kind: "intervals"; intervals: [number, number][] }
  | { kind: "matrix"; grid: unknown[][] }
  | { kind: "graph"; nodes: string[]; edges: [string, string][] }
  | { kind: "array"; items: unknown[]; highlightIndices: Set<number> }
  | { kind: "json"; args: unknown[] };

function tryParseJson(raw?: string): { ok: boolean; value: unknown } {
  if (!raw) return { ok: false, value: undefined };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, value: raw };
  }
}

function detectStructure(
  args: unknown[],
  outputVal: unknown
): DetectedStructure {
  // Check for interval array: [[start, end], ...]
  const intervalArg = args.find(
    (a) =>
      Array.isArray(a) &&
      a.length >= 2 &&
      a.length <= 24 &&
      a.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          typeof pair[0] === "number" &&
          typeof pair[1] === "number" &&
          pair[0] <= pair[1]
      )
  ) as [number, number][] | undefined;

  if (intervalArg) {
    return { kind: "intervals", intervals: intervalArg };
  }

  // Check for directed/undirected edge list: [[u, v], ...] where nodes are small ints/strings
  const edgeListArg = args.find(
    (a) =>
      Array.isArray(a) &&
      a.length >= 2 &&
      a.length <= 24 &&
      a.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          (typeof pair[0] === "number" || typeof pair[0] === "string") &&
          (typeof pair[1] === "number" || typeof pair[1] === "string")
      )
  ) as [string | number, string | number][] | undefined;

  if (edgeListArg) {
    const nodeSet = new Set<string>();
    const edges: [string, string][] = edgeListArg.map(([u, v]) => {
      const su = String(u);
      const sv = String(v);
      nodeSet.add(su);
      nodeSet.add(sv);
      return [su, sv];
    });
    if (nodeSet.size >= 2 && nodeSet.size <= 16) {
      return { kind: "graph", nodes: Array.from(nodeSet), edges };
    }
  }

  // Check for 2D matrix/grid
  const matrixArg = args.find(
    (a) =>
      Array.isArray(a) &&
      a.length >= 2 &&
      a.length <= 16 &&
      a.every((row) => Array.isArray(row) && row.length >= 2 && row.length <= 16)
  ) as unknown[][] | undefined;

  if (matrixArg) {
    return { kind: "matrix", grid: matrixArg };
  }

  // Check for 1D array
  const arrArg = args.find((a) => Array.isArray(a) && a.length <= 40) as
    | unknown[]
    | undefined;
  if (arrArg) {
    const highlightIndices = new Set<number>();
    if (
      Array.isArray(outputVal) &&
      outputVal.every(
        (idx) =>
          typeof idx === "number" &&
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < arrArg.length
      )
    ) {
      for (const idx of outputVal) {
        highlightIndices.add(idx as number);
      }
    } else if (
      typeof outputVal === "number" &&
      Number.isInteger(outputVal) &&
      outputVal >= 0 &&
      outputVal < arrArg.length
    ) {
      highlightIndices.add(outputVal);
    }
    return { kind: "array", items: arrArg, highlightIndices };
  }

  // String as 1D character tape
  const strArg = args.find((a) => typeof a === "string" && a.length > 0 && a.length <= 36) as
    | string
    | undefined;
  if (strArg) {
    return {
      kind: "array",
      items: strArg.split(""),
      highlightIndices: new Set<number>(),
    };
  }

  return { kind: "json", args };
}

export function DataStructureVisualizer({
  testName,
  inputArgsJson,
  expectedOutputJson,
  actualOutputJson,
}: DataStructureVisualizerProps) {
  const parsedArgs = useMemo(() => {
    const res = tryParseJson(inputArgsJson);
    return Array.isArray(res.value) ? res.value : [res.value];
  }, [inputArgsJson]);

  const parsedOutput = useMemo(() => {
    const actual = tryParseJson(actualOutputJson);
    if (actual.ok && actualOutputJson && actualOutputJson !== "Error") {
      return actual.value;
    }
    return tryParseJson(expectedOutputJson).value;
  }, [actualOutputJson, expectedOutputJson]);

  const detected = useMemo(
    () => detectStructure(parsedArgs, parsedOutput),
    [parsedArgs, parsedOutput]
  );

  return (
    <section
      aria-label={`Visual Inspector for ${testName}`}
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            Data Structure Inspector · {testName}
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically renders arrays, matrices, interval timelines, or graphs from test arguments and highlights matching output indices.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-600 tabular-nums">
          Output: <strong className="text-slate-900">{actualOutputJson || expectedOutputJson}</strong>
        </div>
      </div>

      {detected.kind === "array" && (
        <div className="space-y-3">
          {detected.items.length === 0 ? (
            <div className="text-xs text-slate-500 font-mono py-3">Empty sequence []</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {detected.items.map((item, idx) => {
                const highlighted = detected.highlightIndices.has(idx);
                return (
                  <div
                    key={idx}
                    className={`min-w-[44px] rounded-md border px-2.5 py-2 text-center font-mono transition-colors ${
                      highlighted
                        ? "border-blue-600 bg-blue-50 text-blue-900"
                        : "border-slate-200 bg-slate-50 text-slate-800"
                    }`}
                  >
                    <div className="text-[10px] text-slate-400 tabular-nums">[{idx}]</div>
                    <div className="mt-0.5 text-xs font-semibold tabular-nums">
                      {typeof item === "string" ? `"${item}"` : JSON.stringify(item)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {detected.highlightIndices.size > 0 && (
            <p className="text-xs text-blue-700">
              Highlighted cells indicate output index references ({Array.from(detected.highlightIndices).join(", ")}).
            </p>
          )}
        </div>
      )}

      {detected.kind === "matrix" && (
        <div className="overflow-x-auto">
          <table className="border-collapse font-mono text-xs tabular-nums">
            <tbody>
              {detected.grid.map((row, r) => (
                <tr key={r}>
                  <td className="pr-2 text-[10px] text-slate-400 text-right">r{r}</td>
                  {row.map((cell, c) => (
                    <td
                      key={c}
                      className="w-10 h-10 border border-slate-200 bg-slate-50 text-center text-slate-800 font-medium"
                    >
                      {JSON.stringify(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detected.kind === "intervals" && (() => {
        const minV = Math.min(...detected.intervals.map((i) => i[0]));
        const maxV = Math.max(...detected.intervals.map((i) => i[1]), minV + 1);
        const span = maxV - minV;
        return (
          <div className="space-y-2">
            {detected.intervals.map(([start, end], idx) => {
              const leftPct = ((start - minV) / span) * 100;
              const widthPct = Math.max(4, ((end - start) / span) * 100);
              return (
                <div key={idx} className="flex items-center gap-3 text-xs font-mono">
                  <span className="w-20 shrink-0 text-slate-500 tabular-nums">
                    [{start}, {end}]
                  </span>
                  <div className="relative flex-1 h-4 bg-slate-100 rounded overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 bg-blue-600/80 rounded"
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {detected.kind === "graph" && (() => {
        const W = 380;
        const H = 220;
        const cx = W / 2;
        const cy = H / 2;
        const r = 78;
        const coords = new Map<string, { x: number; y: number }>();
        detected.nodes.forEach((node, idx) => {
          const angle = (idx / detected.nodes.length) * Math.PI * 2 - Math.PI / 2;
          coords.set(node, {
            x: cx + Math.cos(angle) * r,
            y: cy + Math.sin(angle) * r,
          });
        });
        return (
          <div className="border border-slate-200 rounded-md bg-slate-50 p-3 flex justify-center">
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="max-w-full h-auto">
              {detected.edges.map(([u, v], idx) => {
                const p1 = coords.get(u);
                const p2 = coords.get(v);
                if (!p1 || !p2) return null;
                return (
                  <line
                    key={idx}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="#94A3B8"
                    strokeWidth="1.5"
                  />
                );
              })}
              {detected.nodes.map((node) => {
                const pos = coords.get(node)!;
                return (
                  <g key={node}>
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={14}
                      fill="#FFFFFF"
                      stroke="#2563EB"
                      strokeWidth="2"
                    />
                    <text
                      x={pos.x}
                      y={pos.y + 4}
                      textAnchor="middle"
                      className="fill-slate-900 font-mono text-[11px] font-semibold"
                    >
                      {node}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        );
      })()}

      {detected.kind === "json" && (
        <pre className="rounded-md bg-slate-900 p-3 text-xs font-mono text-slate-100 overflow-x-auto">
          {JSON.stringify(detected.args, null, 2)}
        </pre>
      )}
    </section>
  );
}
