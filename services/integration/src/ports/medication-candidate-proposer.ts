import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { ProposedMedicationCandidate } from "../domain/medication-candidates.js";
import type { ConditionDto } from "../domain/clinical-history.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import type { KnowledgeRetrievalResult } from "../domain/knowledge-retrieval.js";
import type {
  KnowledgeHerbRecord,
  KnowledgeTcmFormulaRecord,
} from "../domain/knowledge-tcm-ingestion.js";

export interface MedicationCandidateProposeInput {
  tenantId: string;
  clinicId: string;
  encounterId: string;
  diagnoses: readonly ConditionDto[];
  evidence: KnowledgeRetrievalResult;
  catalogItems: readonly DrugCatalogItem[];
  reviewedInstructions?: readonly StructuredDrugInstruction[];
  reviewedHerbs?: readonly KnowledgeHerbRecord[];
  reviewedFormulas?: readonly KnowledgeTcmFormulaRecord[];
}

export interface MedicationCandidateProposer {
  readonly id: string;
  readonly version: string;
  readonly liveLlm: false;
  propose(
    input: MedicationCandidateProposeInput,
  ): Promise<ProposedMedicationCandidate[]>;
}
