import { isOfficialKnowledgeSourceKind } from "../../domain/knowledge-profile.js";
import type { StructuredDrugInstruction } from "../../domain/knowledge-drug-instruction.js";
import type { KnowledgeReferenceCatalogRepository } from "../../ports/knowledge-reference-catalog-repository.js";

export async function loadClinicReviewedDrugInstructions(input: {
  repository: KnowledgeReferenceCatalogRepository;
  tenantId: string;
  clinicId: string;
}): Promise<StructuredDrugInstruction[]> {
  const releases = await input.repository.listReleases({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const officialReleaseIds = releases
    .filter(
      (release) =>
        release.tenantId === input.tenantId &&
        release.clinicId === input.clinicId &&
        release.status === "ACTIVE" &&
        release.reviewStatus === "APPROVED" &&
        isOfficialKnowledgeSourceKind(release.sourceKind),
    )
    .map((release) => release.id);
  const listed = await Promise.all(
    officialReleaseIds.map((releaseId) =>
      input.repository.listDrugInstructionsByRelease({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        releaseId,
      }),
    ),
  );
  return listed
    .flat()
    .filter(
      (instruction) =>
        instruction.tenantId === input.tenantId &&
        instruction.clinicId === input.clinicId &&
        instruction.reviewStatus === "APPROVED" &&
        instruction.indications.length > 0,
    );
}
