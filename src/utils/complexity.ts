export interface ParsedComplexity {
  raw: string;
  normalizedLabel: string;
  growthClass: string;
  hasSecondaryVariables: boolean;
  evaluate: (n: number) => number;
}

const MAX_SAFE_OPS = 1e15;

function clampVal(v: number): number {
  if (!Number.isFinite(v) || Number.isNaN(v)) return MAX_SAFE_OPS;
  if (v < 0) return 0;
  return Math.min(v, MAX_SAFE_OPS);
}

function factorial(n: number): number {
  if (n <= 1) return 1;
  if (n > 18) return MAX_SAFE_OPS;
  let res = 1;
  for (let i = 2; i <= Math.floor(n); i++) {
    res *= i;
    if (res >= MAX_SAFE_OPS) return MAX_SAFE_OPS;
  }
  return res;
}

/**
 * Parses a Big-O / Theta / Omega complexity string into a continuous growth evaluator f(n).
 * Handles common single- and multi-variable algorithmic expressions safely.
 */
export function parseComplexity(rawInput: string): ParsedComplexity {
  const raw = (rawInput || "O(n)").trim();

  // Strip surrounding O(...), Theta(...), Omega(...)
  const innerMatch = raw.match(/^(?:[OΘΩ]|Big-?O)\s*\((.+)\)$/i);
  let expr = (innerMatch ? innerMatch[1] : raw)
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/·|×/g, "*")
    .replace(/\s+/g, " ")
    .trim();

  // Detect secondary symbolic variables (E, m, k, W, d, T, etc.)
  const hasSecondaryVariables = /\b(E|m|k|W|d|h|T|C|S|alphabet|target|amount|rows|cols)\b/i.test(
    expr.replace(/\blog\b/gi, "").replace(/\bsqrt\b/gi, "")
  );

  // Normalize common graph/DP symbols into n for 1D scaling projection (E ~ 2n, m ~ n)
  const lower = expr.toLowerCase();

  // Quick classification & exact evaluators for canonical forms
  if (/^(1|c|const|constant)$/i.test(expr)) {
    return {
      raw,
      normalizedLabel: "O(1)",
      growthClass: "Constant",
      hasSecondaryVariables: false,
      evaluate: () => 1,
    };
  }

  if (/^(log\s*\*?\s*n|log2?\(?n\)?|lg\(?n\)?|log\s*v|log\s*m)$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: "O(log n)",
      growthClass: "Logarithmic",
      hasSecondaryVariables,
      evaluate: (n) => clampVal(Math.max(1, Math.log2(Math.max(2, n)))),
    };
  }

  if (/^(log\^2\s*n|\(log\s*n\)\^2)$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: "O(log² n)",
      growthClass: "Polylogarithmic",
      hasSecondaryVariables,
      evaluate: (n) => clampVal(Math.pow(Math.max(1, Math.log2(Math.max(2, n))), 2)),
    };
  }

  if (/^(sqrt\(?n\)?|n\^0\.5|n\^\(1\/2\))$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: "O(√n)",
      growthClass: "Sub-linear",
      hasSecondaryVariables,
      evaluate: (n) => clampVal(Math.sqrt(Math.max(1, n))),
    };
  }

  if (/^(n|v|m|k|n\s*\+\s*1|v\s*\+\s*e|n\s*\+\s*k|n\s*\+\s*m)$/i.test(lower)) {
    const mult = lower.includes("v") && lower.includes("e") ? 3 : lower.includes("+") ? 2 : 1;
    return {
      raw,
      normalizedLabel: expr.includes("+") ? `O(${expr})` : "O(n)",
      growthClass: "Linear",
      hasSecondaryVariables,
      evaluate: (n) => clampVal(mult * Math.max(1, n)),
    };
  }

  if (
    /^(n\s*\*?\s*log\s*\*?\s*n|n\s*log2?\(?n\)?|n\s*lg\(?n\)?|\(v\s*\+\s*e\)\s*log\s*v|e\s*log\s*v)$/i.test(
      lower
    )
  ) {
    const mult = lower.includes("v") && lower.includes("e") ? 2 : 1;
    return {
      raw,
      normalizedLabel: lower.includes("v") ? `O(${expr})` : "O(n log n)",
      growthClass: "Linearithmic",
      hasSecondaryVariables,
      evaluate: (n) =>
        clampVal(mult * Math.max(1, n) * Math.max(1, Math.log2(Math.max(2, n)))),
    };
  }

  if (/^(n\s*\*?\s*log\^2\s*n|n\s*\(log\s*n\)\^2)$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: "O(n log² n)",
      growthClass: "Linearithmic+",
      hasSecondaryVariables,
      evaluate: (n) =>
        clampVal(Math.max(1, n) * Math.pow(Math.max(1, Math.log2(Math.max(2, n))), 2)),
    };
  }

  if (/^(n\^2|n\s*\*\s*n|n\s*\*?\s*m|n\s*\*?\s*k|n\s*\*?\s*w|v\^2|n\^2\s*\+\s*n)$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: lower.includes("n^2") || lower.includes("v^2") ? "O(n²)" : `O(${expr})`,
      growthClass: "Quadratic",
      hasSecondaryVariables,
      evaluate: (n) => clampVal(Math.pow(Math.max(1, n), 2)),
    };
  }

  if (/^(n\^2\s*\*?\s*log\s*n)$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: "O(n² log n)",
      growthClass: "Quadratic-Log",
      hasSecondaryVariables,
      evaluate: (n) =>
        clampVal(Math.pow(Math.max(1, n), 2) * Math.max(1, Math.log2(Math.max(2, n)))),
    };
  }

  if (/^(n\^3|n\s*\*\s*n\s*\*\s*n|v\^3|n\s*\*?\s*m\s*\*?\s*k)$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: "O(n³)",
      growthClass: "Cubic",
      hasSecondaryVariables,
      evaluate: (n) => clampVal(Math.pow(Math.max(1, n), 3)),
    };
  }

  if (/^(2\^n|2\^\(n\)|k\^n|3\^n)$/i.test(lower)) {
    const base = lower.startsWith("3") ? 3 : 2;
    return {
      raw,
      normalizedLabel: `O(${base}ⁿ)`,
      growthClass: "Exponential",
      hasSecondaryVariables,
      evaluate: (n) => clampVal(Math.pow(base, Math.min(n, 50))),
    };
  }

  if (/^(n!|n\s*!|\(n\)!)$/i.test(lower)) {
    return {
      raw,
      normalizedLabel: "O(n!)",
      growthClass: "Factorial",
      hasSecondaryVariables,
      evaluate: (n) => factorial(n),
    };
  }

  // Fallback heuristic parser for arbitrary composite expressions
  const evaluateFallback = (n: number): number => {
    const safeN = Math.max(1, n);
    if (lower.includes("!")) return factorial(safeN);
    if (/\b2\^n\b/.test(lower) || /\^\s*n\b/.test(lower)) {
      return clampVal(Math.pow(2, Math.min(safeN, 50)));
    }
    const powerMatch = lower.match(/n\^(\d+(?:\.\d+)?)/);
    if (powerMatch) {
      const p = Number(powerMatch[1]);
      const hasLog = lower.includes("log");
      return clampVal(
        Math.pow(safeN, p) * (hasLog ? Math.max(1, Math.log2(Math.max(2, safeN))) : 1)
      );
    }
    if (lower.includes("log") && /\bn\b|\bv\b|\bm\b/.test(lower)) {
      return clampVal(safeN * Math.max(1, Math.log2(Math.max(2, safeN))));
    }
    if (lower.includes("log")) {
      return clampVal(Math.max(1, Math.log2(Math.max(2, safeN))));
    }
    if (lower.includes("sqrt")) {
      return clampVal(Math.sqrt(safeN));
    }
    return clampVal(safeN);
  };

  return {
    raw,
    normalizedLabel: raw,
    growthClass: "Composite",
    hasSecondaryVariables,
    evaluate: evaluateFallback,
  };
}

