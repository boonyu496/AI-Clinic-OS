import { readFileSync } from "node:fs";
import { vi, type Mock } from "vitest";
import type { ClinicMedicalProfileRecord } from "../domain/clinic-medical-profile.js";
import type { DiagnosisCatalogPreview } from "../domain/diagnosis-catalog-preview.js";
import type { DiagnosisCatalogSelection } from "../domain/diagnosis-catalog-admission.js";
import { buildNhc2022Preview } from "../adapters/diagnosis-code-catalog/nhc-2022-preview.js";
import { hashCanonicalJson } from "../domain/canonical-json-hash.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PhysicianCatalogCosign } from "../domain/diagnosis-catalog-admission.js";
import type {
  SourceUseReceipt,
  DiagnosisCatalogRelease,
} from "../domain/diagnosis-catalog-release.js";
import type { DiagnosisCatalogReleaseRepository } from "../ports/diagnosis-catalog-release-repository.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import { DiagnosisCatalogFormalService } from "./diagnosis-catalog-formal-service.js";

const file = process.env.ACI0365_TEST_WORKBOOK_PATH;
if (!file)
  throw new Error(
    "Pinned official 2022 workbook required; no skipped evidence",
  );
export const preview = buildNhc2022Preview(readFileSync(file));
export const scope = {
  tenantId: "SYNTHETIC-tenant",
  clinicId: "SYNTHETIC-clinic",
};
export const principal: AuthenticatedPrincipal = {
  id: "SYNTHETIC-doctor",
  roleAssignments: [{ ...scope, active: true, role: "DOCTOR" }],
  clinicMemberships: [{ ...scope, active: true }],
  clinicalQualifications: [
    {
      ...scope,
      active: true,
      type: "PHYSICIAN",
      practitionerReference: "PractitionerRole/SYNTHETIC-role",
    },
  ],
};
interface FormalFixture {
  now: Date;
  release: DiagnosisCatalogRelease;
  sourceUse: SourceUseReceipt;
  cosign: PhysicianCatalogCosign;
  profile: ClinicMedicalProfileRecord;
  repository: DiagnosisCatalogReleaseRepository;
  profiles: ClinicMedicalProfileRepository & {
    find: Mock;
    findPendingWrite: Mock;
  };
  uses: { read: Mock };
  cosigns: { read: Mock };
  service: DiagnosisCatalogFormalService;
  row: DiagnosisCatalogPreview["entries"][number];
  selection: DiagnosisCatalogSelection;
  code: Array<{ system: string; code: string; display: string }>;
}
export function formalFixture(): FormalFixture {
  const now = new Date(),
    before = new Date(now.getTime() - 60000).toISOString();
  const release: DiagnosisCatalogRelease = {
    id: "c0f0852e-23a5-4ae8-b27e-97628f6747d2",
    scope,
    sourceSha256: preview.source.sourceSha256,
    previewSha256: preview.contentSha256,
    datasetVersion: preview.source.datasetVersion,
    sourceRows: preview.entries.length,
    status: "STAGED",
    reviewStatus: "APPROVED",
    version: 2,
    importedBy: "SYNTHETIC-admin",
    importedAt: before,
    reviewedBy: principal.id,
    reviewedAt: before,
    usableForFormalDiagnosis: false,
  };
  const sourceUse: SourceUseReceipt = {
    id: "66b7a460-4a85-4029-87ea-5cb56610ff5c",
    scope,
    sourceSha256: release.sourceSha256,
    previewSha256: release.previewSha256,
    datasetVersion: release.datasetVersion,
    decision: "APPROVED",
    intendedUse: "INTERNAL_DIAGNOSIS_CODING",
    reviewedBy: "SYNTHETIC-rights-reviewer",
    reviewedAt: before,
    validUntil: new Date(now.getTime() + 3600000).toISOString(),
    evidence: {
      uri: "secure://SYNTHETIC_FIXTURE_ONLY/not-authorization",
      sha256: "a".repeat(64),
    },
  };
  const profile = {
    ...scope,
    medicineType: "WESTERN" as const,
    version: 3,
    lastIdempotencyKey: "fixture-key",
    lastCorrelationId: "fixture-corr",
    createdAt: before,
    updatedAt: before,
    updatedBy: "SYNTHETIC-admin",
  };
  const cosign: PhysicianCatalogCosign = {
    id: "39d2ed3f-7bc4-43c4-9f48-645e1388e7de",
    scope,
    releaseId: release.id,
    releaseVersion: release.version,
    sourceSha256: release.sourceSha256,
    previewSha256: release.previewSha256,
    datasetVersion: release.datasetVersion,
    sourceUseReceiptSha256: hashCanonicalJson(sourceUse),
    medicalProfileVersion: profile.version,
    medicineType: profile.medicineType,
    decision: "APPROVED",
    intendedUse: "FORMAL_DIAGNOSIS_CODING",
    reviewedBy: principal.id,
    practitionerRoleReference: "PractitionerRole/SYNTHETIC-role",
    reviewedAt: before,
    validUntil: sourceUse.validUntil,
    currentClinicQualificationEvidence: sourceUse.evidence,
    exactCatalogCosignEvidence: sourceUse.evidence,
  };
  const repository: DiagnosisCatalogReleaseRepository = {
    findOperation: vi.fn(),
    stage: vi.fn(),
    list: vi.fn(),
    review: vi.fn(),
    read: vi.fn().mockImplementation(async () => ({
      release,
      preview,
      sourceUseReceipt: sourceUse,
    })),
  };
  const profiles = {
    find: vi.fn().mockResolvedValue(profile),
    findPendingWrite: vi.fn(),
    findReceipt: vi.fn(),
    saveWithAudit: vi.fn(),
  } satisfies ClinicMedicalProfileRepository;
  const uses = { read: vi.fn().mockResolvedValue(sourceUse) },
    cosigns = { read: vi.fn().mockResolvedValue(cosign) };
  const service = new DiagnosisCatalogFormalService(
    repository,
    uses,
    cosigns,
    profiles,
    () => now,
  );
  const row = preview.entries.find(
    (r) => r.kind === "PRIMARY" && /^K04\./.test(r.mainCode),
  )!;
  const selection = {
    releaseId: release.id,
    releaseVersion: release.version,
    sourceSha256: release.sourceSha256,
    previewSha256: release.previewSha256,
    datasetVersion: release.datasetVersion,
    medicalProfileVersion: profile.version,
    sourceRow: row.sourceRow,
    cosignId: cosign.id,
  };
  const code = [
    { system: preview.system, code: row.mainCode, display: row.display },
  ];
  return {
    now,
    release,
    sourceUse,
    cosign,
    profile,
    repository,
    profiles,
    uses,
    cosigns,
    service,
    row,
    selection,
    code,
  };
}
