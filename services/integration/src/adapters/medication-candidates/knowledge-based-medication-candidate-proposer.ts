import type {
  MedicationCandidateProposeInput,
  MedicationCandidateProposer,
} from "../../ports/medication-candidate-proposer.js";
import {
  l4ClinicalKnowledgeProposerVersion,
  proposeFromReviewedInstructions,
} from "../../domain/medication-candidates.js";
import { isConfirmedConditionFact } from "../../domain/clinical-history.js";
import { isOfficialKnowledgeSourceKind } from "../../domain/knowledge-profile.js";

/**
 * 真实临床知识提出器。
 *
 * 只在现行官方知识检索可用时，从同诊所已审核结构化说明书的适应证提出西药候选。
 * 身份检索的标题、摘要和药品编码不是适应证。中药方剂与中草药记录没有可审适应证字段，
 * 因此这里不生成这两类 L4 候选。
 */
export class KnowledgeBasedMedicationCandidateProposer implements MedicationCandidateProposer {
  readonly id = l4ClinicalKnowledgeProposerVersion;
  readonly version = l4ClinicalKnowledgeProposerVersion;
  readonly liveLlm = false as const;

  async propose(
    input: MedicationCandidateProposeInput,
  ): Promise<Awaited<ReturnType<typeof proposeFromReviewedInstructions>>> {
    if (
      input.evidence.state !== "ready" ||
      input.evidence.abstention !== null ||
      !input.evidence.items.some((item) =>
        isOfficialKnowledgeSourceKind(item.sourceType),
      )
    ) {
      return [];
    }
    const confirmed = input.diagnoses.filter(isConfirmedConditionFact);
    if (confirmed.length === 0) {
      return [];
    }
    return proposeFromReviewedInstructions({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      diagnoses: confirmed,
      instructions: input.reviewedInstructions ?? [],
      catalogItems: input.catalogItems,
    });
  }
}
