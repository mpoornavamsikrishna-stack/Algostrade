import { useEffect, useMemo, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type {
  AlternativeApproach,
  ArenaBenchmarkEntry,
  MeasuredComplexityPoint,
  SafeScaleLimitReport,
} from "../types/engine";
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
  measuredBenchmarks?: MeasuredComplexityPoint[];
  arenaBenchmarks?: ArenaBenchmarkEntry[];
  scaleLimit?: SafeScaleLimitReport;
  onMeasureRuntime?: () => Promise<void>;
  onFindScaleLimit?: () => Promise<void>;
  isMeasuringRuntime?: boolean;
  isFindingScaleLimit?: boolean;
  compact?: boolean;
}

type ComparisonMode = "both" | "time" | "space";

interface CurveSeries {
  id: string;
  label: string;
  shortLabel: string;
  notation: string;
  color: string;
  dashed: boolean;
  strokeWidth: number;
  isReference: boolean;
  unit: "ops" | "units";
  evaluate: (n: number) => number;
}

const PRESET_MAX_N = [25, 100, 1000, 10000];
const EXP_PRESET_MAX_N = [10, 15, 25, 35];
const ALT_COLORS = ["#D97706", "#7C3AED", "#DB2777"];
const SAMPLE_POINTS = 56;

export function ComplexityVisualizer({
  algorithmName,
  timeComplexity,
  spaceComplexity,
  alternatives = [],
  measuredBenchmarks = [],
  arenaBenchmarks = [],
  scaleLimit,
  onMeasureRuntime,
  onFindScaleLimit,
  isMeasuringRuntime = false,
  isFindingScaleLimit = false,
  compact = false,
}: ComplexityVisualizerProps) {
  const parsedTime = useMemo(() => parseComplexity(timeComplexity), [timeComplexity]);
  const parsedSpace = useMemo(() => parseComplexity(spaceComplexity), [spaceComplexity]);

  const parsedAlternatives = useMemo(
    () =>
      alternatives.slice(0, 3).map((alt, idx) => ({
        ...alt,
        id: `alt_${idx}`,
        color: ALT_COLORS[idx % ALT_COLORS.length],
        parsedTime: parseComplexity(alt.timeComplexity),
        parsedSpace: parseComplexity(alt.spaceComplexity),
      })),
    [alternatives]
  );

  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>("both");

  const hasExponentialActive = useMemo(() => {
    const checkExp = (cls: string) => cls === "Exponential" || cls === "Factorial";
    if (comparisonMode === "space") {
      return checkExp(parsedSpace.growthClass);
    }
    return checkExp(parsedTime.growthClass);
  }, [comparisonMode, parsedTime.growthClass, parsedSpace.growthClass]);

  const [maxN, setMaxN] = useState<number>(hasExponentialActive ? 25 : 1000);
  const [scaleMode, setScaleMode] = useState<"linear" | "log">("log");
  const [showSelectedTime, setShowSelectedTime] = useState<boolean>(true);
  const [showSelectedSpace, setShowSelectedSpace] = useState<boolean>(true);
  const [enabledAltIds, setEnabledAltIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    alternatives.slice(0, 3).forEach((_, idx) => {
      init[`alt_${idx}`] = !compact;
    });
    return init;
  });
  const [enabledRefIds, setEnabledRefIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const ref of REFERENCE_COMPLEXITIES) {
      init[ref.id] = compact ? false : ref.defaultEnabled;
    }
    return init;
  });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [telemetryMetric, setTelemetryMetric] = useState<"duration" | "ops" | "memory">("ops");

  // Sync maxN and alternative toggles when algorithm props change
  useEffect(() => {
    setMaxN(hasExponentialActive ? 25 : 1000);
    setHoverIdx(null);
  }, [algorithmName, timeComplexity, spaceComplexity, hasExponentialActive]);

  useEffect(() => {
    setEnabledAltIds(() => {
      const next: Record<string, boolean> = {};
      alternatives.slice(0, 3).forEach((_, idx) => {
        next[`alt_${idx}`] = !compact;
      });
      return next;
    });
  }, [alternatives, compact]);

  const toggleAlt = (id: string) => {
    setEnabledAltIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleRef = (id: string) => {
    setEnabledRefIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setAllReferences = (enabled: boolean) => {
    setEnabledRefIds(() => {
      const next: Record<string, boolean> = {};
      for (const ref of REFERENCE_COMPLEXITIES) {
        next[ref.id] = enabled;
      }
      return next;
    });
  };

  // Build active curve series based on comparisonMode
  const seriesList = useMemo<CurveSeries[]>(() => {
    const list: CurveSeries[] = [];

    // Reference growth curves (bottom layer)
    for (const ref of REFERENCE_COMPLEXITIES) {
      if (enabledRefIds[ref.id]) {
        list.push({
          id: ref.id,
          label: `Reference ${ref.label}`,
          shortLabel: ref.label,
          notation: ref.label,
          color: ref.color,
          dashed: true,
          strokeWidth: 1.35,
          isReference: true,
          unit: comparisonMode === "space" ? "units" : "ops",
          evaluate: ref.evaluate,
        });
      }
    }

    // Alternative approach curves (middle layer)
    for (const alt of parsedAlternatives) {
      if (!enabledAltIds[alt.id]) continue;
      if (comparisonMode === "space") {
        list.push({
          id: alt.id,
          label: `${alt.name} (Space)`,
          shortLabel: alt.spaceComplexity,
          notation: alt.spaceComplexity,
          color: alt.color,
          dashed: true,
          strokeWidth: 2,
          isReference: false,
          unit: "units",
          evaluate: alt.parsedSpace.evaluate,
        });
      } else {
        list.push({
          id: alt.id,
          label: `${alt.name} (Time)`,
          shortLabel: alt.timeComplexity,
          notation: alt.timeComplexity,
          color: alt.color,
          dashed: true,
          strokeWidth: 2,
          isReference: false,
          unit: "ops",
          evaluate: alt.parsedTime.evaluate,
        });
      }
    }

    // Selected algorithm curves (top layer)
    if (comparisonMode === "both") {
      if (showSelectedSpace) {
        list.push({
          id: "selected_space",
          label: `${algorithmName} Space`,
          shortLabel: `Space ${spaceComplexity}`,
          notation: spaceComplexity,
          color: "#059669",
          dashed: true,
          strokeWidth: 2.5,
          isReference: false,
          unit: "units",
          evaluate: parsedSpace.evaluate,
        });
      }
      if (showSelectedTime) {
        list.push({
          id: "selected_time",
          label: `${algorithmName} Time`,
          shortLabel: `Time ${timeComplexity}`,
          notation: timeComplexity,
          color: "#2563EB",
          dashed: false,
          strokeWidth: 3,
          isReference: false,
          unit: "ops",
          evaluate: parsedTime.evaluate,
        });
      }
    } else if (comparisonMode === "time") {
      list.push({
        id: "selected_time",
        label: `${algorithmName} Time`,
        shortLabel: `Selected ${timeComplexity}`,
        notation: timeComplexity,
        color: "#2563EB",
        dashed: false,
        strokeWidth: 3,
        isReference: false,
        unit: "ops",
        evaluate: parsedTime.evaluate,
      });
    } else {
      list.push({
        id: "selected_space",
        label: `${algorithmName} Space`,
        shortLabel: `Selected ${spaceComplexity}`,
        notation: spaceComplexity,
        color: "#059669",
        dashed: false,
        strokeWidth: 3,
        isReference: false,
        unit: "units",
        evaluate: parsedSpace.evaluate,
      });
    }

    return list;
  }, [
    comparisonMode,
    enabledRefIds,
    enabledAltIds,
    parsedAlternatives,
    showSelectedSpace,
    showSelectedTime,
    algorithmName,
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

  // Evaluate Y values for every active series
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

  // SVG coordinate layout (dedicated right gutter for non-overlapping curve labels)
  const W = 800;
  const H = 330;
  const PAD_L = 66;
  const PAD_R = 96;
  const PAD_T = 22;
  const PAD_B = 44;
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
    const span = Math.max(1, yMax);
    const norm = clamped / span;
    return PAD_T + PLOT_H - Math.min(1, Math.max(0, norm)) * PLOT_H;
  };

  // De-collided right-gutter labels for every rendered curve
  const rightEdgeLabels = useMemo(() => {
    const raw = evaluatedSeries.map((s) => {
      const endVal = s.values[s.values.length - 1] ?? 1;
      return {
        id: s.id,
        text: s.shortLabel,
        color: s.color,
        isReference: s.isReference,
        targetY: toY(endVal),
      };
    });

    // Sort top-to-bottom (smallest y first) and enforce >= 13px spacing
    const sorted = [...raw].sort((a, b) => a.targetY - b.targetY);
    const MIN_GAP = 13;
    const minTop = PAD_T + 8;
    const maxBottom = PAD_T + PLOT_H - 2;

    for (let i = 0; i < sorted.length; i++) {
      let y = Math.max(minTop, sorted[i].targetY);
      if (i > 0 && y < sorted[i - 1].targetY + MIN_GAP) {
        y = sorted[i - 1].targetY + MIN_GAP;
      }
      sorted[i].targetY = y;
    }

    // Push upward if overflowing bottom bound
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i].targetY > maxBottom) {
        sorted[i].targetY = maxBottom;
      }
      if (i < sorted.length - 1 && sorted[i].targetY > sorted[i + 1].targetY - MIN_GAP) {
        sorted[i].targetY = Math.max(minTop, sorted[i + 1].targetY - MIN_GAP);
      }
    }

    return sorted;
  }, [evaluatedSeries, scaleMode, yMin, yMax, PLOT_H]);

  // Y-axis grid ticks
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

  // X-axis grid ticks
  const xTicks = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const idx = Math.round(ratio * SAMPLE_POINTS);
      return {
        x: toX(idx),
        label: formatInputN(xSamples[idx] ?? 1),
      };
    });
  }, [xSamples]);

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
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

  const doublingRatioTime =
    parsedTime.evaluate(activeN * 2) / Math.max(1, parsedTime.evaluate(activeN));
  const doublingRatioSpace =
    parsedSpace.evaluate(activeN * 2) / Math.max(1, parsedSpace.evaluate(activeN));

  const scaleGuidance =
    comparisonMode === "space"
      ? spaceAtActive > 1e8
        ? "High memory footprint; watch allocation limits"
        : spaceAtActive > 1e5
        ? "Moderate auxiliary memory; scales linearly or above"
        : "Compact auxiliary footprint across tested input range"
      : timeAtActive > 1e8
      ? "Exceeds typical single-thread budget above this n"
      : timeAtActive > 1e6
      ? "Moderate compute load; watch constant factors"
      : "Fast execution envelope within sub-millisecond range";

  const activeRefCount = REFERENCE_COMPLEXITIES.filter((r) => enabledRefIds[r.id]).length;

  return (
    <section
      aria-label="Interactive Complexity Visualizer"
      className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5"
    >
      {/* Header & Comparison / Scale Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Theoretical Big-O Curves &amp; Complexity Comparison
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Asymptotic curves plot parsed Big-O expressions ({timeComplexity} time · {spaceComplexity} space) for{" "}
            {algorithmName}, not raw execution timings
            {(parsedTime.hasSecondaryVariables || parsedSpace.hasSecondaryVariables) &&
              " (secondary parameters normalized to n)"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Dimension Comparison Mode */}
          <div
            role="group"
            aria-label="Comparison Dimension"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            {(
              [
                { id: "both", label: "Time & Space" },
                { id: "time", label: "Compare Time" },
                { id: "space", label: "Compare Space" },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setComparisonMode(mode.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  comparisonMode === mode.id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* Y-axis scale segmented toggle */}
          <div
            role="group"
            aria-label="Y-Axis Scale"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setScaleMode("linear")}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scaleMode === "linear"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Linear
            </button>
            <button
              type="button"
              onClick={() => setScaleMode("log")}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            Max Input Size (n)
          </label>
          <input
            id="complexity-n-slider"
            type="range"
            min={10}
            max={hasExponentialActive ? 40 : 10000}
            step={hasExponentialActive ? 1 : 10}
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
          {(hasExponentialActive ? EXP_PRESET_MAX_N : PRESET_MAX_N).map((presetVal) => (
            <button
              key={presetVal}
              type="button"
              onClick={() => setMaxN(presetVal)}
              className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                maxN === presetVal
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
              }`}
            >
              {formatInputN(presetVal)}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Curve Legend & Individual Toggles */}
      <div className="space-y-3 text-xs">
        {/* Primary Algorithm & Alternative Approaches */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500 font-medium mr-1">Algorithm Curves:</span>

          {(comparisonMode === "both" || comparisonMode === "time") && (
            <button
              type="button"
              aria-pressed={comparisonMode === "time" ? true : showSelectedTime}
              onClick={() => {
                if (comparisonMode === "both") {
                  setShowSelectedTime((v) => !v);
                }
              }}
              className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap shrink-0 ${
                comparisonMode === "time"
                  ? "bg-blue-50/70 border-blue-300 text-blue-900"
                  : showSelectedTime
                  ? "bg-blue-50/70 border-blue-300 text-blue-900 cursor-pointer"
                  : "bg-white border-slate-200 text-slate-400 hover:text-slate-700 cursor-pointer"
              }`}
            >
              <span className="inline-block w-4 h-0.5 bg-blue-600" />
              <span>
                Selected Time <span className="font-mono">{timeComplexity}</span>
              </span>
            </button>
          )}

          {(comparisonMode === "both" || comparisonMode === "space") && (
            <button
              type="button"
              aria-pressed={comparisonMode === "space" ? true : showSelectedSpace}
              onClick={() => {
                if (comparisonMode === "both") {
                  setShowSelectedSpace((v) => !v);
                }
              }}
              className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap shrink-0 ${
                comparisonMode === "space"
                  ? "bg-emerald-50/70 border-emerald-300 text-emerald-900"
                  : showSelectedSpace
                  ? "bg-emerald-50/70 border-emerald-300 text-emerald-900 cursor-pointer"
                  : "bg-white border-slate-200 text-slate-400 hover:text-slate-700 cursor-pointer"
              }`}
            >
              <span
                className={`inline-block w-4 ${
                  comparisonMode === "space"
                    ? "h-0.5 bg-emerald-600"
                    : "border-t-2 border-dashed border-emerald-600"
                }`}
              />
              <span>
                Selected Space <span className="font-mono">{spaceComplexity}</span>
              </span>
            </button>
          )}

          {parsedAlternatives.map((alt) => {
            const active = Boolean(enabledAltIds[alt.id]);
            const notation =
              comparisonMode === "space" ? alt.spaceComplexity : alt.timeComplexity;
            return (
              <button
                key={alt.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleAlt(alt.id)}
                className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-white border-slate-300 text-slate-800 shadow-xs"
                    : "bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-700"
                }`}
              >
                <span
                  className="inline-block w-4 border-t-2 border-dashed"
                  style={{ borderColor: active ? alt.color : "#CBD5E1" }}
                />
                <span>
                  {alt.name}{" "}
                  <span className="font-mono text-[11px]">({notation})</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Individual Reference Big-O Curves */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-slate-500 font-medium mr-1">
            Reference Curves:
          </span>
          {REFERENCE_COMPLEXITIES.map((ref) => {
            const active = Boolean(enabledRefIds[ref.id]);
            return (
              <button
                key={ref.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleRef(ref.id)}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border font-mono text-[11px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-white border-slate-300 text-slate-800"
                    : "bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-700"
                }`}
              >
                <span
                  className="inline-block w-2.5 h-2.5 rounded-xs border"
                  style={{
                    backgroundColor: active ? ref.color : "transparent",
                    borderColor: active ? ref.color : "#CBD5E1",
                  }}
                />
                <span>{ref.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setAllReferences(activeRefCount === 0)}
            className="ml-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer whitespace-nowrap"
          >
            {activeRefCount === 0 ? "Show default" : "Clear refs"}
          </button>
        </div>
      </div>

      {/* SVG Growth Chart */}
      <div className="relative border border-slate-200 rounded-lg bg-slate-50/50 p-2 sm:p-3 overflow-hidden">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block select-none touch-none"
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIdx(null)}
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
            y={H - 8}
            textAnchor="middle"
            className="fill-slate-500 text-[11px] font-sans"
          >
            Input Size (n)
          </text>
          <text
            x={16}
            y={PAD_T + PLOT_H / 2}
            textAnchor="middle"
            transform={`rotate(-90 16 ${PAD_T + PLOT_H / 2})`}
            className="fill-slate-500 text-[11px] font-sans"
          >
            {comparisonMode === "space"
              ? "Memory Units"
              : comparisonMode === "time"
              ? "Operations"
              : "Operations / Units"}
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
              <path
                key={series.id}
                d={pathD}
                fill="none"
                stroke={series.color}
                strokeWidth={series.strokeWidth}
                strokeDasharray={series.dashed ? "5 4" : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={series.isReference ? 0.6 : 0.95}
              />
            );
          })}

          {/* De-collided Right-Gutter Labels */}
          {rightEdgeLabels.map((lbl) => (
            <text
              key={`lbl_${lbl.id}`}
              x={W - PAD_R + 8}
              y={lbl.targetY + 3}
              textAnchor="start"
              fill={lbl.color}
              opacity={lbl.isReference ? 0.85 : 1}
              className={`font-mono ${
                lbl.isReference ? "text-[10px]" : "text-[10.5px] font-semibold"
              }`}
            >
              {lbl.text}
            </text>
          ))}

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
                .filter((s) => !s.isReference)
                .map((s) => {
                  const yPos = toY(s.values[hoverIdx] ?? 1);
                  return (
                    <circle
                      key={`dot_${s.id}`}
                      cx={toX(hoverIdx)}
                      cy={yPos}
                      r={4.25}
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono tabular-nums">
            <span className="text-slate-600">
              {hoverIdx !== null ? "Inspecting" : "At max"} n ={" "}
              <strong className="text-slate-900">{formatInputN(activeN)}</strong>
            </span>
            {(comparisonMode === "time" ||
              (comparisonMode === "both" && showSelectedTime)) && (
              <span className="text-blue-700">
                Time: <strong>{formatOpsCount(timeAtActive)} ops</strong>
              </span>
            )}
            {(comparisonMode === "space" ||
              (comparisonMode === "both" && showSelectedSpace)) && (
              <span className="text-emerald-700">
                Space: <strong>{formatOpsCount(spaceAtActive)} units</strong>
              </span>
            )}
            {parsedAlternatives
              .filter((alt) => enabledAltIds[alt.id])
              .map((alt) => {
                const v =
                  comparisonMode === "space"
                    ? alt.parsedSpace.evaluate(activeN)
                    : alt.parsedTime.evaluate(activeN);
                const unitLabel = comparisonMode === "space" ? "units" : "ops";
                return (
                  <span key={`insp_${alt.id}`} style={{ color: alt.color }}>
                    {alt.name}: <strong>{formatOpsCount(v)} {unitLabel}</strong>
                  </span>
                );
              })}
          </div>
          <span className="text-slate-400">
            Move pointer over chart to inspect exact n values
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
            {comparisonMode === "space"
              ? "2× Input Space Scaling"
              : "2× Input Time Scaling"}
          </div>
          <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
            {(comparisonMode === "space"
              ? doublingRatioSpace
              : doublingRatioTime
            ).toFixed(2)}
            × {comparisonMode === "space" ? "memory" : "operations"}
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

      {/* Measured Empirical Runtime, Ops & Memory (QuickJS-WASM) */}
      {(measuredBenchmarks.length > 0 || onMeasureRuntime || onFindScaleLimit) && (
        <div className="border-t border-slate-200 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">
                Empirical Sandbox Telemetry (QuickJS WASM)
              </h4>
              <p className="text-[11px] text-slate-500">
                Hardware-independent loop/call operation counts, QuickJS heap bytes, and wall-clock execution across growing inputs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {measuredBenchmarks.length > 0 && (
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                  {(
                    [
                      { id: "ops", label: "Op Count" },
                      { id: "memory", label: "Memory (KB)" },
                      { id: "duration", label: "Time (ms)" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setTelemetryMetric(m.id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                        telemetryMetric === m.id
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
              {onFindScaleLimit && (
                <button
                  type="button"
                  disabled={isFindingScaleLimit || isMeasuringRuntime}
                  onClick={onFindScaleLimit}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isFindingScaleLimit ? "Probing Limit..." : "Find Safe Input Limit"}
                </button>
              )}
              {onMeasureRuntime && (
                <button
                  type="button"
                  disabled={isMeasuringRuntime || isFindingScaleLimit}
                  onClick={onMeasureRuntime}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isMeasuringRuntime ? "Benchmarking..." : "Re-measure"}
                </button>
              )}
            </div>
          </div>

          {scaleLimit && (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-slate-900">Safe Scale Ceiling:</strong>{" "}
                {scaleLimit.note}
              </span>
              <span className="font-mono tabular-nums text-slate-600">
                {scaleLimit.peakOpsCount.toLocaleString()} ops ·{" "}
                {(scaleLimit.peakMemoryBytes / 1024).toFixed(1)} KB
              </span>
            </div>
          )}

          {measuredBenchmarks.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {measuredBenchmarks.map((pt) => {
                const metricVal =
                  telemetryMetric === "ops"
                    ? pt.opsCount ?? 0
                    : telemetryMetric === "memory"
                    ? (pt.memoryBytes ?? 0) / 1024
                    : pt.durationMs;
                const maxVal = Math.max(
                  0.01,
                  ...measuredBenchmarks.map((p) =>
                    telemetryMetric === "ops"
                      ? p.opsCount ?? 0
                      : telemetryMetric === "memory"
                      ? (p.memoryBytes ?? 0) / 1024
                      : p.durationMs
                  )
                );
                const pct = Math.max(8, Math.round((metricVal / maxVal) * 100));
                const formatted =
                  telemetryMetric === "ops"
                    ? `${(pt.opsCount ?? 0).toLocaleString()} ops`
                    : telemetryMetric === "memory"
                    ? `${((pt.memoryBytes ?? 0) / 1024).toFixed(1)} KB`
                    : `${pt.durationMs.toFixed(3)} ms`;
                return (
                  <div
                    key={pt.n}
                    className="border border-slate-200 rounded-md px-3 py-2 bg-slate-50/70"
                  >
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      n = {pt.n}
                    </div>
                    <div className="mt-0.5 text-xs font-mono font-semibold text-slate-900 tabular-nums">
                      {formatted}
                    </div>
                    <div className="mt-1.5 h-1.5 w-full bg-slate-200 rounded overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Empirical scaling unavailable for scalar-only inputs; click Re-measure after editing test inputs.
            </p>
          )}

          {/* Head-to-Head Algorithm Arena (Selected vs Benchmarked Alternatives) */}
          {arenaBenchmarks.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h5 className="text-xs font-semibold text-slate-900">
                    Head-to-Head Algorithm Arena (Measured in QuickJS)
                  </h5>
                  <p className="text-[11px] text-slate-500">
                    Side-by-side empirical operations, memory allocation, and pass rates comparing {algorithmName} against compiled alternative approaches.
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 rounded-md overflow-x-auto bg-white">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="py-2 px-3">Implementation</th>
                      <th className="py-2 px-3">Bounds</th>
                      <th className="py-2 px-3">Tests</th>
                      {measuredBenchmarks.slice(0, 6).map((pt) => (
                        <th
                          key={`hdr_${pt.n}`}
                          className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap"
                        >
                          n = {pt.n}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr className="bg-blue-50/35">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {algorithmName} (Selected)
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                        {timeComplexity} · {spaceComplexity}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-emerald-700 whitespace-nowrap">
                        Primary
                      </td>
                      {measuredBenchmarks.slice(0, 6).map((pt) => (
                        <td
                          key={`sel_${pt.n}`}
                          className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap"
                        >
                          {telemetryMetric === "ops"
                            ? `${(pt.opsCount ?? 0).toLocaleString()} ops`
                            : telemetryMetric === "memory"
                            ? `${((pt.memoryBytes ?? 0) / 1024).toFixed(1)} KB`
                            : `${pt.durationMs.toFixed(2)} ms`}
                        </td>
                      ))}
                    </tr>
                    {arenaBenchmarks.map((entry, idx) => {
                      const color = ALT_COLORS[idx % ALT_COLORS.length];
                      const maxSelOps =
                        measuredBenchmarks[measuredBenchmarks.length - 1]?.opsCount ?? 0;
                      const maxAltPt =
                        entry.measuredBenchmarks.find(
                          (p) =>
                            p.n ===
                            measuredBenchmarks[measuredBenchmarks.length - 1]?.n
                        ) ??
                        entry.measuredBenchmarks[entry.measuredBenchmarks.length - 1];
                      const speedup =
                        maxSelOps > 0 && (maxAltPt?.opsCount ?? 0) > 0
                          ? (maxAltPt!.opsCount! / maxSelOps).toFixed(1)
                          : null;

                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            <span className="inline-flex items-center gap-2">
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: color }}
                              />
                              <span>{entry.name}</span>
                            </span>
                            {speedup && Number(speedup) >= 1.2 && (
                              <span className="ml-2 text-[10px] font-mono text-amber-700">
                                ({speedup}× ops vs selected)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                            {entry.timeComplexity} · {entry.spaceComplexity}
                          </td>
                          <td
                            className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                              entry.passedCount === entry.totalCount
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }`}
                          >
                            {entry.passedCount}/{entry.totalCount}
                          </td>
                          {measuredBenchmarks.slice(0, 6).map((pt) => {
                            const matchedPt = entry.measuredBenchmarks.find(
                              (m) => m.n === pt.n
                            );
                            if (!matchedPt) {
                              return (
                                <td
                                  key={`${entry.id}_${pt.n}`}
                                  className="py-2.5 px-3 text-right font-mono text-slate-400 whitespace-nowrap"
                                >
                                  timeout
                                </td>
                              );
                            }
                            const valText =
                              telemetryMetric === "ops"
                                ? `${(matchedPt.opsCount ?? 0).toLocaleString()} ops`
                                : telemetryMetric === "memory"
                                ? `${((matchedPt.memoryBytes ?? 0) / 1024).toFixed(1)} KB`
                                : `${matchedPt.durationMs.toFixed(2)} ms`;
                            return (
                              <td
                                key={`${entry.id}_${pt.n}`}
                                className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap"
                              >
                                {valText}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
