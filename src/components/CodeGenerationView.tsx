import { useState } from "react";
import { AlertCircle, CheckCircle2, Info, Play, Plus } from "lucide-react";
import { CodeBlock } from "./CodeBlock";
import type {
  CodeGenerationLayer,
  CoreLanguageId,
  IntermediateLogicLayer,
  LanguageVerificationStatus,
} from "../types/engine";

interface CodeGenerationViewProps {
  code: CodeGenerationLayer;
  ilr: IntermediateLogicLayer;
  title: string;
  selectedLang: string;
  languageStatuses?: LanguageVerificationStatus[];
  onSelectLang: (lang: string) => void;
  onTranslateExtraLanguage: (language: string) => Promise<void>;
  isTranslating: boolean;
  onRunPythonWasm?: () => Promise<void>;
  isRunningPythonWasm?: boolean;
  pythonWasmStatusText?: string | null;
}

const CORE_LANGUAGES: {
  id: CoreLanguageId;
  label: string;
  ext: string;
}[] = [
  { id: "python", label: "Python", ext: "py" },
  { id: "javascript", label: "JavaScript", ext: "js" },
  { id: "typescript", label: "TypeScript", ext: "ts" },
  { id: "java", label: "Java", ext: "java" },
  { id: "cpp", label: "C++", ext: "cpp" },
  { id: "c", label: "C", ext: "c" },
];

const EXTRA_LANGUAGE_OPTIONS = [
  { name: "Go", ext: "go" },
  { name: "Rust", ext: "rs" },
  { name: "C#", ext: "cs" },
  { name: "Kotlin", ext: "kt" },
  { name: "Swift", ext: "swift" },
  { name: "Ruby", ext: "rb" },
];

export function CodeGenerationView({
  code,
  ilr,
  title,
  selectedLang,
  languageStatuses = [],
  onSelectLang,
  onTranslateExtraLanguage,
  isTranslating,
  onRunPythonWasm,
  isRunningPythonWasm = false,
  pythonWasmStatusText,
}: CodeGenerationViewProps) {
  const [targetExtra, setTargetExtra] = useState("Go");

  const extraEntries = Object.entries(code.extraLanguages ?? {});

  const getActiveCode = (): { source: string; label: string; fileName: string } => {
    const core = CORE_LANGUAGES.find((l) => l.id === selectedLang);
    if (core) {
      return {
        source: code[core.id] || "",
        label: core.label,
        fileName: `${ilr.functionName}.${core.ext}`,
      };
    }
    const extraSource = code.extraLanguages?.[selectedLang] ?? "";
    const extraMeta = EXTRA_LANGUAGE_OPTIONS.find((e) => e.name === selectedLang);
    return {
      source: extraSource,
      label: selectedLang,
      fileName: `${ilr.functionName}.${extraMeta?.ext ?? "txt"}`,
    };
  };

  const active = getActiveCode();
  const activeStatus = languageStatuses.find(
    (s) => s.language.toLowerCase() === active.label.toLowerCase()
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Layer 06 · Code Generation Engine
          </p>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
            Target Language Implementations
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Compiled directly from the Layer 05 Intermediate Logic Representation for {title}.
          </p>
        </div>

        {/* Add additional language from ILR */}
        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Additional target language"
            value={targetExtra}
            onChange={(e) => setTargetExtra(e.target.value)}
            className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            {EXTRA_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.name} value={opt.name}>
                {opt.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={isTranslating}
            onClick={() => onTranslateExtraLanguage(targetExtra)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isTranslating ? "Generating..." : "Synthesize Language"}</span>
          </button>
        </div>
      </div>

      {/* Language Selector Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full">
        {CORE_LANGUAGES.map((lang) => {
          const isActive = selectedLang === lang.id;
          const st = languageStatuses.find(
            (s) => s.language.toLowerCase() === lang.label.toLowerCase()
          );
          const tag =
            st?.status === "verified"
              ? "Verified"
              : st?.status === "failed"
              ? "Failed"
              : "Unverified";

          return (
            <button
              key={lang.id}
              type="button"
              onClick={() => onSelectLang(lang.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>{lang.label}</span>
              <span
                className={`text-[10px] font-mono ${
                  tag === "Verified"
                    ? "text-emerald-700"
                    : tag === "Failed"
                    ? "text-red-600"
                    : "text-slate-400"
                }`}
              >
                · {tag}
              </span>
            </button>
          );
        })}
        {extraEntries.map(([langName]) => {
          const isActive = selectedLang === langName;
          return (
            <button
              key={langName}
              type="button"
              onClick={() => onSelectLang(langName)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>{langName}</span>
              <span className="text-[10px] font-mono text-slate-400">
                · Unverified
              </span>
            </button>
          );
        })}
      </div>

      {/* Explicit Execution Verification Status */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-xs ${
          activeStatus?.status === "verified"
            ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
            : activeStatus?.status === "failed"
            ? "border-red-200 bg-red-50/70 text-red-900"
            : "border-slate-200 bg-slate-50 text-slate-700"
        }`}
      >
        <div className="flex items-center gap-2">
          {activeStatus?.status === "verified" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : activeStatus?.status === "failed" ? (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-slate-500 shrink-0" />
          )}
          <span>
            <strong>{active.label}:</strong>{" "}
            {isRunningPythonWasm && selectedLang === "python" && pythonWasmStatusText
              ? pythonWasmStatusText
              : activeStatus?.note ??
                "Unverified — static ILR-derived code; not executed in the test sandbox."}
          </span>
        </div>

        {selectedLang === "python" && onRunPythonWasm && (
          <button
            type="button"
            disabled={isRunningPythonWasm}
            onClick={() => void onRunPythonWasm()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3 h-3" />
            <span>
              {isRunningPythonWasm
                ? "Running Pyodide..."
                : "Verify Python (Browser WASM)"}
            </span>
          </button>
        )}
      </div>

      <CodeBlock
        code={active.source}
        languageLabel={active.label}
        fileName={active.fileName}
        maxHeightClass="max-h-[600px]"
      />
    </div>
  );
}
