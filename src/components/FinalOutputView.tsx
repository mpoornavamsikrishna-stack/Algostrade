import { useState } from "react";
import JSZip from "jszip";
import { Archive, Check, Copy, Download } from "lucide-react";
import { CodeBlock } from "./CodeBlock";
import { ComplexityVisualizer } from "./ComplexityVisualizer";
import {
  generateGitHubCiWorkflow,
  generateUnitTestSuite,
} from "../utils/testSuiteGenerator";
import type { CoreLanguageId, SynthesisResult } from "../types/engine";

interface FinalOutputViewProps {
  result: SynthesisResult;
  selectedLang: string;
  onSelectLang: (lang: string) => void;
}

const LANG_OPTIONS: { id: CoreLanguageId; label: string; ext: string }[] = [
  { id: "python", label: "Python", ext: "py" },
  { id: "javascript", label: "JavaScript", ext: "js" },
  { id: "typescript", label: "TypeScript", ext: "ts" },
  { id: "java", label: "Java", ext: "java" },
  { id: "cpp", label: "C++", ext: "cpp" },
  { id: "c", label: "C", ext: "c" },
];

function buildMarkdownSpec(
  result: SynthesisResult,
  activeLangLabel: string,
  activeCode: string
): string {
  const { analysis, logic, algorithm, ilr, validation } = result;
  const passed = (validation.executionResults ?? []).filter((r) => r.passed).length;
  const total = (validation.executionResults ?? []).length;
  const unverified = (validation.languageStatuses ?? [])
    .filter((s) => s.status === "unverified")
    .map((s) => s.language);

  return `# ${analysis.title}

Domain: ${analysis.problemDomain}
Algorithm: ${algorithm.selectedAlgorithm}
Claimed Time Complexity: ${algorithm.timeComplexity}
Claimed Space Complexity: ${algorithm.spaceComplexity}
Verification Confidence: ${passed}/${total} JS tests passed (${
    result.meta?.sandboxEngine ?? "quickjs-wasm"
  })${
    validation.oracleSource === "independent_reference_and_spec"
      ? ", cross-checked with independent brute-force oracle"
      : ", model-generated tests"
  }${unverified.length ? `; ${unverified.join(", ")} not executed` : ""}

## 1. Problem Statement
${result.problemStatement}

## 2. Requirements, Inputs & Outputs
${analysis.summary}

### Inputs
${analysis.inputs
  .map(
    (i) => `- **${i.name}** (\`${i.type}\`): ${i.description} — _${i.constraints}_`
  )
  .join("\n")}

### Output
- \`${analysis.output.type}\`: ${analysis.output.description}

## 3. Logic & Conditions
Paradigm: ${logic.primaryParadigm}
${logic.controlFlowSummary}

### Decision Conditions
${logic.conditions
  .map(
    (c) =>
      `- **If** \`${c.condition}\` → ${c.trueAction} | **Else** → ${c.falseAction} _(${c.purpose})_`
  )
  .join("\n")}

## 4. Algorithm & Data Structures
${algorithm.selectionRationale}

${algorithm.dataStructures
  .map((ds) => `- **${ds.name}**: ${ds.role} (${ds.operationsUsed.join(", ")})`)
  .join("\n")}

## 5. Pseudocode
\`\`\`text
${ilr.pseudocode}
\`\`\`

## 6. Source Code (${activeLangLabel})
\`\`\`${activeLangLabel.toLowerCase()}
${activeCode}
\`\`\`
`;
}

