import { z } from "zod";
import type { DiagnosisCatalogPreview } from "./diagnosis-catalog-preview.js";
import type { ResourceScope } from "./authorization.js";
import { requestContextSchema } from "./patient.js";

const sha = z.string().regex(/^[a-f0-9]{64}$/);
export const sourceUseReceiptSchema = z
  .object({
    id: z.uuid(),
    scope: requestContextSchema,
    sourceSha256: sha,
    previewSha256: sha,
    datasetVersion: z.string().min(1).max(100),
    decision: z.literal("APPROVED"),
    intendedUse: z.literal("INTERNAL_DIAGNOSIS_CODING"),
    reviewedBy: z.string().min(1).max(128),
    reviewedAt: z.iso.datetime(),
    validUntil: z.iso.datetime(),
    evidence: z
      .object({
        uri: z
          .string()
          .max(1000)
          .regex(/^(https:\/\/|secure:\/\/)/),
        sha256: sha,
      })
      .strict(),
  })
  .strict();
export type SourceUseReceipt = z.infer<typeof sourceUseReceiptSchema>;

/** A legal/source-use receipt is separate from the clinician's suitability decision. */
export function validateSourceUseReceipt(
  input: unknown,
  scope: ResourceScope,
  preview: DiagnosisCatalogPreview,
  now: Date,
): SourceUseReceipt | undefined {
  const parsed = sourceUseReceiptSchema.safeParse(input);
  if (!parsed.success) return undefined;
  const receipt = parsed.data;
  if (
    receipt.scope.tenantId !== scope.tenantId ||
    receipt.scope.clinicId !== scope.clinicId ||
    receipt.sourceSha256 !== preview.source.sourceSha256 ||
    receipt.previewSha256 !== preview.contentSha256 ||
    receipt.datasetVersion !== preview.source.datasetVersion ||
    Date.parse(receipt.reviewedAt) > now.getTime() ||
    Date.parse(receipt.validUntil) <= now.getTime() ||
    Date.parse(receipt.validUntil) <= Date.parse(receipt.reviewedAt)
  )
    return undefined;
  return receipt;
}

export interface DiagnosisCatalogRelease {
  id: string;
  scope: ResourceScope;
  sourceSha256: string;
  previewSha256: string;
  datasetVersion: string;
  sourceRows: number;
  status: "STAGED";
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
  version: number;
  importedBy: string;
  importedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  usableForFormalDiagnosis: false;
}
export interface CatalogActor {
  id: string;
  role: "DOCTOR" | "CLINIC_ADMIN";
  scope: ResourceScope;
  correlationId: string;
}
export interface CatalogOperation extends CatalogActor {
  key: string;
  fingerprint: string;
}
export interface CatalogOperationResult {
  release: DiagnosisCatalogRelease;
  replayed: boolean;
}
export const catalogReviewSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().trim().min(1).max(1000),
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export type CatalogReview = z.infer<typeof catalogReviewSchema>;
