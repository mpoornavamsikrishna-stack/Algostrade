export type LayerId =
  | 'input'
  | 'analysis'
  | 'logic'
  | 'algorithm'
  | 'ilr'
  | 'codegen'
  | 'validation'
  | 'output';

export type CoreLanguageId =
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'java'
  | 'cpp'
  | 'c';

export interface ProblemInputParam {
  name: string;
  type: string;
  description: string;
  constraints: string;
}

export interface ProblemAnalysisLayer {
  title: string;
  problemDomain: string;
  summary: string;
  inputs: ProblemInputParam[];
  output: {
    type: string;
    description: string;
  };
  assumptionsAndConstraints: string[];
  edgeCasesIdentified: string[];
}

export interface LogicConstruct {
  kind:
    | 'sequence'
    | 'condition'
    | 'loop'
    | 'recursion'
    | 'state_transition'
    | 'early_exit';
  label: string;
  rule: string;
  rationale: string;
}

export interface ConditionBranch {
  condition: string;
  trueAction: string;
  falseAction: string;
  purpose: string;
}

export interface LogicIdentificationLayer {
  primaryParadigm: string;
  controlFlowSummary: string;
  constructs: LogicConstruct[];
  conditions: ConditionBranch[];
  terminationGuarantee: string;
}

export interface DataStructureChoice {
  name: string;
  role: string;
  operationsUsed: string[];
}

export interface AlternativeApproach {
  name: string;
  timeComplexity: string;
  spaceComplexity: string;
  tradeOff: string;
}

export interface AlgorithmSelectionLayer {
  selectedAlgorithm: string;
  selectionRationale: string;
  dataStructures: DataStructureChoice[];
  timeComplexity: string;
  spaceComplexity: string;
  alternativesConsidered: AlternativeApproach[];
}

export interface IlrVariable {
  name: string;
  abstractType: string;
  initialValue: string;
  role: string;
}

export interface IlrStep {
  stepNumber: number;
  indentLevel: number;
  op:
    | 'INIT'
    | 'ASSIGN'
    | 'IF'
    | 'ELSE_IF'
    | 'ELSE'
    | 'LOOP_FOR'
    | 'LOOP_WHILE'
    | 'CALL'
    | 'RETURN';
  statement: string;
  annotation: string;
}

export interface IntermediateLogicLayer {
  functionName: string;
  parameters: { name: string; abstractType: string }[];
  returnType: string;
  variables: IlrVariable[];
  steps: IlrStep[];
  pseudocode: string;
}

export interface CodeGenerationLayer {
  python: string;
  javascript: string;
  typescript: string;
  java: string;
  cpp: string;
  c: string;
  extraLanguages?: Record<string, string>;
}

export interface TestCaseSpec {
  id: string;
  name: string;
  category: 'nominal' | 'boundary' | 'edge' | 'stress';
  inputArgsJson: string;
  expectedOutputJson: string;
  explanation: string;
}

export type OracleStatus =
  | 'matched'
  | 'mismatch'
  | 'oracle_error'
  | 'oracle_timeout'
  | 'not_checked';

export interface TestExecutionResult {
  id: string;
  name: string;
  category: string;
  passed: boolean;
  actualOutputJson: string;
  expectedOutputJson: string;
  durationMs: number;
  error?: string;
  oracleOutputJson?: string;
  oracleStatus?: OracleStatus;
}

export interface LanguageVerificationStatus {
  language: string;
  status: 'verified' | 'failed' | 'unverified';
  sandboxEngine: string;
  passedCount?: number;
  totalCount?: number;
  note: string;
  results?: TestExecutionResult[];
}

export interface MeasuredComplexityPoint {
  n: number;
  durationMs: number;
  opsCount?: number;
  memoryBytes?: number;
}