export function formatOpsCount(val: number): string {
  if (!Number.isFinite(val)) return "Overflow";
  if (val >= 1e14) return "> 10^14";
  if (val >= 1e12) return `${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(2)}M`;
  if (val >= 1e4) return `${(val / 1e3).toFixed(1)}K`;
  if (val >= 100) return Math.round(val).toLocaleString();
  if (val >= 10) return val.toFixed(1);
  return val.toFixed(val % 1 === 0 ? 0 : 2);
}

export function formatInputN(n: number): string {
  if (n >= 1000) return n.toLocaleString();
  return String(Math.round(n));
}

export const REFERENCE_COMPLEXITIES: {
  id: string;
  label: string;
  defaultEnabled: boolean;
  color: string;
  evaluate: (n: number) => number;
}[] = [
  { id: "ref_1", label: "O(1)", defaultEnabled: true, color: "#64748B", evaluate: () => 1 },
  {
    id: "ref_logn",
    label: "O(log n)",
    defaultEnabled: true,
    color: "#0891B2",
    evaluate: (n) => Math.max(1, Math.log2(Math.max(2, n))),
  },
  {
    id: "ref_sqrtn",
    label: "O(√n)",
    defaultEnabled: false,
    color: "#0D9488",
    evaluate: (n) => Math.sqrt(Math.max(1, n)),
  },
  { id: "ref_n", label: "O(n)", defaultEnabled: true, color: "#6366F1", evaluate: (n) => Math.max(1, n) },
  {
    id: "ref_nlogn",
    label: "O(n log n)",
    defaultEnabled: true,
    color: "#8B5CF6",
    evaluate: (n) => Math.max(1, n) * Math.max(1, Math.log2(Math.max(2, n))),
  },
  {
    id: "ref_n2",
    label: "O(n²)",
    defaultEnabled: true,
    color: "#E11D48",
    evaluate: (n) => Math.pow(Math.max(1, n), 2),
  },
  {
    id: "ref_n3",
    label: "O(n³)",
    defaultEnabled: false,
    color: "#BE123C",
    evaluate: (n) => Math.pow(Math.max(1, n), 3),
  },
  {
    id: "ref_2n",
    label: "O(2ⁿ)",
    defaultEnabled: false,
    color: "#9F1239",
    evaluate: (n) => clampVal(Math.pow(2, Math.min(n, 50))),
  },
];
