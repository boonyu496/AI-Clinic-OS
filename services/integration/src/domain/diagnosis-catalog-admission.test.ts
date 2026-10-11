import { expect, it } from "vitest";
import {
  formalFixture,
  scope,
} from "../application/diagnosis-catalog-formal.test-fixtures.js";
import { toClinicMedicalProfileView } from "./clinic-medical-profile.js";
import { validatePhysicianCatalogCosign } from "./diagnosis-catalog-admission.js";

it("binds the separate physician decision to exact release/source/use/profile", () => {
  const f = formalFixture();
  expect(
    validatePhysicianCatalogCosign(
      f.cosign,
      scope,
      f.release,
      toClinicMedicalProfileView(f.profile),
      f.sourceUse,
      f.now,
    ),
  ).toEqual(f.cosign);
});
it.each([
  { scope: { ...scope, tenantId: "other" } },
  { scope: { ...scope, clinicId: "other" } },
  { releaseId: "277db93e-f47c-4a57-a39a-59c614a84394" },
  { releaseVersion: 1 },
  { sourceSha256: "a".repeat(64) },
  { previewSha256: "b".repeat(64) },
  { datasetVersion: "old" },
  { sourceUseReceiptSha256: "c".repeat(64) },
  { medicalProfileVersion: 1 },
  { medicineType: "INTEGRATED" },
  { reviewedBy: "other-doctor" },
  { decision: "DRAFT" },
  { intendedUse: "REDISTRIBUTION" },
  { practitionerRoleReference: "Practitioner/other" },
  { validUntil: "2000-01-01T00:00:00.000Z" },
  { reviewedAt: "2099-01-01T00:00:00.000Z" },
  { reviewedAt: "2000-01-01T00:00:00.000Z" },
  { current: true },
])("rejects mismatched or asserted cosign %j", (override) => {
  const f = formalFixture();
  expect(
    validatePhysicianCatalogCosign(
      { ...f.cosign, ...override },
      scope,
      f.release,
      toClinicMedicalProfileView(f.profile),
      f.sourceUse,
      f.now,
    ),
  ).toBeUndefined();
});