export interface SafeScaleLimitReport {
  maxSafeN: number;
  peakDurationMs: number;
  peakOpsCount: number;
  peakMemoryBytes: number;
  limitingFactor: 'passed_max_scale' | 'time_limit' | 'memory_limit' | 'scalar_only' | 'error';
  note: string;
}

export interface MutantOutcome {
  id: string;
  mutationType: string;
  originalSnippet: string;
  mutatedSnippet: string;
  killed: boolean;
  killedByTest?: string;
  error?: string;
}

export interface MutationTestReport {
  totalMutants: number;
  killedCount: number;
  survivedCount: number;
  mutationScorePct: number;
  mutants: MutantOutcome[];
}

export interface InvariantExecutionOutcome {
  id: string;
  label: string;
  predicateJs: string;
  passed: boolean;
  checkedCount: number;
  failingTestName?: string;
  error?: string;
}

export interface ExecutionTraceStep {
  stepIndex: number;
  lineNumber: number;
  event: 'call' | 'loop' | 'branch' | 'step' | 'return';
  summary: string;
  variables: Record<string, string>;
}

export interface ExecutionTraceResult {
  testId?: string;
  testName: string;
  entryFunctionName: string;
  inputArgsJson: string;
  outputJson: string;
  error?: string;
  truncated: boolean;
  steps: ExecutionTraceStep[];
}

export interface FuzzCounterexample {
  iteration: number;
  inputArgsJson: string;
  candidateOutputJson: string;
  oracleOutputJson: string;
  error?: string;
}

export interface DifferentialFuzzReport {
  totalRuns: number;
  passedRuns: number;
  failedRuns: number;
  elapsedMs: number;
  counterexamples: FuzzCounterexample[];
  note: string;
}

export interface ArenaBenchmarkEntry {
  id: string;
  name: string;
  timeComplexity: string;
  spaceComplexity: string;
  javascriptCode: string;
  passedCount: number;
  totalCount: number;
  measuredBenchmarks: MeasuredComplexityPoint[];
}

export interface SubProblemSuggestion {
  id: string;
  title: string;
  problemStatement: string;
  constraintsHint: string;
  optimizationGoal: string;
}

export interface ScopeCheckResult {
  isOutOfScope: boolean;
  reason?: string;
  subProblems: SubProblemSuggestion[];
}

export interface ValidationLayer {
  entryFunctionName: string;
  referenceJs?: string;
  oracleSource?: 'independent_reference_and_spec' | 'spec_only';
  repairAttempts?: number;
  repairSummary?: string;
  testCases: TestCaseSpec[];
  performanceNotes: string;
  invariantChecks: string[];
  executionResults?: TestExecutionResult[];
  languageStatuses?: LanguageVerificationStatus[];
  measuredBenchmarks?: MeasuredComplexityPoint[];
  scaleLimit?: SafeScaleLimitReport;
  mutationReport?: MutationTestReport;
  fuzzReport?: DifferentialFuzzReport;
  arenaBenchmarks?: ArenaBenchmarkEntry[];
}

export interface SynthesisResult {
  id: string;
  createdAt: string;
  problemStatement: string;
  analysis: ProblemAnalysisLayer;
  logic: LogicIdentificationLayer;
  algorithm: AlgorithmSelectionLayer;
  ilr: IntermediateLogicLayer;
  code: CodeGenerationLayer;
  validation: ValidationLayer;
  meta?: {
    provider: string;
    model: string;
    sandboxEngine: string;
    clarificationsApplied?: string[];
    sourceMode?: 'problem' | 'decompiled';
  };
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  suggestedDefault: string;
}

export interface ClarificationResult {
  isClear: boolean;
  questions: ClarificationQuestion[];
  inferredAssumptions: string[];
  scopeWarning?: string;
}

export interface CapabilitiesInfo {
  provider: string;
  primaryModel: string;
  fallbackModel: string;
  sandboxMode: 'piston' | 'quickjs-wasm';
  supportedExecutionLanguages: string[];
  authRequired: boolean;
}
