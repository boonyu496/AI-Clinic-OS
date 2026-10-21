import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  applyClinicOverlayToPlatformReference,
  clinicalInstructionFromPlatformReference,
  createClinicDrugRegimenOverlay,
  normalizePlatformDrugReference,
  publicPlatformDrugReferenceProjection,
  publishPlatformDrugReferenceByClinic,
  readClinicDrugRegimenOverlay,
  readPlatformDrugReference,
  type PlatformDrugReference,
} from "./platform-drug-reference.js";

const reference: PlatformDrugReference = normalizePlatformDrugReference({
  referenceId: "platform-drug-h53020638",
  approvalNumber: "国药准字H53020638",
  genericName: "地塞米松磷酸钠注射液",
  dosageForm: "注射剂",
  strength: "1ml:5mg",
  manufacturer: "山西诺成制药有限公司",
  contentSha256: null,
});

describe("platform drug reference", () => {
  it("lets two clinics call one reference and records each call", () => {
    const first = readPlatformDrugReference({
      reference,
      tenantId: "ten-a",
      clinicId: "cli-a",
      practitionerId: "PractitionerRole/pract-a",
      practitionerReference: "PractitionerRole/pract-a",
      encounterId: "enc-a",
      readAt: "2026-10-20T14:55:00Z",
    });
    const second = readPlatformDrugReference({
      reference,
      tenantId: "ten-a",
      clinicId: "cli-b",
      practitionerId: "PractitionerRole/pract-b",
      practitionerReference: "PractitionerRole/pract-b",
      encounterId: "enc-b",
      readAt: "2026-10-20T14:56:00Z",
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.reference.referenceId).toBe(reference.referenceId);
    expect(second.reference.referenceId).toBe(reference.referenceId);
    expect(first.read.clinicId).toBe("cli-a");
    expect(first.read.encounterId).toBe("enc-a");
    expect(second.read.clinicId).toBe("cli-b");
    expect(second.read.practitionerId).toBe("PractitionerRole/pract-b");
    expect(first.read.clinicallyUsable).toBe(false);
  });

  it("rejects a call that omits the encounter", () => {
    const result = readPlatformDrugReference({
      reference,
      tenantId: "ten-a",
      clinicId: "cli-a",
      practitionerId: "PractitionerRole/pract-a",
      practitionerReference: "PractitionerRole/pract-a",
      encounterId: " ",
      readAt: "2026-10-20T14:55:00Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("PLATFORM_REFERENCE_READ_CONTEXT_REQUIRED");
  });

  it("rejects patient, prescription, and stock fields on the shared reference", () => {
    const result = readPlatformDrugReference({
      reference: {
        ...reference,
        patientId: "patient-1",
      } as PlatformDrugReference,
      tenantId: "ten-a",
      clinicId: "cli-a",
      practitionerId: "PractitionerRole/pract-a",
      practitionerReference: "PractitionerRole/pract-a",
      encounterId: "enc-a",
      readAt: "2026-10-20T14:55:00Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("PLATFORM_REFERENCE_PATIENT_DATA_FORBIDDEN");
  });

  it("keeps a clinic regimen off the shared reference", () => {
    const created = createClinicDrugRegimenOverlay({
      overlayId: "overlay-a",
      reference,
      tenantId: "ten-a",
      clinicId: "cli-a",
      indication: "本诊所确认的适应证",
      dose: "本诊所确认的剂量",
      route: "静脉注射",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.reference.referenceId).toBe(reference.referenceId);
    expect(created.reference).not.toHaveProperty("dose");
    expect(created.overlay.platformReferenceId).toBe(reference.referenceId);
    const otherClinic = readClinicDrugRegimenOverlay({
      overlay: created.overlay,
      tenantId: "ten-a",
      clinicId: "cli-b",
    });
    expect(otherClinic.ok).toBe(false);
    if (otherClinic.ok) return;
    expect(otherClinic.code).toBe("CLINIC_OVERLAY_SCOPE_MISMATCH");
  });

  it("keeps identity-only drafts non-clinical and forbids clinic publish/writeback", () => {
    expect(reference.publicationStatus).toBe("DRAFT");
    expect(reference.instructionText).toBeNull();
    const clinical = clinicalInstructionFromPlatformReference({
      reference,
      nowIso: "2026-10-20T14:55:00Z",
    });
    expect(clinical.ok).toBe(false);
    expect(publishPlatformDrugReferenceByClinic({ reference }).ok).toBe(false);
    const overlay = createClinicDrugRegimenOverlay({
      overlayId: "overlay-a",
      reference,
      tenantId: "ten-a",
      clinicId: "cli-a",
      indication: "适应证",
      dose: "剂量",
      route: "口服",
    });
    expect(overlay.ok).toBe(true);
    if (!overlay.ok) return;
    expect(
      applyClinicOverlayToPlatformReference({
        reference,
        overlay: overlay.overlay,
      }).ok,
    ).toBe(false);
  });

  it.each([
    "SYNTHETIC_TEST_ONLY",
    "OFFICIAL_PUBLIC_NOTICE",
    "FIRST_PARTY_CLINIC_AUTHORED",
    "UNRECOGNIZED_LICENSE",
  ])(
    "public projection withholds body for unsupported license kind %s",
    (licenseKind) => {
      const body = "LEAKED_PRODUCT_INSTRUCTION_BODY";
      const nowIso = "2026-10-21T00:00:00.000Z";
      const projected = publicPlatformDrugReferenceProjection(
        {
          referenceId: "fixture-ref",
          approvalNumber: "fixture-approval",
          genericName: "fixture-drug",
          dosageForm: "fixture-form",
          strength: "fixture-strength",
          manufacturer: "fixture-maker",
          contentSha256: createHash("sha256")
            .update(body, "utf8")
            .digest("hex"),
          knowledgeScope: "PLATFORM",
          sourceKind: "PRODUCT_INSTRUCTION",
          publicationStatus: "ACTIVE",
          reviewStatus: "APPROVED",
          licenseStatus: "AUTHORIZED",
          licenseKind,
          licenseScope: "PLATFORM_SHARED",
          licenseReference: "fixture://license/platform-shared",
          instructionText: body,
          validUntil: "2099-01-01T00:00:00.000Z",
          versionLabel: "fixture-v1",
          sourceUri: "https://example.invalid/review/leaflet",
          sourceLocator: "fixture page 1",
          importedBy: "review-importer",
          reviewedBy: "review-independent-actor",
          reviewedAt: "2026-10-01T00:00:00.000Z",
        },
        nowIso,
      );
      expect(projected.clinicallyUsable).toBe(false);
      expect(JSON.stringify(projected)).not.toContain(body);
    },
  );

  it("public projection includes body only for FIRST_PARTY_LICENSED shared product instruction", () => {
    const body = "LICENSED_PRODUCT_INSTRUCTION_BODY";
    const nowIso = "2026-10-21T00:00:00.000Z";
    const projected = publicPlatformDrugReferenceProjection(
      {
        referenceId: "fixture-ref",
        approvalNumber: "fixture-approval",
        genericName: "fixture-drug",
        dosageForm: "fixture-form",
        strength: "fixture-strength",
        manufacturer: "fixture-maker",
        contentSha256: createHash("sha256").update(body, "utf8").digest("hex"),
        knowledgeScope: "PLATFORM",
        sourceKind: "PRODUCT_INSTRUCTION",
        publicationStatus: "ACTIVE",
        reviewStatus: "APPROVED",
        licenseStatus: "AUTHORIZED",
        licenseKind: "FIRST_PARTY_LICENSED",
        licenseScope: "PLATFORM_SHARED",
        licenseReference: "fixture://license/platform-shared",
        instructionText: body,
        validUntil: "2099-01-01T00:00:00.000Z",
        versionLabel: "fixture-v1",
        sourceUri: "https://example.invalid/review/leaflet",
        sourceLocator: "fixture page 1",
        importedBy: "review-importer",
        reviewedBy: "review-independent-actor",
        reviewedAt: "2026-10-01T00:00:00.000Z",
      },
      nowIso,
    );
    expect(projected.clinicallyUsable).toBe(true);
    expect(projected.instructionText).toBe(body);
  });

  it("F11: public projection withholds body when UTF8 bytes disagree with contentSha256", () => {
    const body = "HASH_MISMATCH_BODY_MUST_NOT_LEAK";
    const nowIso = "2026-10-21T00:00:00.000Z";
    const projected = publicPlatformDrugReferenceProjection(
      {
        referenceId: "fixture-ref",
        approvalNumber: "fixture-approval",
        genericName: "fixture-drug",
        dosageForm: "fixture-form",
        strength: "fixture-strength",
        manufacturer: "fixture-maker",
        contentSha256: createHash("sha256")
          .update("DIFFERENT BYTES", "utf8")
          .digest("hex"),
        knowledgeScope: "PLATFORM",
        sourceKind: "PRODUCT_INSTRUCTION",
        publicationStatus: "ACTIVE",
        reviewStatus: "APPROVED",
        licenseStatus: "AUTHORIZED",
        licenseKind: "FIRST_PARTY_LICENSED",
        licenseScope: "PLATFORM_SHARED",
        licenseReference: "fixture://license/platform-shared",
        instructionText: body,
        validUntil: "2099-01-01T00:00:00.000Z",
        versionLabel: "fixture-v1",
        sourceUri: "https://example.invalid/review/leaflet",
        sourceLocator: "fixture page 1",
        importedBy: "review-importer",
        reviewedBy: "review-independent-actor",
        reviewedAt: "2026-10-01T00:00:00.000Z",
      },
      nowIso,
    );
    expect(projected.clinicallyUsable).toBe(false);
    expect(JSON.stringify(projected)).not.toContain(body);
  });
});
