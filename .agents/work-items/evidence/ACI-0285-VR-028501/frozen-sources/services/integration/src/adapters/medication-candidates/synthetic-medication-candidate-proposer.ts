import type {
  MedicationCandidateProposeInput,
  MedicationCandidateProposer,
} from "../../ports/medication-candidate-proposer.js";
import {
  bindCatalogToProposedCandidate,
  capMedicationCandidates,
  l4SyntheticProposerVersion,
  type ProposedMedicationCandidate,
} from "../../domain/medication-candidates.js";
import type { KnowledgeEvidencePackItem } from "../../domain/knowledge-retrieval.js";

const CANDIDATE_KINDS = new Set(["drug", "herb", "formula"]);

function catalogBoundWesternUsage(
  catalogItems: MedicationCandidateProposeInput["catalogItems"],
  code: string,
  displayName: string,
): Pick<ProposedMedicationCandidate, "catalogBoundUsage"> {
  void catalogItems;
  void code;
  void displayName;
  // Non-negotiable: synthetic proposer must not invent dosage, route, frequency,
  // or durationDays without an active, clinician-approved drug instruction.
  return {};
}

function kindOf(
  identityKind: KnowledgeEvidencePackItem["identityKind"],
): ProposedMedicationCandidate["kind"] | null {
  if (identityKind === "drug") return "WESTERN_DRUG";
  if (identityKind === "herb") return "TCM_HERB";
  if (identityKind === "formula") return "TCM_FORMULA";
  return null;
}

/**
 * Deterministic name-only proposer. Uses clinic APPROVED evidence identities
 * already ranked by Knowledge Profile. Does not invent doses, codes, or
 * official labels for SYNTHETIC sources.
 */
export class SyntheticMedicationCandidateProposer implements MedicationCandidateProposer {
  readonly id = l4SyntheticProposerVersion;
  readonly version = l4SyntheticProposerVersion;
  readonly liveLlm = false as const;

  async propose(
    input: MedicationCandidateProposeInput,
  ): Promise<ProposedMedicationCandidate[]> {
    void input.tenantId;
    void input.clinicId;
    void input.encounterId;
    void input.diagnoses;
    const proposed: ProposedMedicationCandidate[] = [];
    for (const item of input.evidence.items) {
      if (!CANDIDATE_KINDS.has(item.identityKind)) {
        continue;
      }
      const kind = kindOf(item.identityKind);
      if (!kind) {
        continue;
      }
      proposed.push(
        bindCatalogToProposedCandidate({
          candidate: {
            candidateId: `l4:${item.evidenceId}`,
            kind,
            code: item.code,
            displayName: item.title,
            evidence: [item],
            ...(kind === "WESTERN_DRUG"
              ? catalogBoundWesternUsage(
                  input.catalogItems,
                  item.code,
                  item.title,
                )
              : {}),
          },
          catalogItems: input.catalogItems,
        }),
      );
    }
    if (
      proposed.length === 0 &&
      input.evidence.items.length === 0 &&
      input.diagnoses.length > 0 &&
      input.catalogItems &&
      input.catalogItems.length > 0
    ) {
      for (const item of input.catalogItems) {
        if (item.status !== "ACTIVE" || !item.clinicalCode) {
          continue;
        }
        proposed.push(
          bindCatalogToProposedCandidate({
            candidate: {
              candidateId: `l4:catalog:${item.id}`,
              kind: "WESTERN_DRUG",
              code: item.clinicalCode,
              displayName: item.genericName || item.name,
              evidence: [],
              ...catalogBoundWesternUsage(
                input.catalogItems,
                item.clinicalCode,
                item.genericName || item.name,
              ),
            },
            catalogItems: input.catalogItems,
          }),
        );
      }
    }
    return capMedicationCandidates(proposed);
  }
}
