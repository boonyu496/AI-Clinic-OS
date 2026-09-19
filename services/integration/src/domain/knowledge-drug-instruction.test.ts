import { describe, expect, it } from "vitest";
import {
  validateStructuredDrugInstruction,
  type StructuredDrugInstruction,
} from "./knowledge-drug-instruction.js";

describe("knowledge-drug-instruction domain model", () => {
  const validInstructionInput = {
    id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    releaseId: "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
    tenantId: "tenant-small-clinic",
    clinicId: "clinic-main",
    drugCode: "W001-AMOXICILLIN",
    genericName: "阿莫西林胶囊",
    approvalNumber: "国药准字H12345678",
    dosageForm: "胶囊剂",
    strength: "0.25g",
    indications: [
      { text: "溶血链球菌、肺炎链球菌等所致急性扁桃体炎", icd10Code: "J03" },
      { text: "急性支气管炎" },
    ],
    contraindications: [
      { text: "青霉素过敏患者禁用", type: "ALLERGY" },
      { text: "传染性单核细胞增多症患者禁用" },
    ],
    adultDosage: {
      doseAmount: "500",
      doseUnit: "mg",
      route: "oral",
      frequency: "tid",
      minDurationDays: 5,
      maxDurationDays: 7,
      maxDailyDose: "4000mg",
    },
    pediatricDosage: {
      allowed: true,
      guidance: "按体重一日20~40mg/kg，分3次服用",
      dosePerKg: "30mg/kg/day",
    },
    precautions: ["用药前必须进行青霉素皮试"],
    interactions: [
      {
        targetDrug: "丙磺舒",
        riskLevel: "WARNING",
        mechanism: "减慢阿莫西林排泄，升高血药浓度",
      },
    ],
    adverseReactions: ["恶心、呕吐、皮疹"],
    sourceName: "国家药品监督管理局化学药品说明书范本",
    sourceUrl: "https://example.com/spec/amoxicillin",
    versionLabel: "2024V1",
    publishedDate: "2024-01-01",
    reviewStatus: "DRAFT",
  };

  it("successfully validates a complete structured drug instruction (Scheme A)", () => {
    const validated = validateStructuredDrugInstruction(validInstructionInput);
    expect(validated.id).toBe(validInstructionInput.id);
    expect(validated.drugCode).toBe("W001-AMOXICILLIN");
    expect(validated.indications).toEqual([
      { text: "溶血链球菌、肺炎链球菌等所致急性扁桃体炎", icd10Code: "J03" },
      { text: "急性支气管炎" },
    ]);
    expect(validated.adultDosage.doseAmount).toBe("500");
    expect(validated.adultDosage.doseUnit).toBe("mg");
    expect(validated.adultDosage.route).toBe("oral");
    expect(validated.adultDosage.frequency).toBe("tid");
    expect(validated.adultDosage.minDurationDays).toBe(5);
    expect(validated.adultDosage.maxDurationDays).toBe(7);
  });

  it("supports string list for indications and normalizes them", () => {
    const input = {
      ...validInstructionInput,
      indications: ["呼吸道感染", "尿路感染"],
    };
    const validated = validateStructuredDrugInstruction(input);
    expect(validated.indications).toEqual([
      { text: "呼吸道感染" },
      { text: "尿路感染" },
    ]);
  });

  it("rejects non-uuid id and releaseId", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        id: "invalid-id",
      }),
    ).toThrow("说明书 id 必须为有效 UUID。");

    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        releaseId: "12345",
      }),
    ).toThrow("说明书 releaseId 必须为有效 UUID。");
  });

  it("rejects missing tenantId or clinicId", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        tenantId: "",
      }),
    ).toThrow("说明书必须绑定 tenantId 与 clinicId 范围。");

    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        clinicId: "   ",
      }),
    ).toThrow("说明书必须绑定 tenantId 与 clinicId 范围。");
  });

  it("rejects empty drugCode or genericName", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        drugCode: "",
      }),
    ).toThrow("说明书 drugCode 不能为空。");

    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        genericName: "  ",
      }),
    ).toThrow("说明书 genericName 不能为空。");
  });

  it("rejects empty indications", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        indications: [],
      }),
    ).toThrow("说明书适应证列表 indications 不能为空。");
  });

  it("rejects non-positive decimal or invalid doseAmount", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        adultDosage: {
          ...validInstructionInput.adultDosage,
          doseAmount: "0",
        },
      }),
    ).toThrow("必须为有效正十进制数");

    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        adultDosage: {
          ...validInstructionInput.adultDosage,
          doseAmount: "-250",
        },
      }),
    ).toThrow("必须为有效正十进制数");

    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        adultDosage: {
          ...validInstructionInput.adultDosage,
          doseAmount: "one",
        },
      }),
    ).toThrow("必须为有效正十进制数");
  });

  it("rejects doseUnit not in whitelist", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        adultDosage: {
          ...validInstructionInput.adultDosage,
          doseUnit:
            "tablets" as unknown as StructuredDrugInstruction["adultDosage"]["doseUnit"],
        },
      }),
    ).toThrow('剂量单位 doseUnit "tablets" 不在允许列表中');
  });

  it("rejects route and frequency not in whitelist", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        adultDosage: {
          ...validInstructionInput.adultDosage,
          route:
            "sublingual" as unknown as StructuredDrugInstruction["adultDosage"]["route"],
        },
      }),
    ).toThrow('给药途径 route "sublingual" 不在允许列表中');

    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        adultDosage: {
          ...validInstructionInput.adultDosage,
          frequency:
            "every2hours" as unknown as StructuredDrugInstruction["adultDosage"]["frequency"],
        },
      }),
    ).toThrow('给药频次 frequency "every2hours" 不在允许列表中');
  });

  it("rejects minDurationDays > maxDurationDays", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        adultDosage: {
          ...validInstructionInput.adultDosage,
          minDurationDays: 10,
          maxDurationDays: 5,
        },
      }),
    ).toThrow("最小疗程天数不能大于最大疗程天数。");
  });

  it("rejects invalid reviewStatus", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        reviewStatus:
          "PUBLISHED" as unknown as StructuredDrugInstruction["reviewStatus"],
      }),
    ).toThrow('审核状态 reviewStatus "PUBLISHED" 无效。');
  });

  it("rejects missing sourceName or versionLabel", () => {
    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        sourceName: "",
      }),
    ).toThrow("说明书来源名称 sourceName 不能为空。");

    expect(() =>
      validateStructuredDrugInstruction({
        ...validInstructionInput,
        versionLabel: "  ",
      }),
    ).toThrow("说明书版本标识 versionLabel 不能为空。");
  });
});
