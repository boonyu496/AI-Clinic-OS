import { AppError } from "../errors.js";

export const allowedDoseUnits = ["mg", "mcg", "g", "mL", "IU", "unit"] as const;
export type AllowedDoseUnit = (typeof allowedDoseUnits)[number];

export const allowedRoutes = [
  "oral",
  "iv",
  "im",
  "sc",
  "topical",
  "inhale",
  "rectal",
] as const;
export type AllowedRoute = (typeof allowedRoutes)[number];

export const allowedFrequencies = [
  "once",
  "bid",
  "tid",
  "qid",
  "qhs",
  "prn",
  "q8h",
] as const;
export type AllowedFrequency = (typeof allowedFrequencies)[number];

export interface DrugIndication {
  text: string;
  icd10Code?: string;
}

export interface DrugContraindication {
  text: string;
  type?: "ALLERGY" | "DISEASE" | "PREGNANCY" | "AGE" | "GENERAL";
}

export interface StructuredDrugDosage {
  doseAmount: string;
  doseUnit: AllowedDoseUnit;
  route: AllowedRoute;
  frequency: AllowedFrequency;
  minDurationDays?: number;
  maxDurationDays?: number;
  maxDailyDose?: string;
}

export interface PediatricDosageGuidance {
  allowed: boolean;
  guidance?: string | undefined;
  dosePerKg?: string | undefined;
}

export interface DrugInteractionNotice {
  targetDrug: string;
  riskLevel: "BLOCK" | "WARNING";
  mechanism?: string | undefined;
}

