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

export interface TestExecutionResult {
  id: string;
  name: string;
  category: string;
  passed: boolean;
  actualOutputJson: string;
  expectedOutputJson: string;
  durationMs: number;
  error?: string;
}

export interface ValidationLayer {
  entryFunctionName: string;
  testCases: TestCaseSpec[];
  performanceNotes: string;
  invariantChecks: string[];
  executionResults?: TestExecutionResult[];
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
}
