import type {
  DiagnosisMaterialActor,
  DiagnosisMaterialOperation,
  DiagnosisMaterialDraftInput,
  DiagnosisMaterialDraft,
  DiagnosisMaterialDraftResult,
} from "../domain/diagnosis-material-draft.js";
export interface DiagnosisMaterialDraftRepository {
  findOperation(
    operation: DiagnosisMaterialOperation,
  ): Promise<DiagnosisMaterialDraftResult | undefined>;
  list(actor: DiagnosisMaterialActor): Promise<DiagnosisMaterialDraft[]>;
  submit(
    operation: DiagnosisMaterialOperation,
    input: DiagnosisMaterialDraftInput,
  ): Promise<DiagnosisMaterialDraftResult>;
}
