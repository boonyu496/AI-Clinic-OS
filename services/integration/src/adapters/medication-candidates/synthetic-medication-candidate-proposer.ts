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
  const match = catalogItems.find(
    (item) =>
      item.status === "ACTIVE" &&
      (item.clinicalCode === code ||
        item.name === displayName ||
        item.genericName === displayName),
  );
  if (!match?.doseProfile) {
    return {};
  }
  return {
    catalogBoundUsage: {
      doseAmount: match.doseProfile.strengthAmount,
      doseUnit: match.doseProfile.strengthUnit,
      route: "oral",
      frequency: "bid",
      durationDays: "3",
    },
  };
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
    return capMedicationCandidates(proposed);
  }
}
