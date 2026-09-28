import { isOfficialKnowledgeSourceKind } from "../../domain/knowledge-profile.js";
import type { StructuredDrugInstruction } from "../../domain/knowledge-drug-instruction.js";
import type { KnowledgeReferenceCatalogRepository } from "../../ports/knowledge-reference-catalog-repository.js";
import type {
  KnowledgeHerbRecord,
  KnowledgeTcmFormulaRecord,
} from "../../domain/knowledge-tcm-ingestion.js";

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

export async function loadClinicReviewedHerbs(input: {
  repository: KnowledgeReferenceCatalogRepository;
  tenantId: string;
  clinicId: string;
}): Promise<KnowledgeHerbRecord[]> {
  const releases = await input.repository.listReleases({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const officialReleases = releases.filter(
    (release) =>
      release.tenantId === input.tenantId &&
      release.clinicId === input.clinicId &&
      release.status === "ACTIVE" &&
      release.reviewStatus === "APPROVED" &&
      isOfficialKnowledgeSourceKind(release.sourceKind),
  );
  const listed = await Promise.all(
    officialReleases.map(async (release) => {
      const herbs = await input.repository.listHerbs({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        releaseId: release.id,
      });
      return herbs.map((herb) => ({
        ...herb,
        releaseVersionLabel: release.versionLabel,
        releaseContentSha256: release.contentSha256,
      }));
    }),
  );
  return listed
    .flat()
    .filter(
      (herb) =>
        herb.tenantId === input.tenantId &&
        herb.clinicId === input.clinicId &&
        herb.reviewStatus === "APPROVED" &&
        typeof herb.indications === "string" &&
        herb.indications.trim().length > 0,
    );
}

export async function loadClinicReviewedFormulas(input: {
  repository: KnowledgeReferenceCatalogRepository;
  tenantId: string;
  clinicId: string;
}): Promise<KnowledgeTcmFormulaRecord[]> {
  const releases = await input.repository.listReleases({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const officialReleases = releases.filter(
    (release) =>
      release.tenantId === input.tenantId &&
      release.clinicId === input.clinicId &&
      release.status === "ACTIVE" &&
      release.reviewStatus === "APPROVED" &&
      (isOfficialKnowledgeSourceKind(release.sourceKind) ||
        release.sourceKind === "INTERNAL"),
  );
  const listed = await Promise.all(
    officialReleases.map(async (release) => {
      const formulas = await input.repository.listFormulas({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        releaseId: release.id,
      });
      return formulas.map((f) => ({
        ...f,
        releaseVersionLabel: release.versionLabel,
        releaseContentSha256: release.contentSha256,
      }));
    }),
  );
  return listed
    .flat()
    .filter(
      (formula) =>
        formula.tenantId === input.tenantId &&
        formula.clinicId === input.clinicId &&
        formula.reviewStatus === "APPROVED" &&
        typeof formula.indications === "string" &&
        formula.indications.trim().length > 0 &&
        formula.composition &&
        formula.composition.length > 0,
    );
}
