import { z } from "zod";

export const ProblemInputParamSchema = z.object({
  name: z.string().min(1),
  type: z.string().min(1),
  description: z.string().min(1),
  constraints: z.string().default("None specified"),
});

export const ProblemAnalysisSchema = z.object({
  title: z.string().min(1),
  problemDomain: z.string().min(1),
  summary: z.string().min(1),
  inputs: z.array(ProblemInputParamSchema).min(1),
  output: z.object({
    type: z.string().min(1),
    description: z.string().min(1),
  }),
  assumptionsAndConstraints: z.array(z.string()).default([]),
  edgeCasesIdentified: z.array(z.string()).default([]),
});

export const LogicConstructSchema = z.object({
  kind: z.enum([
    "sequence",
    "condition",
    "loop",
    "recursion",
    "state_transition",
    "early_exit",
  ]),
  label: z.string().min(1),
  rule: z.string().min(1),
  rationale: z.string().min(1),
});

export const ConditionBranchSchema = z.object({
  condition: z.string().min(1),
  trueAction: z.string().min(1),
  falseAction: z.string().min(1),
  purpose: z.string().min(1),
});

export const LogicIdentificationSchema = z.object({
  primaryParadigm: z.string().min(1),
  controlFlowSummary: z.string().min(1),
  constructs: z.array(LogicConstructSchema).min(1),
  conditions: z.array(ConditionBranchSchema).default([]),
  terminationGuarantee: z.string().min(1),
});

export const DataStructureChoiceSchema = z.object({
  name: z.string().min(1),
  role: z.string().min(1),
  operationsUsed: z.array(z.string()).default([]),
});

export const AlternativeApproachSchema = z.object({
  name: z.string().min(1),
  timeComplexity: z.string().min(1),
  spaceComplexity: z.string().min(1),
  tradeOff: z.string().min(1),
});

export const AlgorithmSelectionSchema = z.object({
  selectedAlgorithm: z.string().min(1),
  selectionRationale: z.string().min(1),
  dataStructures: z.array(DataStructureChoiceSchema).min(1),
  timeComplexity: z.string().min(1),
  spaceComplexity: z.string().min(1),
  alternativesConsidered: z.array(AlternativeApproachSchema).default([]),
});

export const IlrVariableSchema = z.object({
  name: z.string().min(1),
  abstractType: z.string().min(1),
  initialValue: z.string().default("unset"),
  role: z.string().min(1),
});

export const IlrStepSchema = z.object({
  stepNumber: z.number().int().min(1),
  indentLevel: z.number().int().min(0).max(6),
  op: z.enum([
    "INIT",
    "ASSIGN",
    "IF",
    "ELSE_IF",
    "ELSE",
    "LOOP_FOR",
    "LOOP_WHILE",
    "CALL",
    "RETURN",
  ]),
  statement: z.string().min(1),
  annotation: z.string().default(""),
});

export const IntermediateLogicSchema = z.object({
  functionName: z
    .string()
    .min(1)
    .regex(/^[A-Za-z_$][A-Za-z0-9_$]*$/, "Invalid identifier")
    .catch("solve"),
  parameters: z
    .array(
      z.object({
        name: z.string().min(1),
        abstractType: z.string().min(1),
      })
    )
    .default([]),
  returnType: z.string().min(1),
  variables: z.array(IlrVariableSchema).default([]),
  steps: z.array(IlrStepSchema).min(1),
  pseudocode: z.string().min(1),
});

export const CorePipelineSchema = z.object({
  analysis: ProblemAnalysisSchema,
  logic: LogicIdentificationSchema,
  algorithm: AlgorithmSelectionSchema,
  ilr: IntermediateLogicSchema,
});

export const ScriptCodeBundleSchema = z.object({
  python: z.string().min(1),
  javascript: z.string().min(1),
  typescript: z.string().min(1),
});

export const SystemsCodeBundleSchema = z.object({
  java: z.string().min(1),
  cpp: z.string().min(1),
  c: z.string().min(1),
});

