import { z } from "zod";

const finiteNumber = z.number().finite();
const effectiveDateTime = z.string().datetime({ offset: true });

export const NO_KNOWN_ALLERGY = {
  system: "http://snomed.info/sct",
  code: "716186003",
} as const;

const scalarVitalDefinitions = {
  "9279-1": "/min",
  "8867-4": "/min",
  "2708-6": "%",
  "8310-5": "Cel",
  "8302-2": "cm",
  "29463-7": "kg",
} as const;

export type ScalarVitalCode = keyof typeof scalarVitalDefinitions;

const scalarVitalSignSchema = z
  .object({
    code: z.enum(
      Object.keys(scalarVitalDefinitions) as [
        ScalarVitalCode,
        ...ScalarVitalCode[],
      ],
    ),
    unit: z.string(),
    value: finiteNumber,
    effectiveDateTime,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.unit !== scalarVitalDefinitions[value.code]) {
      context.addIssue({
        code: "custom",
        path: ["unit"],
        message: `LOINC ${value.code} 只接受 canonical UCUM 单位 ${scalarVitalDefinitions[value.code]}。`,
      });
    }
  });

const bloodPressureComponentSchema = z
  .object({
    code: z.enum(["8480-6", "8462-4"]),
    unit: z.literal("mm[Hg]"),
    value: finiteNumber,
  })
  .strict();

const bloodPressureSchema = z
  .object({
    code: z.literal("85354-9"),
    effectiveDateTime,
    components: z.array(bloodPressureComponentSchema).length(2),
  })
  .strict()
  .superRefine((value, context) => {
    const codes = value.components.map((component) => component.code);
    if (
      new Set(codes).size !== 2 ||
      !codes.includes("8480-6") ||
      !codes.includes("8462-4")
    ) {
      context.addIssue({
        code: "custom",
        path: ["components"],
        message: "血压必须同时且仅包含一项收缩压与一项舒张压。",
      });
    }
  });

export const vitalSignInputSchema = z.discriminatedUnion("code", [
  scalarVitalSignSchema,
  bloodPressureSchema,
]);

export function assertEffectiveTimeAllowed(value: string, now: Date): void {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp > now.getTime() + 5 * 60_000) {
    throw new Error("生命体征测量时间不得晚于服务端当前时间五分钟以上。");
  }
}

const controlledCodingSchema = z
  .object({
    system: z.string().url().max(512),
    code: z.string().trim().min(1).max(128),
    display: z.string().trim().min(1).max(256).optional(),
  })
  .strict();

const reactionSchema = z
  .object({
    manifestation: z.array(controlledCodingSchema).min(1).max(12),
    description: z.string().trim().min(1).max(512).optional(),
  })
  .strict();

export const allergyRecordInputSchema = z
  .object({
    coding: z.array(controlledCodingSchema).min(1).max(8),
    type: z.enum(["allergy", "intolerance"]).optional(),
    category: z
      .enum(["food", "medication", "environment", "biologic"])
      .optional(),
    criticality: z.enum(["low", "high", "unable-to-assess"]).optional(),
    reactions: z.array(reactionSchema).max(12).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const containsNoKnownAllergy = value.coding.some(
      (coding) =>
        coding.system === NO_KNOWN_ALLERGY.system &&
        coding.code === NO_KNOWN_ALLERGY.code,
    );
    if (containsNoKnownAllergy && value.coding.length !== 1) {
      context.addIssue({
        code: "custom",
        path: ["coding"],
        message: "无已知过敏必须使用唯一的 canonical SNOMED CT 编码。",
      });
    }
  });

export const allergyVerificationInputSchema = z
  .object({
    action: z.enum(["confirm", "refute", "confirm-nka"]),
    version: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9.-]{1,64}$/),
    reason: z.string().trim().min(1).max(512),
  })
  .strict();

export const careEncounterIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9.-]{1,64}$/, "X-Care-Encounter-Id 格式非法。");

export const correctionReasonCodes = [
  "DATA_ENTRY_ERROR",
  "DEVICE_ERROR",
  "PATIENT_CLARIFICATION",
  "DUPLICATE_RECORD",
  "OTHER",
] as const;

export type CorrectionReasonCode = (typeof correctionReasonCodes)[number];

export const correctionReasonCodeSchema = z.enum(correctionReasonCodes);

const baseCorrectionFields = {
  reasonCode: correctionReasonCodeSchema,
  reasonText: z.string().trim().min(1).max(512).optional(),
};

function assertReasonTextConsistent(
  value: { reasonCode: CorrectionReasonCode; reasonText?: string | undefined },
  context: z.RefinementCtx,
): void {
  if (value.reasonCode === "OTHER" && !value.reasonText) {
    context.addIssue({
      code: "custom",
      path: ["reasonText"],
      message: "更正理由为 OTHER 时，必须填写详细说明（reasonText）。",
    });
  }
}

export const vitalSignCorrectionInputSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("AMEND"),
      ...baseCorrectionFields,
      replacement: vitalSignInputSchema,
    })
    .strict()
    .superRefine(assertReasonTextConsistent),
  z
    .object({
      action: z.literal("ENTERED_IN_ERROR"),
      ...baseCorrectionFields,
    })
    .strict()
    .superRefine(assertReasonTextConsistent),
]);

export const allergyCorrectionInputSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("AMEND"),
      ...baseCorrectionFields,
      replacement: allergyRecordInputSchema,
    })
    .strict()
    .superRefine((value, context) => {
      assertReasonTextConsistent(value, context);
      if (
        value.replacement.coding.some(
          (coding) =>
            coding.system === NO_KNOWN_ALLERGY.system &&
            coding.code === NO_KNOWN_ALLERGY.code,
        )
      ) {
        context.addIssue({
          code: "custom",
          path: ["replacement", "coding"],
          message: "更正载荷不得包含无已知过敏(NKA)编码。",
        });
      }
    }),
  z
    .object({
      action: z.literal("ENTERED_IN_ERROR"),
      ...baseCorrectionFields,
    })
    .strict()
    .superRefine(assertReasonTextConsistent),
]);

export function parseIfMatchWeakEtag(etag: string | undefined): string {
  if (!etag) {
    throw new Error('必须携带 If-Match: W/"<versionId>" 请求头。');
  }
  const match = /^W\/"([A-Za-z0-9.-]{1,64})"$/.exec(etag.trim());
  if (!match || !match[1]) {
    throw new Error(
      'If-Match 请求头必须是格式为 W/"<versionId>" 的单一弱 ETag。',
    );
  }
  return match[1];
}

export interface ClinicalActor {
  id: string;
  role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN";
  practitionerRoleReference: `PractitionerRole/${string}`;
}

export type VitalSignInput = z.infer<typeof vitalSignInputSchema>;
export type VitalSignCorrectionInput = z.infer<
  typeof vitalSignCorrectionInputSchema
>;
export type AllergyRecordInput = z.infer<typeof allergyRecordInputSchema>;
export type AllergyVerificationInput = z.infer<
  typeof allergyVerificationInputSchema
>;
export type AllergyCorrectionInput = z.infer<
  typeof allergyCorrectionInputSchema
>;

export interface VitalSignDto {
  id: string;
  version: string;
  status: "final" | "amended" | "entered-in-error";
  code: string;
  effectiveDateTime: string;
  performerReference: string;
  value?: number;
  unit?: string;
  components?: Array<{
    code: "8480-6" | "8462-4";
    value: number;
    unit: "mm[Hg]";
  }>;
}

export type AllergyClinicalStatus = "active" | "inactive" | "resolved";
export type AllergyVerificationStatus =
  "unconfirmed" | "confirmed" | "refuted" | "entered-in-error";

export interface AllergyDto {
  id: string;
  version: string;
  clinicalStatus?: AllergyClinicalStatus;
  verificationStatus: AllergyVerificationStatus;
  code: { system: string; code: string; display?: string }[];
  recordedDate: string;
  recorderReference: string;
  noKnownAllergy: boolean;
}

export interface AllergyHistoryDto {
  establishment: "ESTABLISHED" | "NOT_ESTABLISHED";
  items: AllergyDto[];
}

export function isNoKnownAllergyCoding(
  coding: readonly { system?: string; code?: string }[],
): boolean {
  return coding.some(
    (item) =>
      item.system === NO_KNOWN_ALLERGY.system &&
      item.code === NO_KNOWN_ALLERGY.code,
  );
}

export const safetyFactCodes = [
  "NOT_PREGNANT_OR_LACTATING",
  "HEPATIC_NOT_IMPAIRED",
  "RENAL_NOT_IMPAIRED",
  "RED_FLAG_REVIEWED_NONE",
] as const;

export type SafetyFactCode = (typeof safetyFactCodes)[number];

export const safetyFactCodeDisplayMap: Record<SafetyFactCode, string> = {
  NOT_PREGNANT_OR_LACTATING: "医生核实：未见妊娠或哺乳",
  HEPATIC_NOT_IMPAIRED: "医生核实：肝功能未见受损",
  RENAL_NOT_IMPAIRED: "医生核实：肾功能未见受损",
  RED_FLAG_REVIEWED_NONE: "医生核实：红旗风险审查未见异常",
};

export const safetyObservationRecordInputSchema = z
  .object({
    facts: z.array(z.enum(safetyFactCodes)).max(4),
    noKnownAllergy: z.boolean().optional(),
    effectiveDateTime: z.string().datetime({ offset: true }).optional(),
    note: z.string().trim().max(512).optional(),
  })
  .strict()
  .refine((input) => input.facts.length > 0 || input.noKnownAllergy === true, {
    message: "至少选择一项已核实的安全事实",
  });

export type SafetyObservationRecordInput = z.infer<
  typeof safetyObservationRecordInputSchema
>;
