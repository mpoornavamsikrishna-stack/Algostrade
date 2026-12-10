import { useState } from "react";
import { Plus } from "lucide-react";
import { CodeBlock } from "./CodeBlock";
import type {
  CodeGenerationLayer,
  CoreLanguageId,
  IntermediateLogicLayer,
} from "../types/engine";

interface CodeGenerationViewProps {
  code: CodeGenerationLayer;
  ilr: IntermediateLogicLayer;
  title: string;
  selectedLang: string;
  onSelectLang: (lang: string) => void;
  onTranslateExtraLanguage: (language: string) => Promise<void>;
  isTranslating: boolean;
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
  onSelectLang,
  onTranslateExtraLanguage,
  isTranslating,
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
          return (
            <button
              key={lang.id}
              type="button"
              onClick={() => onSelectLang(lang.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {lang.label}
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
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {langName}
            </button>
          );
        })}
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
