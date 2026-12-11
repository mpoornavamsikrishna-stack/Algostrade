import { useMemo, useState } from "react";
import type { MouseEvent } from "react";
import type { AlternativeApproach } from "../types/engine";
import {
  REFERENCE_COMPLEXITIES,
  formatInputN,
  formatOpsCount,
  parseComplexity,
} from "../utils/complexity";

interface ComplexityVisualizerProps {
  algorithmName: string;
  timeComplexity: string;
  spaceComplexity: string;
  alternatives?: AlternativeApproach[];
  compact?: boolean;
}

interface CurveSeries {
  id: string;
  label: string;
  notation: string;
  color: string;
  dashed: boolean;
  strokeWidth: number;
  evaluate: (n: number) => number;
}

const PRESET_MAX_N = [25, 100, 1000, 10000];
const SAMPLE_POINTS = 48;

export function ComplexityVisualizer({
  algorithmName,
  timeComplexity,
  spaceComplexity,
  alternatives = [],
  compact = false,
}: ComplexityVisualizerProps) {
  const parsedTime = useMemo(() => parseComplexity(timeComplexity), [timeComplexity]);
  const parsedSpace = useMemo(() => parseComplexity(spaceComplexity), [spaceComplexity]);

  const isExponentialOrFactorial =
    parsedTime.growthClass === "Exponential" ||
    parsedTime.growthClass === "Factorial";

  const [maxN, setMaxN] = useState<number>(isExponentialOrFactorial ? 25 : 1000);
  const [scaleMode, setScaleMode] = useState<"linear" | "log">("log");
  const [showTime, setShowTime] = useState<boolean>(true);
  const [showSpace, setShowSpace] = useState<boolean>(true);
  const [showAlternatives, setShowAlternatives] = useState<boolean>(
    alternatives.length > 0 && !compact
  );
  const [showReferences, setShowReferences] = useState<boolean>(!compact);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Build active curve series
  const seriesList = useMemo<CurveSeries[]>(() => {
    const list: CurveSeries[] = [];

    if (showReferences) {
      for (const ref of REFERENCE_COMPLEXITIES) {
        list.push({
          id: ref.id,
          label: `Ref ${ref.label}`,
          notation: ref.label,
          color: "#94A3B8",
          dashed: true,
          strokeWidth: 1.25,
          evaluate: ref.evaluate,
        });
      }
    }

    if (showAlternatives) {
      const altColors = ["#D97706", "#7C3AED", "#64748B"];
      alternatives.slice(0, 3).forEach((alt, idx) => {
        const parsedAlt = parseComplexity(alt.timeComplexity);
        list.push({
          id: `alt_${idx}`,
          label: alt.name,
          notation: alt.timeComplexity,
          color: altColors[idx % altColors.length],
          dashed: true,
          strokeWidth: 1.75,
          evaluate: parsedAlt.evaluate,
        });
      });
    }

    if (showSpace) {
      list.push({
        id: "space",
        label: "Space Complexity",
        notation: spaceComplexity,
        color: "#059669",
        dashed: true,
        strokeWidth: 2.25,
        evaluate: parsedSpace.evaluate,
      });
    }

    if (showTime) {
      list.push({
        id: "time",
        label: "Time Complexity",
        notation: timeComplexity,
        color: "#2563EB",
        dashed: false,
        strokeWidth: 2.75,
        evaluate: parsedTime.evaluate,
      });
    }

    return list;
  }, [
    showReferences,
    showAlternatives,
    showSpace,
    showTime,
    alternatives,
    spaceComplexity,
    timeComplexity,
    parsedSpace,
    parsedTime,
  ]);

  // Sample X-axis values from 1 to maxN
  const xSamples = useMemo(() => {
    const pts: number[] = [];
    for (let i = 0; i <= SAMPLE_POINTS; i++) {
      const ratio = i / SAMPLE_POINTS;
      const val = Math.max(1, Math.round(1 + ratio * (maxN - 1)));
      pts.push(val);
    }
    return pts;
  }, [maxN]);

  // Evaluate Y values for every series
  const { evaluatedSeries, yMin, yMax } = useMemo(() => {
    let minV = Infinity;
    let maxV = 1;

    const evaluated = seriesList.map((s) => {
      const values = xSamples.map((n) => {
        const rawV = Math.max(1, s.evaluate(n));
        if (rawV < minV) minV = rawV;
        if (rawV > maxV) maxV = rawV;
        return rawV;
      });
      return { ...s, values };
    });

    if (!Number.isFinite(minV)) minV = 1;
    if (maxV <= minV) maxV = minV * 10;

    return { evaluatedSeries: evaluated, yMin: minV, yMax: maxV };
  }, [seriesList, xSamples]);

  // SVG coordinate layout
  const W = 760;
  const H = 310;
  const PAD_L = 68;
  const PAD_R = 24;
  const PAD_T = 20;
  const PAD_B = 42;
  const PLOT_W = W - PAD_L - PAD_R;
  const PLOT_H = H - PAD_T - PAD_B;

  const toX = (idx: number) => PAD_L + (idx / SAMPLE_POINTS) * PLOT_W;

  const toY = (val: number) => {
    const clamped = Math.max(1, val);
    if (scaleMode === "log") {
      const logMin = Math.log10(Math.max(1, yMin));
      const logMax = Math.log10(Math.max(10, yMax));
      const span = Math.max(1e-6, logMax - logMin);
      const norm = (Math.log10(clamped) - logMin) / span;
      return PAD_T + PLOT_H - Math.min(1, Math.max(0, norm)) * PLOT_H;
    }
    const span = Math.max(1, yMax - 0);
    const norm = clamped / span;
    return PAD_T + PLOT_H - Math.min(1, Math.max(0, norm)) * PLOT_H;
  };

  // Compute Y-axis grid ticks
  const yTicks = useMemo(() => {
    const ticks: { y: number; label: string }[] = [];
    if (scaleMode === "log") {
      const minExp = Math.floor(Math.log10(Math.max(1, yMin)));
      const maxExp = Math.ceil(Math.log10(Math.max(10, yMax)));
      const step = Math.max(1, Math.ceil((maxExp - minExp) / 5));
      for (let e = minExp; e <= maxExp; e += step) {
        const val = Math.pow(10, e);
        if (val <= yMax * 1.15) {
          ticks.push({
            y: toY(val),
            label: e === 0 ? "1" : e <= 3 ? String(val) : `10^${e}`,
          });
        }
      }
      if (ticks.length < 2) {
        ticks.push({ y: PAD_T, label: formatOpsCount(yMax) });
      }
    } else {
      for (let i = 0; i <= 4; i++) {
        const val = (yMax * i) / 4;
        ticks.push({
          y: PAD_T + PLOT_H - (i / 4) * PLOT_H,
          label: i === 0 ? "0" : formatOpsCount(val),
        });
      }
    }
    return ticks;
  }, [scaleMode, yMin, yMax, PLOT_H]);

  // Compute X-axis ticks
  const xTicks = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const idx = Math.round(ratio * SAMPLE_POINTS);
      return {
        x: toX(idx),
        label: formatInputN(xSamples[idx] ?? 1),
      };
    });
  }, [xSamples]);

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    const rel = (svgX - PAD_L) / PLOT_W;
    if (rel < -0.02 || rel > 1.02) {
      setHoverIdx(null);
      return;
    }
    const clampedIdx = Math.max(
      0,
      Math.min(SAMPLE_POINTS, Math.round(rel * SAMPLE_POINTS))
    );
    setHoverIdx(clampedIdx);
  };

  const activeSampleIdx = hoverIdx ?? SAMPLE_POINTS;
  const activeN = xSamples[activeSampleIdx] ?? maxN;
  const timeAtActive = parsedTime.evaluate(activeN);
  const spaceAtActive = parsedSpace.evaluate(activeN);
  const doublingRatio =
    parsedTime.evaluate(activeN * 2) / Math.max(1, parsedTime.evaluate(activeN));

  const scaleGuidance =
    timeAtActive > 1e8
      ? "Exceeds typical single-thread budget above this n"
      : timeAtActive > 1e6
      ? "Moderate compute load; watch constant factors"
      : "Fast execution envelope within sub-millisecond range";

  return (
    <section
      aria-label="Interactive Complexity Visualizer"
      className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5"
    >
      {/* Header & Scale Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Asymptotic Growth Visualizer
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Projected time ({timeComplexity}) and space ({spaceComplexity}) growth for{" "}
            {algorithmName} across input size n
            {(parsedTime.hasSecondaryVariables || parsedSpace.hasSecondaryVariables) &&
              " (secondary parameters normalized to n)"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Y-axis scale segmented toggle */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setScaleMode("linear")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                scaleMode === "linear"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Linear Scale
            </button>
            <button
              type="button"
              onClick={() => setScaleMode("log")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                scaleMode === "log"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Log Scale
            </button>
          </div>
        </div>
      </div>

      {/* Input Size n Slider & Presets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-slate-50 border border-slate-200/80 rounded-md px-4 py-3">
        <div className="lg:col-span-7 flex items-center gap-4">
          <label
            htmlFor="complexity-n-slider"
            className="text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
          >
            Input Size (n)
          </label>
          <input
            id="complexity-n-slider"
            type="range"
            min={10}
            max={isExponentialOrFactorial ? 40 : 10000}
            step={isExponentialOrFactorial ? 1 : 10}
            value={maxN}
            onChange={(e) => setMaxN(Number(e.target.value))}
            className="w-full accent-blue-600 cursor-pointer"
          />
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 w-16 text-right shrink-0">
            {formatInputN(maxN)}
          </span>
        </div>

        <div className="lg:col-span-5 flex flex-wrap items-center lg:justify-end gap-1.5">
          <span className="text-xs text-slate-500 mr-1">Presets:</span>
          {(isExponentialOrFactorial ? [10, 15, 25, 35] : PRESET_MAX_N).map(
            (presetVal) => (
              <button
                key={presetVal}
                type="button"
                onClick={() => setMaxN(presetVal)}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded border transition-colors cursor-pointer ${
                  maxN === presetVal
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                }`}
              >
                {formatInputN(presetVal)}
              </button>
            )
          )}
        </div>
      </div>

      {/* Interactive Curve Toggles */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showTime}
            onChange={(e) => setShowTime(e.target.checked)}
            className="accent-blue-600 rounded cursor-pointer"
          />
          <span className="inline-block w-4 h-0.5 bg-blue-600" />
          <span className="font-medium text-slate-800">
            Time ({timeComplexity})
          </span>
        </label>

        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showSpace}
            onChange={(e) => setShowSpace(e.target.checked)}
            className="accent-emerald-600 rounded cursor-pointer"
          />
          <span className="inline-block w-4 border-t-2 border-dashed border-emerald-600" />
          <span className="font-medium text-slate-800">
            Space ({spaceComplexity})
          </span>
        </label>

        {alternatives.length > 0 && (
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showAlternatives}
              onChange={(e) => setShowAlternatives(e.target.checked)}
              className="accent-amber-600 rounded cursor-pointer"
            />
            <span className="inline-block w-4 border-t-2 border-dashed border-amber-600" />
            <span className="font-medium text-slate-700">
              Alternative Approaches ({Math.min(3, alternatives.length)})
            </span>
          </label>
        )}

        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showReferences}
            onChange={(e) => setShowReferences(e.target.checked)}
            className="accent-slate-500 rounded cursor-pointer"
          />
          <span className="inline-block w-4 border-t border-dashed border-slate-400" />
          <span className="font-medium text-slate-600">
            Reference Curves (O(1) to O(n²))
          </span>
        </label>
      </div>

      {/* SVG Growth Chart */}
      <div className="relative border border-slate-200 rounded-lg bg-slate-50/50 p-2 sm:p-3 overflow-hidden">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label="Time and space complexity growth curves"
        >
          {/* Horizontal gridlines & Y ticks */}
          {yTicks.map((tick, i) => (
            <g key={i}>
              <line
                x1={PAD_L}
                y1={tick.y}
                x2={W - PAD_R}
                y2={tick.y}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
              <text
                x={PAD_L - 10}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[11px] font-mono"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* X-axis ticks */}
          {xTicks.map((tick, i) => (
            <g key={i}>
              <line
                x1={tick.x}
                y1={PAD_T}
                x2={tick.x}
                y2={H - PAD_B}
                stroke="#F1F5F9"
                strokeWidth="1"
              />
              <text
                x={tick.x}
                y={H - PAD_B + 18}
                textAnchor="middle"
                className="fill-slate-500 text-[11px] font-mono"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Axis baselines */}
          <line
            x1={PAD_L}
            y1={PAD_T}
            x2={PAD_L}
            y2={H - PAD_B}
            stroke="#CBD5E1"
            strokeWidth="1"
          />
          <line
            x1={PAD_L}
            y1={H - PAD_B}
            x2={W - PAD_R}
            y2={H - PAD_B}
            stroke="#CBD5E1"
            strokeWidth="1"
          />

          {/* Axis Titles */}
          <text
            x={PAD_L + PLOT_W / 2}
            y={H - 6}
            textAnchor="middle"
            className="fill-slate-500 text-[11px] font-sans"
          >
            Input Size (n)
          </text>

          {/* Complexity Curves */}
          {evaluatedSeries.map((series) => {
            const pathD = series.values
              .map((val, idx) => {
                const cmd = idx === 0 ? "M" : "L";
                return `${cmd}${toX(idx).toFixed(1)},${toY(val).toFixed(1)}`;
              })
              .join(" ");

            return (
              <g key={series.id}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={series.color}
                  strokeWidth={series.strokeWidth}
                  strokeDasharray={series.dashed ? "5 4" : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={series.id.startsWith("ref_") ? 0.55 : 0.95}
                />
                {series.id.startsWith("ref_") && (
                  <text
                    x={W - PAD_R - 4}
                    y={Math.max(
                      PAD_T + 10,
                      toY(series.values[series.values.length - 1]) - 5
                    )}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {series.notation}
                  </text>
                )}
              </g>
            );
          })}

          {/* Hover Crosshair & Active Markers */}
          {hoverIdx !== null && (
            <g>
              <line
                x1={toX(hoverIdx)}
                y1={PAD_T}
                x2={toX(hoverIdx)}
                y2={H - PAD_B}
                stroke="#475569"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {evaluatedSeries
                .filter((s) => !s.id.startsWith("ref_"))
                .map((s) => {
                  const yPos = toY(s.values[hoverIdx] ?? 1);
                  return (
                    <circle
                      key={s.id}
                      cx={toX(hoverIdx)}
                      cy={yPos}
                      r={4}
                      fill="#FFFFFF"
                      stroke={s.color}
                      strokeWidth={2.25}
                    />
                  );
                })}
            </g>
          )}
        </svg>

        {/* Interactive Inspector Bar */}
        <div className="mt-2 pt-2.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 px-1 text-xs">
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span className="text-slate-600">
              {hoverIdx !== null ? "Inspecting" : "At max"} n ={" "}
              <strong className="text-slate-900">{formatInputN(activeN)}</strong>
            </span>
            {showTime && (
              <span className="text-blue-700">
                Time: <strong>{formatOpsCount(timeAtActive)} ops</strong>
              </span>
            )}
            {showSpace && (
              <span className="text-emerald-700">
                Space: <strong>{formatOpsCount(spaceAtActive)} units</strong>
              </span>
            )}
            {showAlternatives &&
              alternatives.slice(0, 2).map((alt, i) => {
                const v = parseComplexity(alt.timeComplexity).evaluate(activeN);
                return (
                  <span key={i} className="text-amber-700">
                    {alt.name}: <strong>{formatOpsCount(v)} ops</strong>
                  </span>
                );
              })}
          </div>
          <span className="text-slate-400">
            Hover chart to inspect exact input points
          </span>
        </div>
      </div>

      {/* Quantitative Scaling Readout Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            Time Class
          </div>
          <div className="mt-0.5 text-sm font-semibold text-slate-900">
            {parsedTime.growthClass} ·{" "}
            <span className="font-mono">{timeComplexity}</span>
          </div>
        </div>

        <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            Space Class
          </div>
          <div className="mt-0.5 text-sm font-semibold text-slate-900">
            {parsedSpace.growthClass} ·{" "}
            <span className="font-mono">{spaceComplexity}</span>
          </div>
        </div>

        <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            2× Input Doubling Ratio
          </div>
          <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
            {doublingRatio.toFixed(2)}× operations
          </div>
        </div>

        <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            Scale Assessment
          </div>
          <div className="mt-0.5 text-xs font-medium text-slate-700 leading-snug">
            {scaleGuidance}
          </div>
        </div>
      </div>
    </section>
  );
}