export interface StructuredDrugInstruction {
  id: string;
  releaseId: string;
  tenantId: string;
  clinicId: string;
  importedBy?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  drugCode: string;
  genericName: string;
  approvalNumber?: string | null;
  dosageForm?: string | null;
  strength?: string | null;
  manufacturer?: string | null;
  sourceFileSha256?: string | null;
  indications: readonly DrugIndication[];
  contraindications: readonly DrugContraindication[];
  adultDosage: StructuredDrugDosage;
  pediatricDosage?: PediatricDosageGuidance | null | undefined;
  precautions?: readonly string[] | undefined;
  interactions?: readonly DrugInteractionNotice[] | undefined;
  adverseReactions?: readonly string[] | undefined;
  sourceName: string;
  sourceUrl?: string | null | undefined;
  versionLabel: string;
  publishedDate?: string | null | undefined;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidDecimal(val: string): boolean {
  if (typeof val !== "string" || !val.trim()) return false;
  const num = Number(val);
  return Number.isFinite(num) && num > 0;
}

export function validateStructuredDrugInstruction(
  input: unknown,
): StructuredDrugInstruction {
  if (typeof input !== "object" || input === null) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书必须为非空对象。",
    );
  }

  const raw = input as Record<string, unknown>;

  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!uuidPattern.test(id)) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书 id 必须为有效 UUID。",
    );
  }

  const releaseId =
    typeof raw.releaseId === "string" ? raw.releaseId.trim() : "";
  if (!uuidPattern.test(releaseId)) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书 releaseId 必须为有效 UUID。",
    );
  }

  const tenantId = typeof raw.tenantId === "string" ? raw.tenantId.trim() : "";
  const clinicId = typeof raw.clinicId === "string" ? raw.clinicId.trim() : "";
  if (!tenantId || !clinicId) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书必须绑定 tenantId 与 clinicId 范围。",
    );
  }

  const drugCode = typeof raw.drugCode === "string" ? raw.drugCode.trim() : "";
  if (!drugCode) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书 drugCode 不能为空。",
    );
  }

  const genericName =
    typeof raw.genericName === "string" ? raw.genericName.trim() : "";
  if (!genericName) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书 genericName 不能为空。",
    );
  }

  // Indications: scheme A (text + optional icd10Code)
  if (!Array.isArray(raw.indications) || raw.indications.length === 0) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书适应证列表 indications 不能为空。",
    );
  }

  const indications: DrugIndication[] = raw.indications.map((item, idx) => {
    if (typeof item === "string" && item.trim()) {
      return { text: item.trim() };
    }
    if (typeof item === "object" && item !== null) {
      const rec = item as Record<string, unknown>;
      const text =
        typeof rec.text === "string"
          ? rec.text.trim()
          : typeof rec.name === "string"
            ? rec.name.trim()
            : "";
      if (!text) {
        throw new AppError(
          400,
          "INVALID_DRUG_INSTRUCTION",
          `适应证条目 #${idx + 1} 文本不能为空。`,
        );
      }
      const code =
        typeof rec.icd10Code === "string"
          ? rec.icd10Code.trim()
          : typeof rec.code === "string"
            ? rec.code.trim()
            : undefined;
      return { text, ...(code ? { icd10Code: code } : {}) };
    }
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      `适应证条目 #${idx + 1} 格式无效。`,
    );
  });

  // Contraindications
  const contraindications: DrugContraindication[] = Array.isArray(
    raw.contraindications,
  )
    ? raw.contraindications.map((item, idx) => {
        if (typeof item === "string" && item.trim()) {
          return { text: item.trim() };
        }
        if (typeof item === "object" && item !== null) {
          const rec = item as Record<string, unknown>;
          const text = typeof rec.text === "string" ? rec.text.trim() : "";
          if (!text) {
            throw new AppError(
              400,
              "INVALID_DRUG_INSTRUCTION",
              `禁忌条目 #${idx + 1} 文本不能为空。`,
            );
          }
          return { text };
        }
        throw new AppError(
          400,
          "INVALID_DRUG_INSTRUCTION",
          `禁忌条目 #${idx + 1} 格式无效。`,
        );
      })
    : [];

  // Adult Dosage
  if (typeof raw.adultDosage !== "object" || raw.adultDosage === null) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "成人用法用量 adultDosage 必须为非空对象。",
    );
  }

  const adultRaw = raw.adultDosage as Record<string, unknown>;
  const doseAmount =
    typeof adultRaw.doseAmount === "string"
      ? adultRaw.doseAmount.trim()
      : typeof adultRaw.doseAmount === "number"
        ? String(adultRaw.doseAmount)
        : "";

  if (!isValidDecimal(doseAmount)) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      `单次剂量 doseAmount "${doseAmount}" 必须为有效正十进制数。`,
    );
  }

  const doseUnit = adultRaw.doseUnit as AllowedDoseUnit;
  if (!allowedDoseUnits.includes(doseUnit)) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      `剂量单位 doseUnit "${String(adultRaw.doseUnit)}" 不在允许列表中 (${allowedDoseUnits.join(", ")})。`,
    );
  }

  const route = adultRaw.route as AllowedRoute;
  if (!allowedRoutes.includes(route)) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      `给药途径 route "${String(adultRaw.route)}" 不在允许列表中 (${allowedRoutes.join(", ")})。`,
    );
  }

  const frequency = adultRaw.frequency as AllowedFrequency;
  if (!allowedFrequencies.includes(frequency)) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      `给药频次 frequency "${String(adultRaw.frequency)}" 不在允许列表中 (${allowedFrequencies.join(", ")})。`,
    );
  }

  const minDuration =
    typeof adultRaw.minDurationDays === "number" && adultRaw.minDurationDays > 0
      ? Math.floor(adultRaw.minDurationDays)
      : undefined;
  const maxDuration =
    typeof adultRaw.maxDurationDays === "number" && adultRaw.maxDurationDays > 0
      ? Math.floor(adultRaw.maxDurationDays)
      : undefined;

  if (
    minDuration !== undefined &&
    maxDuration !== undefined &&
    minDuration > maxDuration
  ) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "最小疗程天数不能大于最大疗程天数。",
    );
  }

  const maxDailyDose =
    typeof adultRaw.maxDailyDose === "string" && adultRaw.maxDailyDose.trim()
      ? adultRaw.maxDailyDose.trim()
      : undefined;

  const adultDosage: StructuredDrugDosage = {
    doseAmount,
    doseUnit,
    route,
    frequency,
    ...(minDuration !== undefined ? { minDurationDays: minDuration } : {}),
    ...(maxDuration !== undefined ? { maxDurationDays: maxDuration } : {}),
    ...(maxDailyDose ? { maxDailyDose } : {}),
  };

  // Source & Provenance
  const sourceName =
    typeof raw.sourceName === "string" ? raw.sourceName.trim() : "";
  if (!sourceName) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书来源名称 sourceName 不能为空。",
    );
  }

  const versionLabel =
    typeof raw.versionLabel === "string" ? raw.versionLabel.trim() : "";
  if (!versionLabel) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      "说明书版本标识 versionLabel 不能为空。",
    );
  }

  const reviewStatus = raw.reviewStatus ?? "DRAFT";
  if (!["DRAFT", "APPROVED", "REJECTED"].includes(reviewStatus as string)) {
    throw new AppError(
      400,
      "INVALID_DRUG_INSTRUCTION",
      `审核状态 reviewStatus "${String(reviewStatus)}" 无效。`,
    );
  }

  return {
    id,
    releaseId,
    tenantId,
    clinicId,
    drugCode,
    genericName,
    approvalNumber:
      typeof raw.approvalNumber === "string" && raw.approvalNumber.trim()
        ? raw.approvalNumber.trim()
        : null,
    dosageForm:
      typeof raw.dosageForm === "string" && raw.dosageForm.trim()
        ? raw.dosageForm.trim()
        : null,
    strength:
      typeof raw.strength === "string" && raw.strength.trim()
        ? raw.strength.trim()
        : null,
    indications,
    contraindications,
    adultDosage,
    pediatricDosage:
      typeof raw.pediatricDosage === "object" && raw.pediatricDosage !== null
        ? {
            allowed:
              (raw.pediatricDosage as Record<string, unknown>).allowed === true,
            guidance:
              typeof (raw.pediatricDosage as Record<string, unknown>)
                .guidance === "string"
                ? String(
                    (raw.pediatricDosage as Record<string, unknown>).guidance,
                  ).trim()
                : undefined,
            dosePerKg:
              typeof (raw.pediatricDosage as Record<string, unknown>)
                .dosePerKg === "string"
                ? String(
                    (raw.pediatricDosage as Record<string, unknown>).dosePerKg,
                  ).trim()
                : undefined,
          }
        : null,
    precautions: Array.isArray(raw.precautions)
      ? raw.precautions.filter(
          (p): p is string => typeof p === "string" && Boolean(p.trim()),
        )
      : [],
    interactions: Array.isArray(raw.interactions)
      ? raw.interactions
          .filter(
            (i): i is Record<string, unknown> =>
              typeof i === "object" && i !== null,
          )
          .map((i): DrugInteractionNotice => ({
            targetDrug: String(i.targetDrug ?? "").trim(),
            riskLevel: i.riskLevel === "BLOCK" ? "BLOCK" : "WARNING",
            mechanism:
              typeof i.mechanism === "string" ? i.mechanism.trim() : undefined,
          }))
          .filter((i) => Boolean(i.targetDrug))
      : [],
    adverseReactions: Array.isArray(raw.adverseReactions)
      ? raw.adverseReactions.filter(
          (r): r is string => typeof r === "string" && Boolean(r.trim()),
        )
      : [],
    importedBy:
      typeof raw.importedBy === "string" ? raw.importedBy.trim() : null,
    reviewedBy:
      typeof raw.reviewedBy === "string" ? raw.reviewedBy.trim() : null,
    reviewedAt:
      typeof raw.reviewedAt === "string" ? raw.reviewedAt.trim() : null,
    manufacturer:
      typeof raw.manufacturer === "string" ? raw.manufacturer.trim() : null,
    sourceFileSha256:
      typeof raw.sourceFileSha256 === "string"
        ? raw.sourceFileSha256.trim()
        : null,
    sourceName,
    sourceUrl:
      typeof raw.sourceUrl === "string" && raw.sourceUrl.trim()
        ? raw.sourceUrl.trim()
        : null,
    versionLabel,
    publishedDate:
      typeof raw.publishedDate === "string" && raw.publishedDate.trim()
        ? raw.publishedDate.trim()
        : null,
    reviewStatus: reviewStatus as "DRAFT" | "APPROVED" | "REJECTED",
  };
}
