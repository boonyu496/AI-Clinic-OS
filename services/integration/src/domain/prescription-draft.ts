import { z } from "zod";

const optionalText = (field: string, maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum, `${field}不能超过 ${maximum} 个字符。`)
    .optional()
    .transform((value) => value || undefined);

const itemIdSchema = z
  .string({ error: "处方项目标识为必填项。" })
  .trim()
  .regex(/^[A-Za-z0-9._:-]{1,64}$/, "处方项目标识不正确。");

export const medicationDoseUnitSchema = z.enum([
  "mg",
  "mcg",
  "g",
  "mL",
  "tablet",
  "capsule",
  "drop",
  "puff",
  "unit",
  "UNKNOWN_UNIT",
]);

export const medicationFrequencySchema = z.enum([
  "ONCE_DAILY",
  "TWICE_DAILY",
  "THREE_TIMES_DAILY",
  "EVERY_6_HOURS",
  "EVERY_8_HOURS",
  "EVERY_12_HOURS",
  "AS_NEEDED",
]);

const draftNumber = (field: string) =>
  z
    .number({ error: `${field}必须为数字。` })
    .finite(`${field}必须为有限数字。`)
    .gte(-1_000_000, `${field}超出允许范围。`)
    .lte(1_000_000, `${field}超出允许范围。`)
    .optional();

/**
 * 草稿允许结构完整但临床字段不完整或无效的输入，由确定性 Safety Engine
 * 返回可见 blocker；该 schema 仍拒绝不受支持的类型、非法枚举、超长文本及伪造编码对。
 */
export const prescriptionMedicationItemInputSchema = z
  .object({
    id: itemIdSchema,
    medicationName: optionalText("药品名称", 500),
    medicationCode: optionalText("药品编码", 128),
    codingSystem: z
      .string()
      .trim()
      .url("药品编码系统必须是 URI。")
      .max(256, "药品编码系统不能超过 256 个字符。")
      .optional()
      .transform((value) => value || undefined),
    strength: optionalText("规格", 128),
    dose: draftNumber("剂量"),
    doseUnit: medicationDoseUnitSchema.optional(),
    route: optionalText("给药途径", 64),
    frequency: medicationFrequencySchema.optional(),
    durationDays: z
      .number({ error: "疗程必须为数字。" })
      .int("疗程必须为整数天。")
      .min(1, "疗程必须至少为 1 天。")
      .max(3_650, "疗程不能超过 3650 天。")
      .optional(),
    quantity: draftNumber("数量"),
    instructions: optionalText("用药说明", 2_000),
  })
  .superRefine((value, context) => {
    if (Boolean(value.medicationCode) !== Boolean(value.codingSystem)) {
      context.addIssue({
        code: "custom",
        message:
          "药品编码和编码系统必须同时填写；未编码药品请两者均留空，不得填写不完整编码。",
        path: value.medicationCode ? ["codingSystem"] : ["medicationCode"],
      });
    }
  });

export const prescriptionDraftInputSchema = z
  .object({
    items: z
      .array(prescriptionMedicationItemInputSchema)
      .min(1, "处方草稿至少需要一个药品项目。")
      .max(20, "单个处方草稿最多包含 20 个药品项目。"),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .superRefine((value, context) => {
    const ids = new Set<string>();
    value.items.forEach((item, index) => {
      if (ids.has(item.id)) {
        context.addIssue({
          code: "custom",
          message: "处方项目标识不能重复。",
          path: ["items", index, "id"],
        });
      }
      ids.add(item.id);
    });
  });

export type MedicationDoseUnit = z.infer<typeof medicationDoseUnitSchema>;
export type MedicationFrequency = z.infer<typeof medicationFrequencySchema>;
export type PrescriptionMedicationItemInput = z.infer<
  typeof prescriptionMedicationItemInputSchema
>;
export type PrescriptionDraftInput = z.infer<
  typeof prescriptionDraftInputSchema
>;

/**
 * 只存在于受范围保护的 PostgreSQL working layer；不得视为 FHIR MedicationRequest、
 * 已签署处方、发药授权或库存扣减依据。
 */
export interface PrescriptionDraft {
  id: string;
  encounterId: string;
  patientId: string;
  status: "draft";
  version: number;
  authorId: string;
  items: PrescriptionMedicationItemInput[];
  updatedAt: string;
}

export const FORMAL_PRESCRIPTION_SIGNING_BLOCKED =
  "FORMAL_PRESCRIPTION_SIGNING_BLOCKED" as const;

export interface FormalPrescriptionSigningGate {
  state: typeof FORMAL_PRESCRIPTION_SIGNING_BLOCKED;
  message: string;
  reasons: readonly string[];
}

export const frequencyLabels: Record<MedicationFrequency, string> = {
  ONCE_DAILY: "每日一次",
  TWICE_DAILY: "每日两次",
  THREE_TIMES_DAILY: "每日三次",
  EVERY_6_HOURS: "每 6 小时一次",
  EVERY_8_HOURS: "每 8 小时一次",
  EVERY_12_HOURS: "每 12 小时一次",
  AS_NEEDED: "按需使用",
};

export function emptyPrescriptionItem(
  id: string,
): PrescriptionMedicationItemInput {
  return prescriptionMedicationItemInputSchema.parse({ id });
}
