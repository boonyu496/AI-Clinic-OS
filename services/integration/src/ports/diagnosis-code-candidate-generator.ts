export interface DiagnosisCandidateGeneratorFactContext {
  ageYears?: number;
  gender?: string;
  vitals: Array<{ code: string; value: number; unit?: string }>;
}

export interface DiagnosisCandidateGeneratorInput {
  correlationId: string;
  subjective: string;
  objective: string;
  facts: DiagnosisCandidateGeneratorFactContext;
}

export interface DiagnosisCandidateGeneratorResult {
  provider: string;
  model: string;
  promptVersion: string;
  payload: unknown;
}

export class DiagnosisCandidateGeneratorError extends Error {
  readonly manualWorkflowRequired = true;

  constructor(
    readonly code: "GENERATOR_UNAVAILABLE" | "INVALID_OUTPUT",
    readonly retryable: boolean,
    readonly detailCode?: string,
  ) {
    super("编码候选暂时不可用。可继续检索或手写诊断并签署。");
    this.name = "DiagnosisCandidateGeneratorError";
  }
}

export interface DiagnosisCodeCandidateGenerator {
  readonly runtimeProvider?: string;
  generate(
    input: DiagnosisCandidateGeneratorInput,
  ): Promise<DiagnosisCandidateGeneratorResult>;
}
