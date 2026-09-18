import { describe, expect, it } from "vitest";
import { AppError } from "../errors.js";
import {
  FHIR_ICD10_SYSTEM,
  TCM_GB_T_15657_SYSTEM,
  toClinicMedicalProfileView,
  unconfiguredClinicMedicalProfileView,
} from "./clinic-medical-profile.js";
import {
  assertDiagnosisCodingAllowed,
  authorizedDiagnosisEntriesForProfile,
  formalDiagnosisSigningState,
  SYNTHETIC_GBT_15657_SYSTEM,
} from "./diagnosis-code-catalog.js";

function tcmView() {
  return toClinicMedicalProfileView({
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    medicineType: "TCM",
    version: 1,
    lastIdempotencyKey: "key-1",
    lastCorrelationId: "corr-1",
    createdAt: "2026-09-18T00:00:00.000Z",
    updatedAt: "2026-09-18T00:00:00.000Z",
    updatedBy: "platform-admin-1",
  });
}

describe("diagnosis code catalog", () => {
  it("rejects synthetic GB/T fixtures and arbitrary codes without writing", () => {
    const tcm = tcmView();
    expect(authorizedDiagnosisEntriesForProfile(tcm)).toEqual([]);
    expect(formalDiagnosisSigningState(tcm).enabled).toBe(false);
    expect(() =>
      assertDiagnosisCodingAllowed({
        view: tcm,
        system: TCM_GB_T_15657_SYSTEM,
        code: "SYN-TCM-COLD",
      }),
    ).toThrow(AppError);
    try {
      assertDiagnosisCodingAllowed({
        view: tcm,
        system: TCM_GB_T_15657_SYSTEM,
        code: "SYN-TCM-COLD",
      });
    } catch (error) {
      expect(error).toMatchObject({ code: "DIAGNOSIS_CODE_NOT_IN_CATALOG" });
    }
    expect(() =>
      assertDiagnosisCodingAllowed({
        view: tcm,
        system: SYNTHETIC_GBT_15657_SYSTEM,
        code: "SYN-TCM-COLD",
      }),
    ).toThrow(AppError);
    expect(() =>
      assertDiagnosisCodingAllowed({
        view: tcm,
        system: TCM_GB_T_15657_SYSTEM,
        code: "MADE-UP-CODE",
      }),
    ).toThrow(/DIAGNOSIS_CATALOG_UNAVAILABLE|正式病证目录尚未导入/);
  });

  it("accepts current ICD-10 catalog codes and rejects mismatched or unknown codes", () => {
    expect(() =>
      assertDiagnosisCodingAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: FHIR_ICD10_SYSTEM,
        code: "I10",
      }),
    ).not.toThrow();
    expect(() =>
      assertDiagnosisCodingAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: FHIR_ICD10_SYSTEM,
        code: "ZZZ.9",
      }),
    ).toThrow(AppError);
    try {
      assertDiagnosisCodingAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: FHIR_ICD10_SYSTEM,
        code: "ZZZ.9",
      });
      throw new Error("expected rejection");
    } catch (error) {
      expect(error).toMatchObject({ code: "DIAGNOSIS_CODE_NOT_IN_CATALOG" });
    }
    expect(() =>
      assertDiagnosisCodingAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: TCM_GB_T_15657_SYSTEM,
        code: "I10",
      }),
    ).toThrow(AppError);
    try {
      assertDiagnosisCodingAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: TCM_GB_T_15657_SYSTEM,
        code: "I10",
      });
    } catch (error) {
      expect(error).toMatchObject({ code: "DIAGNOSIS_SYSTEM_NOT_ENABLED" });
    }
  });
});
