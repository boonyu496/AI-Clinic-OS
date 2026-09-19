import { describe, expect, it } from "vitest";
import {
  ambiguousHerbCodes,
  officialHerbIdentityCode,
  resolveClinicFormulaIntentRegistration,
  stageClinicAuthoredFormula,
  KnowledgeClinicFormulaIdempotencyConflictError,
} from "./knowledge-clinic-formula.js";

const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const AUDIT_ID = "bbbbbbbb-2222-4222-8222-222222222222";
const HERB_RELEASE_ID = "cccccccc-3333-4333-8333-333333333333";
const HERB_ROW_ID = "dddddddd-4444-4444-8444-444444444444";

const approvedHerb = {
  code: "HERB-001",
  displayName: "合成示范饮片",
  sourceReleaseId: HERB_RELEASE_ID,
  sourceRowId: HERB_ROW_ID,
  sourceVersionLabel: "wp22-v1",
};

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
    composition: [
      {
        herbCode: "HERB-001",
        role: "JUN" as const,
        sourceReleaseId: HERB_RELEASE_ID,
        sourceRowId: HERB_ROW_ID,
        sourceVersionLabel: "wp22-v1",
      },
    ],
    medicineType: "TCM" as const,
    clinicConfigured: true,
    approvedHerbIdentities: [approvedHerb],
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
    expect(result.formula.composition[0]).toMatchObject({
      herbCode: "HERB-001",
      sourceReleaseId: HERB_RELEASE_ID,
      sourceRowId: HERB_ROW_ID,
    });
    expect(result.audit.eventType).toBe("KNOWLEDGE_CLINIC_FORMULA_AUTHORED");
  });

  it("keeps amountG and processing optional and does not default a 9g dose", () => {
    const withoutDose = stageClinicAuthoredFormula(command());
    expect(withoutDose.ok).toBe(true);
    if (!withoutDose.ok) return;
    expect(withoutDose.formula.composition[0]?.amountG).toBeUndefined();
    expect(withoutDose.formula.composition[0]?.processing).toBeUndefined();
    expect(JSON.stringify(withoutDose.formula.composition)).not.toContain(
      '"9"',
    );

    const withDose = stageClinicAuthoredFormula(
      command({
        composition: [
          {
            herbCode: "HERB-001",
            role: "JUN",
            sourceReleaseId: HERB_RELEASE_ID,
            sourceRowId: HERB_ROW_ID,
            sourceVersionLabel: "wp22-v1",
            amountG: "6",
            processing: "RAW",
          },
        ],
      }),
    );
    expect(withDose.ok).toBe(true);
    if (!withDose.ok) return;
    expect(withDose.formula.composition[0]).toMatchObject({
      amountG: "6",
      processing: "RAW",
    });
  });

  it("rejects non-positive or non-decimal amountG instead of inventing 9g", () => {
    for (const amountG of ["abc", "0", "-1", "1e3"]) {
      const result = stageClinicAuthoredFormula(
        command({
          composition: [
            {
              herbCode: "HERB-001",
              role: "JUN",
              sourceReleaseId: HERB_RELEASE_ID,
              sourceRowId: HERB_ROW_ID,
              sourceVersionLabel: "wp22-v1",
              amountG,
              processing: "RAW",
            },
          ],
        }),
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.code).toBe("KNOWLEDGE_ROW_INVALID");
      expect(JSON.stringify(result)).not.toContain('"9"');
    }
  });

  it("rejects unknown processing identities", () => {
    const result = stageClinicAuthoredFormula(
      command({
        composition: [
          {
            herbCode: "HERB-001",
            role: "JUN",
            sourceReleaseId: HERB_RELEASE_ID,
            sourceRowId: HERB_ROW_ID,
            sourceVersionLabel: "wp22-v1",
            amountG: "6",
            processing: "任意文本" as never,
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_ROW_INVALID");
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
      command({ approvedHerbIdentities: [] }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED");
    expect(result.audit.eventType).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
    );
  });

  it("rejects empty official codes and ambiguous same-code identities", () => {
    expect(officialHerbIdentityCode(null)).toBeNull();
    expect(officialHerbIdentityCode("  ")).toBeNull();
    const emptyCode = stageClinicAuthoredFormula(
      command({
        composition: [
          {
            herbCode: "   ",
            role: "JUN",
            sourceReleaseId: HERB_RELEASE_ID,
            sourceRowId: HERB_ROW_ID,
            sourceVersionLabel: "wp22-v1",
          },
        ],
      }),
    );
    expect(emptyCode.ok).toBe(false);
    if (emptyCode.ok) return;
    expect(emptyCode.code).toBe("KNOWLEDGE_ROW_INVALID");

    const second = {
      ...approvedHerb,
      displayName: "另一味合成饮片",
      sourceReleaseId: "eeeeeeee-5555-4555-8555-555555555555",
      sourceRowId: "ffffffff-6666-4666-8666-666666666666",
      sourceVersionLabel: "other-v1",
    };
    expect([...ambiguousHerbCodes([approvedHerb, second])]).toEqual([
      "HERB-001",
    ]);
    const ambiguous = stageClinicAuthoredFormula(
      command({
        approvedHerbIdentities: [approvedHerb, second],
        composition: [
          {
            herbCode: "HERB-001",
            role: "JUN",
            sourceReleaseId: approvedHerb.sourceReleaseId,
            sourceRowId: approvedHerb.sourceRowId,
            sourceVersionLabel: approvedHerb.sourceVersionLabel,
          },
        ],
      }),
    );
    expect(ambiguous.ok).toBe(false);
    if (ambiguous.ok) return;
    expect(ambiguous.code).toBe("KNOWLEDGE_AMBIGUOUS_IDENTITY");
  });

  it("rejects a duplicate staged or active dataset for the same formula code", () => {
    const result = stageClinicAuthoredFormula(
      command({
        existingReleases: [
          {
            id: "99999999-9999-4999-8999-999999999999",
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

  it("does not treat the original release as a dataset conflict", () => {
    const result = stageClinicAuthoredFormula(
      command({
        existingReleases: [
          {
            id: RELEASE_ID,
            tenantId: "ten_a",
            clinicId: "cli_a",
            datasetId: "clinic.formula.CLINIC-COLD",
            status: "STAGED",
            contentSha256: "c".repeat(64),
          },
        ],
      }),
    );
    expect(result.ok).toBe(true);
  });
});

describe("resolveClinicFormulaIntentRegistration", () => {
  const receipt = {
    tenantId: "ten_a",
    clinicId: "cli_a",
    actorId: "doctor-1",
    auditId: AUDIT_ID,
    releaseId: RELEASE_ID,
    payloadHash: "a".repeat(64),
    status: "SUCCEEDED" as const,
    formulaCode: "CLINIC-COLD",
    formulaName: "本诊所感冒方",
    correlationId: "corr-wp42",
    createdAt: "2026-09-18T05:40:00.000Z",
  };

  it("rejects the same auditId and payload rebound to another releaseId", () => {
    expect(() =>
      resolveClinicFormulaIntentRegistration({
        auditId: AUDIT_ID,
        releaseId: "eeeeeeee-5555-4555-8555-555555555555",
        payloadHash: "a".repeat(64),
        formulaName: "本诊所感冒方",
        pending: null,
        receipt,
      }),
    ).toThrow(KnowledgeClinicFormulaIdempotencyConflictError);
  });

  it("replays only the original auditId, releaseId and payloadHash", () => {
    const resolved = resolveClinicFormulaIntentRegistration({
      auditId: AUDIT_ID,
      releaseId: RELEASE_ID,
      payloadHash: "a".repeat(64),
      formulaName: "本诊所感冒方",
      pending: null,
      receipt,
    });
    expect(resolved.kind).toBe("replay");
  });
});
