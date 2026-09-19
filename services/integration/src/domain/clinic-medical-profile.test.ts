import { describe, expect, it } from "vitest";
import {
  acupunctureUiEnabled,
  assertCandidateKindAllowed,
  assertDiagnosisSystemAllowed,
  clinicMedicalProfileContainsUnauthorizedCrossCheck,
  deriveClinicMedicalProfile,
  FHIR_ICD10_SYSTEM,
  NHC_ICD10_CLINICAL_SYSTEM,
  resolveClinicKnowledgeProfile,
  rxModeAllowsCandidateKind,
  TCM_GB_T_15657_SYSTEM,
  toClinicMedicalProfileView,
  UNAUTHORIZED_CROSS_CHECK_PACK_ID,
  UNSIGNED_TCM_SAFETY_PACK_ID,
  unconfiguredClinicMedicalProfileView,
} from "./clinic-medical-profile.js";
import { AppError } from "../errors.js";

describe("clinic medical profile presets", () => {
  it("derives frozen western, tcm, and integrated presets without client JSON packs", () => {
    expect(deriveClinicMedicalProfile("WESTERN")).toMatchObject({
      rxModes: ["WESTERN_RX", "TCM_PATENT_RX"],
      knowledgeProfileId: "clinic.p0.western-default.v1",
      diagnosisSystems: [FHIR_ICD10_SYSTEM, NHC_ICD10_CLINICAL_SYSTEM],
    });
    expect(deriveClinicMedicalProfile("TCM").diagnosisSystems).toEqual([
      TCM_GB_T_15657_SYSTEM,
    ]);
    expect(
      deriveClinicMedicalProfile("INTEGRATED").safetyRulePacks.map(
        (pack) => pack.packId,
      ),
    ).toContain(UNAUTHORIZED_CROSS_CHECK_PACK_ID);
    expect(
      deriveClinicMedicalProfile("INTEGRATED").safetyRulePacks.find(
        (pack) => pack.packId === UNAUTHORIZED_CROSS_CHECK_PACK_ID,
      ),
    ).toEqual({
      packId: UNAUTHORIZED_CROSS_CHECK_PACK_ID,
      signed: false,
      productionPinned: false,
    });
    expect(
      deriveClinicMedicalProfile("WESTERN").safetyRulePacks.map(
        (pack) => pack.packId,
      ),
    ).not.toContain(UNAUTHORIZED_CROSS_CHECK_PACK_ID);
    expect(deriveClinicMedicalProfile("TCM").safetyRulePacks).toEqual([
      {
        packId: UNSIGNED_TCM_SAFETY_PACK_ID,
        signed: false,
        productionPinned: false,
      },
    ]);
    expect(
      clinicMedicalProfileContainsUnauthorizedCrossCheck(
        deriveClinicMedicalProfile("INTEGRATED").safetyRulePacks,
      ),
    ).toBe(false);
    expect(
      clinicMedicalProfileContainsUnauthorizedCrossCheck([
        {
          packId: UNAUTHORIZED_CROSS_CHECK_PACK_ID,
          signed: true,
          productionPinned: false,
        },
      ]),
    ).toBe(true);
    expect(
      clinicMedicalProfileContainsUnauthorizedCrossCheck([
        {
          packId: UNAUTHORIZED_CROSS_CHECK_PACK_ID,
          signed: false,
          productionPinned: true,
        },
      ]),
    ).toBe(true);
  });

  it("keeps unconfigured clinics on the existing ICD-10 path and does not guess TCM", () => {
    expect(unconfiguredClinicMedicalProfileView.configured).toBe(false);
    expect(unconfiguredClinicMedicalProfileView.diagnosisSystems).toEqual([
      FHIR_ICD10_SYSTEM,
    ]);
    expect(unconfiguredClinicMedicalProfileView.unconfiguredBanner).toContain(
      "医学类型未配置",
    );
    expect(() =>
      assertDiagnosisSystemAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: FHIR_ICD10_SYSTEM,
      }),
    ).not.toThrow();
    expect(() =>
      assertDiagnosisSystemAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: TCM_GB_T_15657_SYSTEM,
      }),
    ).toThrow(AppError);
    expect(acupunctureUiEnabled(unconfiguredClinicMedicalProfileView)).toBe(
      true,
    );
    expect(
      rxModeAllowsCandidateKind(
        unconfiguredClinicMedicalProfileView,
        "WESTERN_DRUG",
      ),
    ).toBe(true);
  });

  it("rejects diagnosis systems and L4 kinds outside the derived clinic type", () => {
    const western = toClinicMedicalProfileView({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      medicineType: "WESTERN",
      version: 1,
      lastIdempotencyKey: "key-1",
      lastCorrelationId: "corr-1",
      createdAt: "2026-09-18T00:00:00.000Z",
      updatedAt: "2026-09-18T00:00:00.000Z",
      updatedBy: "platform-admin-1",
    });
    const tcm = toClinicMedicalProfileView({
      ...western,
      medicineType: "TCM",
    });
    expect(() =>
      assertDiagnosisSystemAllowed({
        view: western,
        system: TCM_GB_T_15657_SYSTEM,
      }),
    ).toThrow(/DIAGNOSIS_SYSTEM_NOT_ENABLED|未启用该诊断编码系统/);
    expect(() =>
      assertDiagnosisSystemAllowed({
        view: tcm,
        system: FHIR_ICD10_SYSTEM,
      }),
    ).toThrow(AppError);
    expect(acupunctureUiEnabled(western)).toBe(false);
    expect(acupunctureUiEnabled(tcm)).toBe(true);
    expect(() =>
      assertCandidateKindAllowed({ view: western, kind: "TCM_FORMULA" }),
    ).toThrow(/RX_MODE_NOT_ENABLED|未启用该处方模式/);
    expect(rxModeAllowsCandidateKind(western, "WESTERN_DRUG")).toBe(true);
    expect(rxModeAllowsCandidateKind(tcm, "WESTERN_DRUG")).toBe(false);
    expect(() =>
      assertCandidateKindAllowed({ view: tcm, kind: "WESTERN_DRUG" }),
    ).toThrow(/RX_MODE_NOT_ENABLED|未启用该处方模式/);
  });

  it("binds knowledge profiles to medicine type and rejects client-invented profile ids", () => {
    const western = toClinicMedicalProfileView({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      medicineType: "WESTERN",
      version: 1,
      lastIdempotencyKey: "key-1",
      lastCorrelationId: "corr-1",
      createdAt: "2026-09-18T00:00:00.000Z",
      updatedAt: "2026-09-18T00:00:00.000Z",
      updatedBy: "platform-admin-1",
    });
    expect(resolveClinicKnowledgeProfile({ view: western }).profileId).toBe(
      "clinic.p0.western-default.v1",
    );
    expect(
      resolveClinicKnowledgeProfile({ view: western }).domainWeights[
        "KB-TCM-CLASSICS"
      ],
    ).toBe(0);
    expect(() =>
      resolveClinicKnowledgeProfile({
        view: western,
        requestedProfileId: "clinic.p0.tcm-default.v1",
      }),
    ).toThrow(/KNOWLEDGE_PROFILE_NOT_ENABLED|不属于当前诊所医学类型/);
    expect(
      resolveClinicKnowledgeProfile({
        view: unconfiguredClinicMedicalProfileView,
      }).profileId,
    ).toBe("clinic.p0.combined-default.v1");
  });
});