export const FullCodeBundleSchema = z.object({
  python: z.string().min(1),
  javascript: z.string().min(1),
  typescript: z.string().min(1),
  java: z.string().min(1),
  cpp: z.string().min(1),
  c: z.string().min(1),
});

export const TestCaseSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(["nominal", "boundary", "edge", "stress"]).catch("nominal"),
  inputArgsJson: z.string().min(1),
  expectedOutputJson: z.string().min(1),
  explanation: z.string().default(""),
});

export const OracleValidationSchema = z.object({
  entryFunctionName: z.string().min(1).default("solve"),
  referenceJs: z.string().default(""),
  testCases: z.array(TestCaseSpecSchema).min(1).max(20),
  performanceNotes: z.string().default(""),
  invariantChecks: z.array(z.string()).default([]),
});

export const RepairBundleSchema = z.object({
  javascript: z.string().min(1),
  python: z.string().optional(),
  typescript: z.string().optional(),
  repairNotes: z.string().min(1),
});

export const ClarificationSchema = z.object({
  isClear: z.boolean(),
  questions: z
    .array(
      z.object({
        id: z.string().min(1),
        question: z.string().min(1),
        suggestedDefault: z.string().min(1),
      })
    )
    .max(5)
    .default([]),
  inferredAssumptions: z.array(z.string()).max(8).default([]),
  scopeWarning: z.string().optional(),
});

export const TranslateSchema = z.object({
  sourceCode: z.string().min(1),
});

export const SynthesisRequestSchema = z.object({
  problemStatement: z
    .string()
    .trim()
    .min(1, "Please provide a problem statement.")
    .max(6000, "Problem statement must be 6,000 characters or fewer."),
  constraintsHint: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .default(""),
  optimizationGoal: z
    .string()
    .trim()
    .max(120)
    .optional()
    .default("Balanced time and space"),
  clarifications: z
    .array(
      z.object({
        question: z.string().max(400),
        answer: z.string().max(500),
      })
    )
    .max(10)
    .optional()
    .default([]),
});

export const RunTestsRequestSchema = z.object({
  javascriptCode: z
    .string()
    .trim()
    .min(1, "Missing javascriptCode.")
    .max(50000, "Sandbox code exceeds maximum 50KB size limit."),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  testCases: z.array(TestCaseSpecSchema).min(1).max(25),
  referenceJs: z.string().max(50000).optional(),
  codeByLanguage: z
    .object({
      python: z.string().max(50000).optional(),
      typescript: z.string().max(50000).optional(),
      java: z.string().max(50000).optional(),
      cpp: z.string().max(50000).optional(),
      c: z.string().max(50000).optional(),
    })
    .optional(),
});

export const BenchmarkRequestSchema = z.object({
  javascriptCode: z.string().trim().min(1).max(50000),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  sampleInputArgsJson: z.string().trim().min(2).max(20000),
});

export const MutationTestRequestSchema = z.object({
  javascriptCode: z.string().trim().min(1).max(50000),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  testCases: z.array(TestCaseSpecSchema).min(1).max(25),
});

export const InvariantVerifyRequestSchema = z.object({
  javascriptCode: z.string().trim().min(1).max(50000),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  testCases: z.array(TestCaseSpecSchema).min(1).max(25),
  invariants: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        label: z.string().min(1).max(300),
        predicateJs: z.string().min(1).max(2000),
      })
    )
    .min(1)
    .max(12),
});

export const DecompileRequestSchema = z.object({
  sourceCode: z
    .string()
    .trim()
    .min(5, "Paste at least a short function body to decompile.")
    .max(15000, "Source code must be 15,000 characters or fewer."),
  sourceLanguage: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .optional()
    .default("auto"),
});

export const DecompileCoreSchema = z.object({
  inferredProblemStatement: z.string().min(1),
  core: CorePipelineSchema,
});

