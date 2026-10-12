import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import registry from "./diagnosis-source-registry-2022.json" with { type: "json" };
import type { DiagnosisCatalogPreview } from "./diagnosis-catalog-preview.js";
import { validateSourceUseReceipt } from "./diagnosis-catalog-release.js";

const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const preview = {
  source: registry,
  contentSha256: registry.expectedPreviewContentSha256,
} as unknown as DiagnosisCatalogPreview;
const now = new Date("2026-10-11T10:00:00Z");
const receipt = () => ({
  id: randomUUID(),
  scope,
  sourceSha256: registry.sourceSha256,
  previewSha256: registry.expectedPreviewContentSha256,
  datasetVersion: registry.datasetVersion,
  decision: "APPROVED",
  intendedUse: "INTERNAL_DIAGNOSIS_CODING",
  reviewedBy: "source-rights-reviewer",
  reviewedAt: "2026-10-10T10:00:00Z",
  validUntil: "2026-11-10T10:00:00Z",
  evidence: { uri: "secure://fixture/source-use", sha256: "a".repeat(64) },
});
describe("catalog source-use binding", () => {
  it("accepts only an exact version, scope and valid decision", () => {
    expect(
      validateSourceUseReceipt(receipt(), scope, preview, now),
    ).toBeDefined();
  });
  it.each([
    { scope: { ...scope, clinicId: "other" } },
    { scope: { ...scope, tenantId: "other" } },
    { sourceSha256: "b".repeat(64) },
    { previewSha256: "b".repeat(64) },
    { datasetVersion: "different" },
    { decision: "PENDING" },
    { intendedUse: "REDISTRIBUTION" },
    { reviewedAt: "2026-10-12T10:00:00Z" },
    { validUntil: now.toISOString() },
    { validUntil: "2026-10-09T10:00:00Z" },
    { evidence: { uri: "local-file", sha256: "a".repeat(64) } },
    { clinicalQualification: "PHYSICIAN" },
  ])("rejects mismatched or fabricated evidence %j", (patch) => {
    expect(
      validateSourceUseReceipt({ ...receipt(), ...patch }, scope, preview, now),
    ).toBeUndefined();
  });
});