export function FinalOutputView({
  result,
  selectedLang,
  onSelectLang,
}: FinalOutputViewProps) {
  const [copiedSpec, setCopiedSpec] = useState(false);

  const { analysis, logic, algorithm, ilr, code, validation } = result;
  const execResults = validation.executionResults ?? [];
  const passedCount = execResults.filter((r) => r.passed).length;

  const coreMatch = LANG_OPTIONS.find((l) => l.id === selectedLang);
  const activeLangLabel = coreMatch ? coreMatch.label : selectedLang;
  const activeExt = coreMatch ? coreMatch.ext : "txt";
  const activeSourceCode = coreMatch
    ? code[coreMatch.id]
    : code.extraLanguages?.[selectedLang] ?? code.python;

  const extraLangs = Object.keys(code.extraLanguages ?? {});

  const handleDownloadMarkdown = () => {
    const md = buildMarkdownSpec(result, activeLangLabel, activeSourceCode);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ilr.functionName}-specification.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ilr.functionName}.algosynth.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    const fn = ilr.functionName || "solve";
    zip.file(
      "README.md",
      buildMarkdownSpec(result, activeLangLabel, activeSourceCode)
    );
    zip.file(`src/${fn}.py`, code.python);
    zip.file(`src/${fn}.js`, code.javascript);
    zip.file(`src/${fn}.ts`, code.typescript);
    zip.file(`src/${fn}.java`, code.java);
    zip.file(`src/${fn}.cpp`, code.cpp);
    zip.file(`src/${fn}.c`, code.c);
    if (validation.referenceJs) {
      zip.file(`tests/${fn}.oracle.js`, validation.referenceJs);
    }
    const jestJsSuite = generateUnitTestSuite({
      framework: "jest-js",
      entryFunctionName: validation.entryFunctionName || fn,
      testCases: validation.testCases,
      executionResults: validation.executionResults,
      code,
      selfContained: true,
    });
    const jestTsSuite = generateUnitTestSuite({
      framework: "jest-ts",
      entryFunctionName: validation.entryFunctionName || fn,
      testCases: validation.testCases,
      executionResults: validation.executionResults,
      code,
      selfContained: true,
    });
    const pytestSuite = generateUnitTestSuite({
      framework: "pytest",
      entryFunctionName: validation.entryFunctionName || fn,
      testCases: validation.testCases,
      executionResults: validation.executionResults,
      code,
      selfContained: true,
    });
    zip.file(`tests/${jestJsSuite.fileName}`, jestJsSuite.sourceCode);
    zip.file(`tests/${jestTsSuite.fileName}`, jestTsSuite.sourceCode);
    zip.file(`tests/${pytestSuite.fileName}`, pytestSuite.sourceCode);
    zip.file(`tests/test_cases.json`, JSON.stringify(validation.testCases, null, 2));
    zip.file(`${fn}.algosynth.json`, JSON.stringify(result, null, 2));
    zip.file(
      ".github/workflows/algosynth-ci.yml",
      generateGitHubCiWorkflow(validation.entryFunctionName || fn)
    );
    for (const [lang, src] of Object.entries(code.extraLanguages ?? {})) {
      zip.file(`src/extra/${fn}.${lang.toLowerCase()}.txt`, src);
    }
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fn}-algosynth-bundle.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyMarkdown = async () => {
    const md = buildMarkdownSpec(result, activeLangLabel, activeSourceCode);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedSpec(true);
      setTimeout(() => setCopiedSpec(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const unverifiedLangs = (validation.languageStatuses ?? [])
    .filter((s) => s.status === "unverified")
    .map((s) => s.language);

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Layer 08 · Final Output Deliverable
          </p>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
            {analysis.title}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 font-mono tabular-nums">
            {algorithm.selectedAlgorithm} · Time {algorithm.timeComplexity} · Space{" "}
            {algorithm.spaceComplexity} · {passedCount}/{execResults.length} JS tests passed (
            {result.meta?.sandboxEngine ?? "quickjs-wasm"})
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Confidence:{" "}
            {validation.oracleSource === "independent_reference_and_spec"
              ? "Cross-checked with independent brute-force reference oracle"
              : "Model-generated test expectations"}
            {unverifiedLangs.length > 0
              ? ` · ${unverifiedLangs.join(", ")} unverified (not executed)`
              : ""}
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedSpec ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Copied Report</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Report</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Markdown</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Snapshot (.algosynth.json)</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadZip()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Export ZIP</span>
          </button>
        </div>
      </div>

      {/* Consolidated Algorithm & Logic Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Algorithm &amp; Data Structures
          </h3>
          <p className="text-sm text-slate-700 leading-relaxed">
            {algorithm.selectionRationale}
          </p>
          <div className="border-t border-slate-100 pt-3 space-y-2">
            {algorithm.dataStructures.map((ds, i) => (
              <div key={i} className="text-xs text-slate-700">
                <span className="font-semibold text-slate-900">{ds.name}:</span>{" "}
                {ds.role}
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Core Logic &amp; Branch Conditions
          </h3>
          <p className="text-sm text-slate-700 leading-relaxed">
            {logic.controlFlowSummary}
          </p>
          <div className="border-t border-slate-100 pt-3 space-y-2">
            {logic.conditions.map((c, i) => (
              <div key={i} className="text-xs text-slate-700 leading-relaxed">
                <span className="font-mono font-semibold text-slate-900">
                  if ({c.condition})
                </span>{" "}
                → {c.trueAction}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Interactive Time & Space Complexity Growth Curves */}
      <ComplexityVisualizer
        algorithmName={algorithm.selectedAlgorithm}
        timeComplexity={algorithm.timeComplexity}
        spaceComplexity={algorithm.spaceComplexity}
        alternatives={algorithm.alternativesConsidered}
        measuredBenchmarks={validation.measuredBenchmarks}
        compact
      />

      {/* Side-by-side Pseudocode & Source Code */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Pseudocode and Production Syntax
          </h3>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectLang(opt.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedLang === opt.id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
            {extraLangs.map((langName) => (
              <button
                key={langName}
                type="button"
                onClick={() => onSelectLang(langName)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedLang === langName
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {langName}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <CodeBlock
            code={ilr.pseudocode}
            languageLabel="Pseudocode"
            fileName={`${ilr.functionName}.pseudo.txt`}
            maxHeightClass="max-h-[520px]"
          />
          <CodeBlock
            code={activeSourceCode}
            languageLabel={activeLangLabel}
            fileName={`${ilr.functionName}.${activeExt}`}
            maxHeightClass="max-h-[520px]"
          />
        </div>
      </div>
    </div>
  );
}
