export type ScribeNoteDraftGeneratorErrorCode =
  "NOTE_DRAFT_GENERATOR_UNAVAILABLE" | "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT";

export interface ScribeNoteDraftGeneratorField {
  field: string;
  text: string;
  sourceSpanIds: string[];
  uncertaintyPreserved: boolean;
}

export interface ScribeNoteDraftGeneratorResult {
  formalState: "DRAFT_AI_GENERATED";
  draftOnly: true;
  provider: string;
  model: string;
  modelVersion: string;
  fields: ScribeNoteDraftGeneratorField[];
}

export interface ScribeNoteDraftGeneratorInput {
  tenantId: string;
  clinicId: string;
  encounterId: string;
  transcriptId: string;
  correlationId: string;
  spans: Array<{
    id: string;
    speaker: "DOCTOR" | "PATIENT" | "UNKNOWN";
    text: string;
    uncertainty: "NONE" | "LOW_CONFIDENCE" | "UNRECOGNIZED" | "AMBIGUOUS";
  }>;
}

export interface ScribeNoteDraftGenerator {
  generate(
    input: ScribeNoteDraftGeneratorInput,
  ): Promise<ScribeNoteDraftGeneratorResult>;
}

export class ScribeNoteDraftGeneratorError extends Error {
  readonly manualWorkflowRequired = true;

  constructor(
    readonly code: ScribeNoteDraftGeneratorErrorCode,
    readonly retryable: boolean,
    readonly detailCode?: string,
  ) {
    super("病历草稿生成不可用，请继续手工记录。");
    this.name = "ScribeNoteDraftGeneratorError";
  }
}