export const AdversarialTestRequestSchema = z.object({
  problemStatement: z.string().trim().min(1).max(6000),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  signatureSummary: z.string().trim().min(1).max(500),
  scenarioDescription: z
    .string()
    .trim()
    .min(3, "Describe the adversarial scenario in plain English.")
    .max(600),
  referenceJs: z.string().max(50000).optional(),
  javascriptCode: z.string().max(50000).optional(),
});

export const AdversarialTestOutputSchema = z.object({
  name: z.string().min(1),
  category: z.enum(["nominal", "boundary", "edge", "stress"]).catch("edge"),
  inputArgsJson: z.string().min(2),
  expectedOutputJson: z.string().min(1),
  explanation: z.string().default("Generated adversarial scenario"),
});

export const TraceRequestSchema = z.object({
  javascriptCode: z.string().trim().min(1).max(50000),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  inputArgsJson: z.string().trim().min(2).max(20000),
  testName: z.string().trim().max(120).optional().default("Selected Test"),
  testId: z.string().trim().max(80).optional(),
});

export const FuzzRequestSchema = z.object({
  javascriptCode: z.string().trim().min(1).max(50000),
  referenceJs: z.string().trim().min(1).max(50000),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  seedCases: z.array(TestCaseSpecSchema).min(1).max(25),
  iterations: z.number().int().min(10).max(200).optional().default(100),
});

export const ArenaBenchmarkRequestSchema = z.object({
  problemStatement: z.string().trim().min(1).max(6000),
  entryFunctionName: z.string().trim().min(1).max(80).default("solve"),
  signatureSummary: z.string().trim().min(1).max(500),
  alternativeName: z.string().trim().min(1).max(200),
  alternativeTimeComplexity: z.string().trim().min(1).max(80),
  alternativeSpaceComplexity: z.string().trim().min(1).max(80),
  testCases: z.array(TestCaseSpecSchema).min(1).max(25),
  sampleInputArgsJson: z.string().trim().min(2).max(20000),
});

export const ArenaCodeOutputSchema = z.object({
  javascript: z.string().min(1),
});

export const ScopeCheckRequestSchema = z.object({
  problemStatement: z.string().trim().min(1).max(6000),
  constraintsHint: z.string().trim().max(1000).optional().default(""),
});

export const ScopeCheckOutputSchema = z.object({
  isOutOfScope: z.boolean(),
  reason: z.string().optional(),
  subProblems: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        problemStatement: z.string().min(1),
        constraintsHint: z.string().default(""),
        optimizationGoal: z.string().default("Balanced time and space"),
      })
    )
    .max(4)
    .default([]),
});

export const SynthesisSnapshotSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string().min(1),
  problemStatement: z.string().min(1),
  analysis: CorePipelineSchema.shape.analysis,
  logic: CorePipelineSchema.shape.logic,
  algorithm: CorePipelineSchema.shape.algorithm,
  ilr: CorePipelineSchema.shape.ilr,
  code: FullCodeBundleSchema.extend({
    extraLanguages: z.record(z.string(), z.string()).optional(),
  }),
  validation: z.object({
    entryFunctionName: z.string().min(1),
    referenceJs: z.string().optional(),
    oracleSource: z.enum(["independent_reference_and_spec", "spec_only"]).optional(),
    repairAttempts: z.number().optional(),
    repairSummary: z.string().optional(),
    testCases: z.array(TestCaseSpecSchema).min(1),
    performanceNotes: z.string().default(""),
    invariantChecks: z.array(z.string()).default([]),
    executionResults: z.array(z.any()).optional(),
    languageStatuses: z.array(z.any()).optional(),
    measuredBenchmarks: z.array(z.any()).optional(),
    scaleLimit: z.any().optional(),
    mutationReport: z.any().optional(),
    fuzzReport: z.any().optional(),
    arenaBenchmarks: z.array(z.any()).optional(),
  }),
  meta: z
    .object({
      provider: z.string(),
      model: z.string(),
      sandboxEngine: z.string(),
      clarificationsApplied: z.array(z.string()).optional(),
      sourceMode: z.enum(["problem", "decompiled"]).optional(),
    })
    .optional(),
});

