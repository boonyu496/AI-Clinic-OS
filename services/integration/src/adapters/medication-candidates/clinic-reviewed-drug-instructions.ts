import { isOfficialKnowledgeSourceKind } from "../../domain/knowledge-profile.js";
import {
  canUseDrugInstructionSource,
  drugInstructionMatchesSource,
  hasIndependentDrugInstructionReview,
  hasValidKnowledgeReleaseSource,
} from "../../domain/knowledge-provenance.js";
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
  const usableReleases = releases.filter(
    (release) =>
      release.tenantId === input.tenantId &&
      release.clinicId === input.clinicId &&
      release.status === "ACTIVE" &&
      release.reviewStatus === "APPROVED" &&
      canUseDrugInstructionSource(release) &&
      hasValidKnowledgeReleaseSource(release, new Date(), true),
  );
  const listed = await Promise.all(
    usableReleases.map(async (release) => {
      const scope = {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        releaseId: release.id,
      };
      const [instructions, products] = await Promise.all([
        input.repository.listDrugInstructionsByRelease(scope),
        input.repository.listDrugs(scope),
      ]);
      return instructions.filter(
        (instruction) =>
          instruction.releaseId === release.id &&
          hasIndependentDrugInstructionReview(instruction, release) &&
          drugInstructionMatchesSource(
            instruction,
            release,
            products.filter(
              (product) =>
                product.tenantId === input.tenantId &&
                product.clinicId === input.clinicId &&
                product.releaseId === release.id,
            ),
          ),
      );
    }),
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
