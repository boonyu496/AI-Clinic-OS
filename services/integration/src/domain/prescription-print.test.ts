import { describe, expect, it } from "vitest";
import {
  assembleFormalPrescriptionPrintOrThrow,
  evaluatePrescriptionPrintGate,
  prescriptionPrintCopy,
  prescriptionPrintFieldListVersion,
  renderFormalPrescriptionPrintHtml,
  type AssembleFormalPrescriptionPrintInput,
} from "./prescription-print.js";
import {
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "./prescription.js";

const line: PrescriptionLineInput = {
  lineId: "line-1",
  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  drugCode: "AMOX",
  drugDisplayName: "阿莫西林",
  allergenCodes: [],
  doseAmount: "500",
  doseUnit: "mg",
  doseUnitLabel: "毫克",
  route: "oral",
  routeLabel: "口服",
  frequency: "tid",
  frequencyLabel: "每日三次",
  durationDays: "5",
  totalQuantity: "21",
  dispensingUnit: "capsule",
  dispensingUnitLabel: "胶囊",
};

function signedDraft(
  overrides: Partial<PrescriptionDraft> = {},
): PrescriptionDraft {
  const contentHash = prescriptionContentHash([line]);
  return {
    id: "rx-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: "SIGNED",
    version: 2,
    authorId: "doctor-1",
    lines: [line],
    provenance: {
      sourceType: "manual",
      authorId: "doctor-1",
      contentHash,
      updatedAt: "2026-09-07T04:00:00.000Z",
    },
    boundSafety: {
      overallOutcome: "PASS",
      contentHash,
      resultHash: "a".repeat(64),
      rulePackId: "pack",
      rulePackVersion: "1",
      rulePackContentHash: "b".repeat(64),
      evaluatedAt: "2026-09-07T03:50:00.000Z",
    },
    signedAt: "2026-09-07T04:00:00.000Z",
    signedBy: "doctor-1",
    medicationRequestIds: ["mr-1"],
    uiCopy: prescriptionUiCopy,
    signGate: {
      allowed: false,
      code: "ALREADY_SIGNED",
      message: "该处方已签署。",
    },
    updatedAt: "2026-09-07T04:00:00.000Z",
    ...overrides,
  };
}

function printInput(
  overrides: Partial<AssembleFormalPrescriptionPrintInput> = {},
): AssembleFormalPrescriptionPrintInput {
  return {
    draft: signedDraft(),
    clinic: {
      displayName: "示例诊所",
      timezone: "Asia/Shanghai",
    },
    patient: {
      displayName: "张三",
      gender: "male",
      birthDate: "1990-01-15",
      patientNumber: "MRN-7",
    },
    prescriberDisplayName: "李医师",
    ...overrides,
  };
}

describe("formal prescription print gate", () => {
  it("refuses unsigned drafts", () => {
    const gate = evaluatePrescriptionPrintGate(
      printInput({ draft: signedDraft({ status: "DRAFT" }) }),
    );
    expect(gate).toEqual({
      allowed: false,
      code: "NOT_SIGNED",
      message: prescriptionPrintCopy.unsignedCannotPrint,
    });
  });

  it("refuses AI drafts that were never signed", () => {
    const gate = evaluatePrescriptionPrintGate(
      printInput({
        draft: signedDraft({
          status: "DRAFT_AI_GENERATED",
          signedAt: undefined,
          medicationRequestIds: undefined,
        }),
      }),
    );
    expect(gate).toMatchObject({
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
    });
  });

  it("refuses declined drafts", () => {
    expect(
      evaluatePrescriptionPrintGate(
        printInput({ draft: signedDraft({ status: "DECLINED" }) }),
      ).code,
    ).toBe("DECLINED");
  });

  it("refuses missing clinic or patient display names instead of inventing them", () => {
    const gate = evaluatePrescriptionPrintGate(
      printInput({
        clinic: { displayName: "  " },
        patient: { displayName: "" },
      }),
    );
    expect(gate.allowed).toBe(false);
    if (gate.allowed) throw new Error("expected deny");
    expect(gate.code).toBe("MISSING_REQUIRED_PRINT_FIELD");
    expect(gate.missingFields).toEqual(
      expect.arrayContaining(["clinicDisplayName", "patientDisplayName"]),
    );
  });

  it("prints explicit unregistered labels instead of guessing sex, age, or prescriber name", () => {
    const document = assembleFormalPrescriptionPrintOrThrow(
      printInput({
        patient: { displayName: "张三" },
        prescriberDisplayName: undefined,
      }),
    );
    expect(document.patientSexLabel).toBe(
      prescriptionPrintCopy.unregisteredSex,
    );
    expect(document.patientAgeDisplay).toBe(
      prescriptionPrintCopy.unregisteredAge,
    );
    expect(document.patientNumber).toBe(
      prescriptionPrintCopy.unregisteredPatientNumber,
    );
    expect(document.prescriberDisplayName).toBe(
      prescriptionPrintCopy.unregisteredPrescriberName,
    );
  });

  it("uses the incomplete safety banner when the signed evaluation was abstained", () => {
    const document = assembleFormalPrescriptionPrintOrThrow(
      printInput({
        draft: signedDraft({
          boundSafety: {
            overallOutcome: "ABSTAINED",
            contentHash: prescriptionContentHash([line]),
            resultHash: "a".repeat(64),
            rulePackId: "pack",
            rulePackVersion: "0",
            rulePackContentHash: "b".repeat(64),
            evaluatedAt: "2026-09-07T03:50:00.000Z",
          },
        }),
      }),
    );
    expect(document.safetyBanner).toBe(
      prescriptionPrintCopy.safetyIncompleteBanner,
    );
    expect(document.safetyBanner).toContain("不代表安全通过");
    expect(document.safetyBanner).not.toContain("仅供参考");
  });

  it("assembles the D-05 v2 field list and HTML without inventing diagnosis or price", () => {
    const document = assembleFormalPrescriptionPrintOrThrow(printInput());
    expect(document.fieldListVersion).toBe(prescriptionPrintFieldListVersion);
    expect(document.documentTitle).toBe("门诊正式处方");
    expect(document.clinicDisplayName).toBe("示例诊所");
    expect(document.patientDisplayName).toBe("张三");
    expect(document.patientSexLabel).toBe("男");
    expect(document.lines[0]).toMatchObject({
      drugDisplayName: "阿莫西林",
      doseAmount: "500",
      doseUnitLabel: "毫克",
      routeLabel: "口服",
      frequencyLabel: "每日三次",
      totalQuantity: "21",
      dispensingUnitLabel: "胶囊",
    });
    expect("clinicalDiagnosis" in document).toBe(false);
    const html = renderFormalPrescriptionPrintHtml(document);
    expect(html).toContain("门诊正式处方");
    expect(html).toContain("阿莫西林");
    expect(html).toContain("21 胶囊");
    expect(html).toContain("毫克");
    expect(html).not.toContain("诊断");
    expect(html).not.toContain("金额");
  });

  it("renders standard and large font views with identical signed fields and total quantity", () => {
    const document = assembleFormalPrescriptionPrintOrThrow(printInput());
    const frozen = JSON.stringify(document);
    const standard = renderFormalPrescriptionPrintHtml(document, {
      mode: "standard",
    });
    const large = renderFormalPrescriptionPrintHtml(document, {
      mode: "large_font",
    });
    for (const html of [standard, large]) {
      expect(html).toContain("21 胶囊");
      expect(html).toContain(document.medicationRequestIds[0]);
      expect(html).toContain(document.fieldListVersion);
      expect(html).toContain(document.prescriberDisplayName);
    }
    expect(standard).not.toContain("大字无障碍版");
    expect(large).toContain("大字无障碍版");
    expect(large).toContain("font-size: 18px");
    expect(JSON.stringify(document)).toBe(frozen);
  });

  it("escapes untrusted names in the print template", () => {
    const html = renderFormalPrescriptionPrintHtml(
      assembleFormalPrescriptionPrintOrThrow(
        printInput({
          patient: {
            displayName: `<img src=x onerror=alert(1)>`,
            gender: "female",
            birthDate: "1988-05-01",
          },
        }),
      ),
    );
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<img src=x");
  });
});
