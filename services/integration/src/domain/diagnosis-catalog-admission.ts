import { z } from "zod";
import type { ResourceScope } from "./authorization.js";
import type { ClinicMedicalProfileView } from "./clinic-medical-profile.js";
import type {
  DiagnosisCatalogRelease,
  SourceUseReceipt,
} from "./diagnosis-catalog-release.js";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import { requestContextSchema } from "./patient.js";

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const evidence = z
  .object({
    uri: z
      .string()
      .max(1000)
      .regex(/^(secure:\/\/|https:\/\/)/),
    sha256: sha,
  })
  .strict();
/** Server-held evidence of a separate, exact-version human decision; never a request grant. */
export const physicianCatalogCosignSchema = z
  .object({
    id: z.uuid(),
    scope: requestContextSchema,
    releaseId: z.uuid(),
    releaseVersion: z.number().int().positive(),
    sourceSha256: sha,
    previewSha256: sha,
    datasetVersion: z.string().min(1).max(100),
    sourceUseReceiptSha256: sha,
    medicalProfileVersion: z.number().int().positive(),
    medicineType: z.enum(["WESTERN", "INTEGRATED"]),
    decision: z.literal("APPROVED"),
    intendedUse: z.literal("FORMAL_DIAGNOSIS_CODING"),
    reviewedBy: z.string().min(1).max(128),
    practitionerRoleReference: z
      .string()
      .regex(/^PractitionerRole\/[A-Za-z0-9.-]{1,64}$/),
    reviewedAt: z.iso.datetime(),
    validUntil: z.iso.datetime(),
    currentClinicQualificationEvidence: evidence,
    exactCatalogCosignEvidence: evidence,
  })
  .strict();
export type PhysicianCatalogCosign = z.infer<
  typeof physicianCatalogCosignSchema
>;

export const diagnosisCatalogSelectionSchema = z
  .object({
    releaseId: z.uuid(),
    releaseVersion: z.number().int().positive(),
    sourceSha256: sha,
    previewSha256: sha,
    datasetVersion: z.string().min(1).max(100),
    medicalProfileVersion: z.number().int().positive(),
    sourceRow: z.number().int().min(2).max(50001),
    cosignId: z.uuid(),
  })
  .strict();
export type DiagnosisCatalogSelection = z.infer<
  typeof diagnosisCatalogSelectionSchema
>;
export const CONDITION_CATALOG_SELECTION_EXTENSION =
  "urn:ai-clinic:condition:diagnosis-catalog-selection:v1";

export function validatePhysicianCatalogCosign(
  input: unknown,
  scope: ResourceScope,
  release: DiagnosisCatalogRelease,
  profile: ClinicMedicalProfileView,
  sourceUse: SourceUseReceipt,
  now: Date,
): PhysicianCatalogCosign | undefined {
  const parsed = physicianCatalogCosignSchema.safeParse(input);
  if (!parsed.success) return undefined;
  const r = parsed.data;
  if (
    !profile.configured ||
    release.reviewStatus !== "APPROVED" ||
    !release.reviewedAt ||
    r.scope.tenantId !== scope.tenantId ||
    r.scope.clinicId !== scope.clinicId ||
    release.scope.tenantId !== scope.tenantId ||
    release.scope.clinicId !== scope.clinicId ||
    r.releaseId !== release.id ||
    r.releaseVersion !== release.version ||
    r.sourceSha256 !== release.sourceSha256 ||
    r.previewSha256 !== release.previewSha256 ||
    r.datasetVersion !== release.datasetVersion ||
    r.reviewedBy !== release.reviewedBy ||
    r.sourceUseReceiptSha256 !== hashCanonicalJson(sourceUse) ||
    r.medicalProfileVersion !== profile.version ||
    r.medicineType !== profile.medicineType ||
    Date.parse(r.reviewedAt) < Date.parse(sourceUse.reviewedAt) ||
    Date.parse(r.reviewedAt) < Date.parse(release.reviewedAt) ||
    Date.parse(r.reviewedAt) > now.getTime() ||
    Date.parse(r.validUntil) <= now.getTime() ||
    Date.parse(r.validUntil) <= Date.parse(r.reviewedAt)
  )
    return undefined;
  return r;
}
