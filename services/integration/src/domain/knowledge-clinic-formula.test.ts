import { describe, expect, it } from "vitest";
import { stageClinicAuthoredFormula } from "./knowledge-clinic-formula.js";

const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const AUDIT_ID = "bbbbbbbb-2222-4222-8222-222222222222";

function command(
  overrides: Partial<Parameters<typeof stageClinicAuthoredFormula>[0]> = {},
) {
  return {
    releaseId: RELEASE_ID,
    auditId: AUDIT_ID,
    tenantId: "ten_a",
    clinicId: "cli_a",
    actorId: "doctor-1",
    actorRole: "DOCTOR",
    correlationId: "corr-wp42",
    authoredAt: "2026-09-18T05:40:00.000Z",
    formulaCode: "CLINIC-COLD",
    formulaName: "本诊所感冒方",
    composition: [{ herbCode: "HERB-001", role: "JUN" as const }],
    medicineType: "TCM" as const,
    clinicConfigured: true,
    approvedHerbCodes: ["HERB-001"],
    existingReleases: [],
    ...overrides,
  };
}

describe("stageClinicAuthoredFormula", () => {
  it("stages a clinic-authored formula as DRAFT without activating", () => {
    const result = stageClinicAuthoredFormula(command());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.status).toBe("STAGED");
    expect(result.release.reviewStatus).toBe("DRAFT");
    expect(result.release.sourceKind).toBe("INTERNAL");
    expect(result.release.licenseKind).toBe("FIRST_PARTY_CLINIC_AUTHORED");
    expect(result.release.datasetId).toBe("clinic.formula.CLINIC-COLD");
    expect(result.formula.sourceType).toBe("CLINIC");
    expect(result.formula.reviewStatus).toBe("DRAFT");
    expect(result.formula.functions).toBeNull();
    expect(result.formula.indications).toBeNull();
    expect(result.audit.eventType).toBe("KNOWLEDGE_CLINIC_FORMULA_AUTHORED");
  });

  it("rejects unconfigured and western clinics", () => {
    const unconfigured = stageClinicAuthoredFormula(
      command({ clinicConfigured: false, medicineType: null }),
    );
    expect(unconfigured.ok).toBe(false);
    if (unconfigured.ok) return;
    expect(unconfigured.code).toBe("KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED");

    const western = stageClinicAuthoredFormula(
      command({ medicineType: "WESTERN", clinicConfigured: true }),
    );
    expect(western.ok).toBe(false);
    if (western.ok) return;
    expect(western.code).toBe("KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED");
  });

  it("rejects composition herbs that are not clinic-approved", () => {
    const result = stageClinicAuthoredFormula(
      command({ approvedHerbCodes: [] }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED");
    expect(result.audit.eventType).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
    );
  });

  it("rejects a duplicate staged or active dataset for the same formula code", () => {
    const result = stageClinicAuthoredFormula(
      command({
        existingReleases: [
          {
            tenantId: "ten_a",
            clinicId: "cli_a",
            datasetId: "clinic.formula.CLINIC-COLD",
            status: "STAGED",
            contentSha256: "c".repeat(64),
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_ACTIVE_DATASET_CONFLICT");
  });
});
