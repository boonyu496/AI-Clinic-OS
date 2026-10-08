import { z } from "zod";
import {
  canonicalizeDecimalAmount,
  clinicalStrengthUnits,
} from "./drug-dose.js";

export const safetyEngineVersion = "safety-engine-v1";

export const safetyCheckKinds = [
  "CATALOG",
  "ALLERGY",
  "CONTRAINDICATION",
  "INTERACTION",
  "DUPLICATE_THERAPY",
  "DOSE",
  "AGE",
  "PREGNANCY_LACTATION",
  "HEPATIC",
  "RENAL",
  "ROUTE",
  "FREQUENCY",
  "DURATION",
  "PROFESSIONAL_AUTHORITY",
  "RED_FLAG",
] as const;

export type SafetyCheckKind = (typeof safetyCheckKinds)[number];

export const safetyFindingOutcomes = ["PASS", "BLOCK", "ABSTAIN"] as const;
export type SafetyFindingOutcome = (typeof safetyFindingOutcomes)[number];

export const safetyOverallOutcomes = ["PASS", "BLOCKED", "ABSTAINED"] as const;
export type SafetyOverallOutcome = (typeof safetyOverallOutcomes)[number];

export const ruleCoverageStates = ["COVERED", "NOT_COVERED"] as const;
export type RuleCoverageState = (typeof ruleCoverageStates)[number];

export const ruleLicenses = [
  "FIRST_PARTY_CLINIC_AUTHORED",
  "SYNTHETIC_TEST_ONLY",
] as const;
export type RuleLicense = (typeof ruleLicenses)[number];

export const prescriptionRoutes = [
  "oral",
  "iv",
  "im",
  "sc",
  "topical",
  "inhale",
  "rectal",
] as const;

export const prescriptionFrequencies = [
  "once",
  "bid",
  "tid",
  "qid",
  "qhs",
  "prn",
  "q8h",
] as const;

const codeSchema = z.string().min(1).max(64);
const coverageSchema = z.object({
  CATALOG: z.enum(ruleCoverageStates),
  ALLERGY: z.enum(ruleCoverageStates),
  CONTRAINDICATION: z.enum(ruleCoverageStates),
  INTERACTION: z.enum(ruleCoverageStates),
  DUPLICATE_THERAPY: z.enum(ruleCoverageStates),
  DOSE: z.enum(ruleCoverageStates),
  AGE: z.enum(ruleCoverageStates),
  PREGNANCY_LACTATION: z.enum(ruleCoverageStates),
  HEPATIC: z.enum(ruleCoverageStates),
  RENAL: z.enum(ruleCoverageStates),
  ROUTE: z.enum(ruleCoverageStates),
  FREQUENCY: z.enum(ruleCoverageStates),
  DURATION: z.enum(ruleCoverageStates),
  PROFESSIONAL_AUTHORITY: z.enum(ruleCoverageStates),
  RED_FLAG: z.enum(ruleCoverageStates),
});
const organRuleSchema = z.object({
  drugCode: codeSchema,
  impairedBlocked: z.boolean(),
  maxImpairedAmount: z.string().transform(canonicalizeDecimalAmount).optional(),
  maxImpairedDailyAmount: z
    .string()
    .transform(canonicalizeDecimalAmount)
    .optional(),
});

export const safetyRulePackSchema = z.object({
  rulePackId: z.string().min(1).max(128),
  rulePackVersion: z.string().min(1).max(64),
  license: z.enum(ruleLicenses),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  coverage: coverageSchema,
  coreDrugCodes: z.array(codeSchema),
  allergyRules: z.array(
    z.object({ drugCode: codeSchema, allergenCode: codeSchema }),
  ),
  contraindicationRules: z.array(
    z.object({ drugCode: codeSchema, conditionCode: codeSchema }),
  ),
  interactionRules: z.array(
    z.object({ drugCodeA: codeSchema, drugCodeB: codeSchema }),
  ),
  duplicateGroups: z.array(
    z.object({ drugCode: codeSchema, groupId: codeSchema }),
  ),
  doseRules: z.array(
    z.object({
      drugCode: codeSchema,
      minAmount: z.string().transform(canonicalizeDecimalAmount).optional(),
      maxAmount: z.string().transform(canonicalizeDecimalAmount),
      maxDailyAmount: z
        .string()
        .transform(canonicalizeDecimalAmount)
        .optional(),
      unit: z.enum(clinicalStrengthUnits),
    }),
  ),
  ageRules: z.array(
    z.object({
      drugCode: codeSchema,
      minAgeYears: z.number().int().min(0).max(120).optional(),
      maxAgeYears: z.number().int().min(0).max(120).optional(),
    }),
  ),
  pregnancyRules: z.array(
    z.object({
      drugCode: codeSchema,
      pregnancyBlocked: z.boolean(),
      lactationBlocked: z.boolean(),
    }),
  ),
  hepaticRules: z.array(organRuleSchema),
  renalRules: z.array(organRuleSchema),
  routeRules: z.array(
    z.object({
      drugCode: codeSchema,
      allowedRoutes: z.array(z.enum(prescriptionRoutes)).min(1),
    }),
  ),
  frequencyRules: z.array(
    z.object({
      drugCode: codeSchema,
      allowedFrequencies: z.array(z.enum(prescriptionFrequencies)).min(1),
    }),
  ),
  durationRules: z.array(
    z.object({
      drugCode: codeSchema,
      minDays: z.string().transform(canonicalizeDecimalAmount),
      maxDays: z.string().transform(canonicalizeDecimalAmount),
    }),
  ),
  redFlagRules: z.array(
    z.object({ drugCode: codeSchema, redFlagCode: codeSchema }),
  ),
});

export type SafetyRulePack = z.infer<typeof safetyRulePackSchema>;

export const patientSafetyContextSchema = z
  .strictObject({
    allergyEstablishment: z.enum([
      "NOT_ESTABLISHED",
      "NO_KNOWN_ALLERGY",
      "HAS_ALLERGIES",
    ]),
    allergies: z.array(
      z.strictObject({
        substanceCode: codeSchema,
        clinicalStatus: z.enum(["active", "inactive"]),
      }),
    ),
    ageYears: z.number().int().min(0).max(120).optional(),
    pregnancyLactation: z.enum([
      "NOT_ESTABLISHED",
      "NOT_PREGNANT_OR_LACTATING",
      "PREGNANT",
      "LACTATING",
    ]),
    hepaticFunction: z.enum(["NOT_ESTABLISHED", "NORMAL", "IMPAIRED"]),
    renalFunction: z.enum(["NOT_ESTABLISHED", "NORMAL", "IMPAIRED"]),
    conditionEstablishment: z.enum(["NOT_ESTABLISHED", "ESTABLISHED"]),
    conditionCodes: z.array(codeSchema),
    currentMedicationCodes: z.array(codeSchema),
    redFlagEstablishment: z.enum(["NOT_ESTABLISHED", "ESTABLISHED"]),
    redFlagCodes: z.array(codeSchema),
  })
  .superRefine((value, ctx) => {
    if (
      value.allergyEstablishment === "HAS_ALLERGIES" &&
      value.allergies.length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "已声明存在过敏时必须提供至少一条过敏编码，不得用空列表冒充无过敏。",
      });
    }
    if (
      value.allergyEstablishment === "NO_KNOWN_ALLERGY" &&
      value.allergies.some((item) => item.clinicalStatus === "active")
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "无已知过敏不得与活动过敏同时成立。",
      });
    }
  });

export type PatientSafetyContext = z.infer<typeof patientSafetyContextSchema>;

export const prescriptionSafetyLineSchema = z.strictObject({
  lineId: z.string().min(1).max(64),
  drugCode: codeSchema,
  allergenCodes: z.array(codeSchema),
  doseAmount: z.string().optional(),
  doseUnit: z.enum(clinicalStrengthUnits).optional(),
  route: z.enum(prescriptionRoutes).optional(),
  frequency: z.enum(prescriptionFrequencies).optional(),
  durationDays: z.string().optional(),
});

export type PrescriptionSafetyLine = z.infer<
  typeof prescriptionSafetyLineSchema
>;

export const prescriptionSafetyInputSchema = z.strictObject({
  patientId: z.string().min(1).max(128),
  encounterId: z.string().min(1).max(128).optional(),
  actorQualification: z.enum(["PHYSICIAN", "NONE"]),
  patientContext: patientSafetyContextSchema,
  lines: z.array(prescriptionSafetyLineSchema).min(1),
});

export type PrescriptionSafetyInput = z.infer<
  typeof prescriptionSafetyInputSchema
>;

export const prescriptionSafetyHttpRequestSchema =
  prescriptionSafetyInputSchema.omit({ actorQualification: true });

export type PrescriptionSafetyHttpRequest = z.infer<
  typeof prescriptionSafetyHttpRequestSchema
>;

export interface SafetyFinding {
  checkKind: SafetyCheckKind;
  outcome: SafetyFindingOutcome;
  code: string;
  message: string;
  drugCodes: string[];
  lineIds: string[];
}

export interface PrescriptionSafetyEvaluation {
  engineVersion: typeof safetyEngineVersion;
  rulePackId: string;
  rulePackVersion: string;
  rulePackLicense: RuleLicense;
  rulePackContentHash: string;
  overallOutcome: SafetyOverallOutcome;
  findings: SafetyFinding[];
}

interface FindingDraft {
  checkKind: SafetyCheckKind;
  outcome: SafetyFindingOutcome;
  code: string;
  message: string;
  drugCodes?: string[];
  lineIds?: string[];
}

function finding(draft: FindingDraft): SafetyFinding {
  return {
    checkKind: draft.checkKind,
    outcome: draft.outcome,
    code: draft.code,
    message: draft.message,
    drugCodes: [...new Set(draft.drugCodes ?? [])],
    lineIds: [...new Set(draft.lineIds ?? [])],
  };
}

function notCovered(kind: SafetyCheckKind): SafetyFinding {
  return finding({
    checkKind: kind,
    outcome: "ABSTAIN",
    code: "RULE_FAMILY_NOT_COVERED",
    message: "当前规则包未覆盖该检查族，不能视为已通过。",
  });
}

function overallOutcome(findings: SafetyFinding[]): SafetyOverallOutcome {
  if (findings.some((item) => item.outcome === "BLOCK")) {
    return "BLOCKED";
  }
  if (findings.some((item) => item.outcome === "ABSTAIN")) {
    return "ABSTAINED";
  }
  return "PASS";
}

function pairKey(left: string, right: string): string {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

export function evaluatePrescriptionSafety(
  rawInput: unknown,
  rawPack: unknown,
): PrescriptionSafetyEvaluation {
  const input = prescriptionSafetyInputSchema.parse(rawInput);
  const pack = safetyRulePackSchema.parse(rawPack);
  const findings: SafetyFinding[] = [];

  for (const kind of safetyCheckKinds) {
    if (pack.coverage[kind] === "NOT_COVERED") {
      findings.push(notCovered(kind));
      continue;
    }
    findings.push(...evaluateCoveredKind(kind, input, pack));
  }

  return {
    engineVersion: safetyEngineVersion,
    rulePackId: pack.rulePackId,
    rulePackVersion: pack.rulePackVersion,
    rulePackLicense: pack.license,
    rulePackContentHash: pack.contentHash,
    overallOutcome: overallOutcome(findings),
    findings,
  };
}

export const dailyDoseMultipliers: Record<
  (typeof prescriptionFrequencies)[number],
  number | undefined
> = {
  once: 1,
  bid: 2,
  tid: 3,
  qid: 4,
  qhs: 1,
  prn: undefined,
  q8h: 3,
};

function evaluateCoveredKind(
  kind: SafetyCheckKind,
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  switch (kind) {
    case "CATALOG":
      return evaluateCatalog(input, pack);
    case "ALLERGY":
      return evaluateAllergy(input, pack);
    case "CONTRAINDICATION":
      return evaluateContraindication(input, pack);
    case "INTERACTION":
      return evaluateInteraction(input, pack);
    case "DUPLICATE_THERAPY":
      return evaluateDuplicate(input, pack);
    case "DOSE":
      return evaluateDose(input, pack);
    case "AGE":
      return evaluateAge(input, pack);
    case "PREGNANCY_LACTATION":
      return evaluatePregnancy(input, pack);
    case "HEPATIC":
      return evaluateOrgan(input, pack, "HEPATIC");
    case "RENAL":
      return evaluateOrgan(input, pack, "RENAL");
    case "ROUTE":
      return evaluateRoute(input, pack);
    case "FREQUENCY":
      return evaluateFrequency(input, pack);
    case "DURATION":
      return evaluateDuration(input, pack);
    case "PROFESSIONAL_AUTHORITY":
      return evaluateAuthority(input);
    case "RED_FLAG":
      return evaluateRedFlag(input, pack);
  }
}

function evaluateCatalog(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  if (pack.coreDrugCodes.length === 0) {
    return [
      finding({
        checkKind: "CATALOG",
        outcome: "ABSTAIN",
        code: "CORE_CATALOG_EMPTY",
        message: "规则包声明覆盖目录，但核心药品目录为空，不能视为已通过。",
      }),
    ];
  }

  const allowed = new Set(pack.coreDrugCodes);
  const uncovered = input.lines.filter((line) => !allowed.has(line.drugCode));
  if (uncovered.length > 0) {
    return uncovered.map((line) =>
      finding({
        checkKind: "CATALOG",
        outcome: "ABSTAIN",
        code: "DRUG_NOT_COVERED",
        message:
          "该药品暂未纳入基层核心安全规则库，请核对纸质说明书。签署不代表安全通过。",
        drugCodes: [line.drugCode],
        lineIds: [line.lineId],
      }),
    );
  }

  return [
    finding({
      checkKind: "CATALOG",
      outcome: "PASS",
      code: "CORE_CATALOG_COVERED",
      message: "候选药品均在基层核心安全规则目录内。",
    }),
  ];
}

function evaluateAllergy(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  if (input.patientContext.allergyEstablishment === "NOT_ESTABLISHED") {
    return [
      finding({
        checkKind: "ALLERGY",
        outcome: "ABSTAIN",
        code: "ALLERGY_STATUS_NOT_ESTABLISHED",
        message: "过敏状态未建立，不能视为无已知过敏，也不得通过过敏检查。",
      }),
    ];
  }

  if (input.patientContext.allergyEstablishment === "NO_KNOWN_ALLERGY") {
    return [
      finding({
        checkKind: "ALLERGY",
        outcome: "PASS",
        code: "NO_KNOWN_ALLERGY_CONFIRMED",
        message: "调用方已声明经确认的无已知过敏。",
      }),
    ];
  }

  const active = new Set(
    input.patientContext.allergies
      .filter((item) => item.clinicalStatus === "active")
      .map((item) => item.substanceCode),
  );
  const blocked: SafetyFinding[] = [];
  for (const line of input.lines) {
    const mapped = pack.allergyRules
      .filter((rule) => rule.drugCode === line.drugCode)
      .map((rule) => rule.allergenCode);
    const candidates = [...line.allergenCodes, ...mapped];
    const matched = candidates.filter((code) => active.has(code));
    if (matched.length > 0) {
      blocked.push(
        finding({
          checkKind: "ALLERGY",
          outcome: "BLOCK",
          code: "ALLERGY_MATCH",
          message: "候选药品与活动过敏物质匹配。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (blocked.length > 0) {
    return blocked;
  }
  return [
    finding({
      checkKind: "ALLERGY",
      outcome: "PASS",
      code: "NO_ALLERGY_MATCH",
      message: "候选药品未匹配已声明的活动过敏。",
    }),
  ];
}

function evaluateContraindication(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const applicable = pack.contraindicationRules.filter((rule) =>
    input.lines.some((line) => line.drugCode === rule.drugCode),
  );
  if (
    applicable.length > 0 &&
    input.patientContext.conditionEstablishment === "NOT_ESTABLISHED"
  ) {
    return [
      finding({
        checkKind: "CONTRAINDICATION",
        outcome: "ABSTAIN",
        code: "CONDITION_NOT_ESTABLISHED",
        message: "存在禁忌规则但患者相关病情未建立，不能通过禁忌检查。",
        drugCodes: applicable.map((rule) => rule.drugCode),
      }),
    ];
  }

  const conditions = new Set(input.patientContext.conditionCodes);
  const blocked: SafetyFinding[] = [];
  for (const line of input.lines) {
    const matched = pack.contraindicationRules.filter(
      (rule) =>
        rule.drugCode === line.drugCode && conditions.has(rule.conditionCode),
    );
    if (matched.length > 0) {
      blocked.push(
        finding({
          checkKind: "CONTRAINDICATION",
          outcome: "BLOCK",
          code: "CONTRAINDICATION_MATCH",
          message: "候选药品与已建立病情禁忌匹配。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (blocked.length > 0) {
    return blocked;
  }
  return [
    finding({
      checkKind: "CONTRAINDICATION",
      outcome: "PASS",
      code: "NO_CONTRAINDICATION_MATCH",
      message: "未匹配已建立病情的禁忌规则。",
    }),
  ];
}

function evaluateInteraction(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const present = new Set([
    ...input.lines.map((line) => line.drugCode),
    ...input.patientContext.currentMedicationCodes,
  ]);
  const blocked: SafetyFinding[] = [];
  const seen = new Set<string>();
  for (const rule of pack.interactionRules) {
    const key = pairKey(rule.drugCodeA, rule.drugCodeB);
    if (seen.has(key)) {
      continue;
    }
    if (present.has(rule.drugCodeA) && present.has(rule.drugCodeB)) {
      seen.add(key);
      blocked.push(
        finding({
          checkKind: "INTERACTION",
          outcome: "BLOCK",
          code: "INTERACTION_MATCH",
          message: "候选或在用药之间存在相互作用规则。",
          drugCodes: [rule.drugCodeA, rule.drugCodeB],
          lineIds: input.lines
            .filter(
              (line) =>
                line.drugCode === rule.drugCodeA ||
                line.drugCode === rule.drugCodeB,
            )
            .map((line) => line.lineId),
        }),
      );
    }
  }
  if (blocked.length > 0) {
    return blocked;
  }
  return [
    finding({
      checkKind: "INTERACTION",
      outcome: "PASS",
      code: "NO_INTERACTION_MATCH",
      message: "当前规则包未匹配相互作用。",
    }),
  ];
}

function evaluateDuplicate(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const groupOf = new Map(
    pack.duplicateGroups.map((rule) => [rule.drugCode, rule.groupId]),
  );
  const counts = new Map<string, { drugCodes: string[]; lineIds: string[] }>();
  const record = (key: string, drugCode: string, lineId?: string) => {
    const current = counts.get(key) ?? { drugCodes: [], lineIds: [] };
    current.drugCodes.push(drugCode);
    if (lineId) {
      current.lineIds.push(lineId);
    }
    counts.set(key, current);
  };

  for (const line of input.lines) {
    record(`drug:${line.drugCode}`, line.drugCode, line.lineId);
    const group = groupOf.get(line.drugCode);
    if (group) {
      record(`group:${group}`, line.drugCode, line.lineId);
    }
  }
  for (const code of input.patientContext.currentMedicationCodes) {
    record(`drug:${code}`, code);
    const group = groupOf.get(code);
    if (group) {
      record(`group:${group}`, code);
    }
  }

  const blocked: SafetyFinding[] = [];
  for (const [key, value] of counts) {
    if (value.drugCodes.length > 1) {
      blocked.push(
        finding({
          checkKind: "DUPLICATE_THERAPY",
          outcome: "BLOCK",
          code: key.startsWith("group:")
            ? "DUPLICATE_THERAPY_CLASS"
            : "DUPLICATE_THERAPY_DRUG",
          message: "候选或在用药构成重复治疗。",
          drugCodes: value.drugCodes,
          lineIds: value.lineIds,
        }),
      );
    }
  }
  if (blocked.length > 0) {
    return blocked;
  }
  return [
    finding({
      checkKind: "DUPLICATE_THERAPY",
      outcome: "PASS",
      code: "NO_DUPLICATE_THERAPY",
      message: "未发现重复药品或重复治疗分类。",
    }),
  ];
}

function evaluateDose(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const findings: SafetyFinding[] = [];
  for (const line of input.lines) {
    if (line.doseAmount === undefined || line.doseUnit === undefined) {
      findings.push(
        finding({
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "MISSING_DOSE",
          message: "候选处方行缺少剂量或单位，不能通过剂量检查。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    const amount = canonicalizeDecimalAmount(line.doseAmount);
    const rule = pack.doseRules.find((item) => item.drugCode === line.drugCode);
    if (!rule) {
      continue;
    }
    if (rule.unit !== line.doseUnit) {
      findings.push(
        finding({
          checkKind: "DOSE",
          outcome: "ABSTAIN",
          code: "UNIT_UNCONVERTED",
          message: "剂量单位与规则单位不一致，本引擎不做换算。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    const belowMin =
      rule.minAmount !== undefined && Number(amount) < Number(rule.minAmount);
    if (belowMin || Number(amount) > Number(rule.maxAmount)) {
      findings.push(
        finding({
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "DOSE_OUT_OF_RANGE",
          message: "候选单次剂量超出规则包极量。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    if (rule.maxDailyAmount === undefined) {
      continue;
    }
    if (line.frequency === undefined) {
      findings.push(
        finding({
          checkKind: "DOSE",
          outcome: "ABSTAIN",
          code: "DAILY_DOSE_FREQUENCY_MISSING",
          message: "存在日极量规则但频次缺失，不能计算日剂量。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    const multiplier = dailyDoseMultipliers[line.frequency];
    if (multiplier === undefined) {
      findings.push(
        finding({
          checkKind: "DOSE",
          outcome: "ABSTAIN",
          code: "DAILY_DOSE_FREQUENCY_INDETERMINATE",
          message: "按需频次无法确定日剂量，不能通过日极量检查。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    if (Number(amount) * multiplier > Number(rule.maxDailyAmount)) {
      findings.push(
        finding({
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "DOSE_DAILY_EXCEEDED",
          message: "候选日剂量超出规则包单日极量。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (findings.length > 0) {
    return findings;
  }
  return [
    finding({
      checkKind: "DOSE",
      outcome: "PASS",
      code: "DOSE_WITHIN_RULES",
      message: "候选剂量在已覆盖规则范围内，或该药品无剂量上下限。",
    }),
  ];
}

function evaluateAge(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const applicable = pack.ageRules.filter((rule) =>
    input.lines.some((line) => line.drugCode === rule.drugCode),
  );
  if (applicable.length > 0 && input.patientContext.ageYears === undefined) {
    return [
      finding({
        checkKind: "AGE",
        outcome: "ABSTAIN",
        code: "AGE_NOT_ESTABLISHED",
        message: "存在年龄限制规则但患者年龄未提供，不能通过年龄检查。",
        drugCodes: applicable.map((rule) => rule.drugCode),
      }),
    ];
  }
  const blocked: SafetyFinding[] = [];
  const age = input.patientContext.ageYears;
  for (const line of input.lines) {
    const rule = pack.ageRules.find((item) => item.drugCode === line.drugCode);
    if (!rule || age === undefined) {
      continue;
    }
    if (
      (rule.minAgeYears !== undefined && age < rule.minAgeYears) ||
      (rule.maxAgeYears !== undefined && age > rule.maxAgeYears)
    ) {
      blocked.push(
        finding({
          checkKind: "AGE",
          outcome: "BLOCK",
          code: "AGE_OUT_OF_RANGE",
          message: "患者年龄超出该药品允许范围。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (blocked.length > 0) {
    return blocked;
  }
  if (age !== undefined && age < 18) {
    const unwritten = input.lines.filter(
      (line) => !pack.ageRules.some((rule) => rule.drugCode === line.drugCode),
    );
    if (unwritten.length > 0) {
      return [
        finding({
          checkKind: "AGE",
          outcome: "ABSTAIN",
          code: "PEDIATRIC_RULE_UNWRITTEN",
          message: "儿科场景未写入该药品年龄规则，不能视为已通过。",
          drugCodes: unwritten.map((line) => line.drugCode),
          lineIds: unwritten.map((line) => line.lineId),
        }),
      ];
    }
  }
  return [
    finding({
      checkKind: "AGE",
      outcome: "PASS",
      code: "AGE_WITHIN_RULES",
      message: "年龄检查已覆盖且未触发限制。",
    }),
  ];
}

function evaluatePregnancy(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const applicable = pack.pregnancyRules.filter((rule) =>
    input.lines.some((line) => line.drugCode === rule.drugCode),
  );
  if (
    applicable.length > 0 &&
    input.patientContext.pregnancyLactation === "NOT_ESTABLISHED"
  ) {
    return [
      finding({
        checkKind: "PREGNANCY_LACTATION",
        outcome: "ABSTAIN",
        code: "PREGNANCY_STATUS_NOT_ESTABLISHED",
        message: "存在妊娠/哺乳限制但状态未建立，不能通过该项检查。",
        drugCodes: applicable.map((rule) => rule.drugCode),
      }),
    ];
  }
  const blocked: SafetyFinding[] = [];
  for (const line of input.lines) {
    const rule = pack.pregnancyRules.find(
      (item) => item.drugCode === line.drugCode,
    );
    if (!rule) {
      continue;
    }
    if (
      input.patientContext.pregnancyLactation === "PREGNANT" &&
      rule.pregnancyBlocked
    ) {
      blocked.push(
        finding({
          checkKind: "PREGNANCY_LACTATION",
          outcome: "BLOCK",
          code: "PREGNANCY_BLOCK",
          message: "妊娠状态下该药品被规则包阻止。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
    if (
      input.patientContext.pregnancyLactation === "LACTATING" &&
      rule.lactationBlocked
    ) {
      blocked.push(
        finding({
          checkKind: "PREGNANCY_LACTATION",
          outcome: "BLOCK",
          code: "LACTATION_BLOCK",
          message: "哺乳状态下该药品被规则包阻止。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (blocked.length > 0) {
    return blocked;
  }
  if (
    input.patientContext.pregnancyLactation === "PREGNANT" ||
    input.patientContext.pregnancyLactation === "LACTATING"
  ) {
    const unwritten = input.lines.filter(
      (line) =>
        !pack.pregnancyRules.some((rule) => rule.drugCode === line.drugCode),
    );
    if (unwritten.length > 0) {
      return [
        finding({
          checkKind: "PREGNANCY_LACTATION",
          outcome: "ABSTAIN",
          code: "PREGNANCY_RULE_UNWRITTEN",
          message: "妊娠或哺乳场景未写入该药品规则，不能视为已通过。",
          drugCodes: unwritten.map((line) => line.drugCode),
          lineIds: unwritten.map((line) => line.lineId),
        }),
      ];
    }
  }
  return [
    finding({
      checkKind: "PREGNANCY_LACTATION",
      outcome: "PASS",
      code: "PREGNANCY_LACTATION_CLEAR",
      message: "妊娠/哺乳检查已覆盖且未触发限制。",
    }),
  ];
}

function evaluateOrgan(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
  kind: "HEPATIC" | "RENAL",
): SafetyFinding[] {
  const rules = kind === "HEPATIC" ? pack.hepaticRules : pack.renalRules;
  const status =
    kind === "HEPATIC"
      ? input.patientContext.hepaticFunction
      : input.patientContext.renalFunction;
  const applicable = rules.filter((rule) =>
    input.lines.some((line) => line.drugCode === rule.drugCode),
  );
  if (applicable.length > 0 && status === "NOT_ESTABLISHED") {
    return [
      finding({
        checkKind: kind,
        outcome: "ABSTAIN",
        code: `${kind}_STATUS_NOT_ESTABLISHED`,
        message: "存在脏器功能限制但状态未建立，不能通过该项检查。",
        drugCodes: applicable.map((rule) => rule.drugCode),
      }),
    ];
  }
  const findings: SafetyFinding[] = [];
  for (const line of input.lines) {
    const rule = rules.find((item) => item.drugCode === line.drugCode);
    if (!rule || status !== "IMPAIRED") {
      continue;
    }
    if (rule.impairedBlocked) {
      findings.push(
        finding({
          checkKind: kind,
          outcome: "BLOCK",
          code: `${kind}_IMPAIRMENT_BLOCK`,
          message: "脏器功能受损时该药品被规则包阻止。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    if (
      (rule.maxImpairedAmount !== undefined ||
        rule.maxImpairedDailyAmount !== undefined) &&
      (!pack.doseRules.some(
        (doseRule) =>
          doseRule.drugCode === line.drugCode &&
          doseRule.unit === line.doseUnit,
      ) ||
        line.doseAmount === undefined)
    ) {
      findings.push(
        finding({
          checkKind: kind,
          outcome: "ABSTAIN",
          code: `${kind}_IMPAIRMENT_DOSE_UNIT_UNVERIFIED`,
          message: "脏器受损剂量上限缺少同单位基础规则或处方剂量，不能比较。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    if (rule.maxImpairedAmount !== undefined && line.doseAmount !== undefined) {
      const amount = canonicalizeDecimalAmount(line.doseAmount);
      if (Number(amount) > Number(rule.maxImpairedAmount)) {
        findings.push(
          finding({
            checkKind: kind,
            outcome: "BLOCK",
            code: `${kind}_IMPAIRMENT_DOSE_EXCEEDED`,
            message: "脏器功能受损时单次剂量超出受损极量。",
            drugCodes: [line.drugCode],
            lineIds: [line.lineId],
          }),
        );
      }
    }
    if (rule.maxImpairedDailyAmount !== undefined) {
      if (line.frequency === undefined) {
        findings.push(
          finding({
            checkKind: kind,
            outcome: "ABSTAIN",
            code: `${kind}_IMPAIRMENT_DAILY_DOSE_FREQUENCY_MISSING`,
            message: "存在脏器受损日极量规则但频次缺失，不能计算日剂量。",
            drugCodes: [line.drugCode],
            lineIds: [line.lineId],
          }),
        );
      } else {
        const multiplier = dailyDoseMultipliers[line.frequency];
        if (multiplier === undefined) {
          findings.push(
            finding({
              checkKind: kind,
              outcome: "ABSTAIN",
              code: `${kind}_IMPAIRMENT_DAILY_DOSE_FREQUENCY_INDETERMINATE`,
              message: "按需频次无法确定日剂量，不能通过脏器受损日极量检查。",
              drugCodes: [line.drugCode],
              lineIds: [line.lineId],
            }),
          );
        } else if (line.doseAmount !== undefined) {
          const amount = canonicalizeDecimalAmount(line.doseAmount);
          if (
            Number(amount) * multiplier >
            Number(rule.maxImpairedDailyAmount)
          ) {
            findings.push(
              finding({
                checkKind: kind,
                outcome: "BLOCK",
                code: `${kind}_IMPAIRMENT_DAILY_DOSE_EXCEEDED`,
                message: "脏器功能受损时日剂量超出受损日极量。",
                drugCodes: [line.drugCode],
                lineIds: [line.lineId],
              }),
            );
          }
        }
      }
    }
  }

  if (status === "IMPAIRED") {
    const unwritten = input.lines.filter(
      (line) => !rules.some((rule) => rule.drugCode === line.drugCode),
    );
    if (unwritten.length > 0) {
      findings.push(
        finding({
          checkKind: kind,
          outcome: "ABSTAIN",
          code: `${kind}_RULE_UNWRITTEN`,
          message: "脏器功能受损但该药品未写入肝肾规则，不能视为已通过。",
          drugCodes: unwritten.map((line) => line.drugCode),
          lineIds: unwritten.map((line) => line.lineId),
        }),
      );
    }
  }

  if (findings.length > 0) {
    return findings;
  }

  return [
    finding({
      checkKind: kind,
      outcome: "PASS",
      code: `${kind}_CLEAR`,
      message: "脏器功能检查已覆盖且未触发限制。",
    }),
  ];
}

function evaluateRoute(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const findings: SafetyFinding[] = [];
  for (const line of input.lines) {
    if (line.route === undefined) {
      findings.push(
        finding({
          checkKind: "ROUTE",
          outcome: "BLOCK",
          code: "MISSING_ROUTE",
          message: "候选处方行缺少给药途径。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    const rule = pack.routeRules.find(
      (item) => item.drugCode === line.drugCode,
    );
    if (rule && !rule.allowedRoutes.includes(line.route)) {
      findings.push(
        finding({
          checkKind: "ROUTE",
          outcome: "BLOCK",
          code: "ROUTE_NOT_ALLOWED",
          message: "给药途径不在规则包允许列表中。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (findings.length > 0) {
    return findings;
  }
  return [
    finding({
      checkKind: "ROUTE",
      outcome: "PASS",
      code: "ROUTE_ALLOWED",
      message: "给药途径检查已覆盖且未触发限制。",
    }),
  ];
}

function evaluateFrequency(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const findings: SafetyFinding[] = [];
  for (const line of input.lines) {
    if (line.frequency === undefined) {
      findings.push(
        finding({
          checkKind: "FREQUENCY",
          outcome: "BLOCK",
          code: "MISSING_FREQUENCY",
          message: "候选处方行缺少频次。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    const rule = pack.frequencyRules.find(
      (item) => item.drugCode === line.drugCode,
    );
    if (rule && !rule.allowedFrequencies.includes(line.frequency)) {
      findings.push(
        finding({
          checkKind: "FREQUENCY",
          outcome: "BLOCK",
          code: "FREQUENCY_NOT_ALLOWED",
          message: "频次不在规则包允许列表中。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (findings.length > 0) {
    return findings;
  }
  return [
    finding({
      checkKind: "FREQUENCY",
      outcome: "PASS",
      code: "FREQUENCY_ALLOWED",
      message: "频次检查已覆盖且未触发限制。",
    }),
  ];
}

function evaluateDuration(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const findings: SafetyFinding[] = [];
  for (const line of input.lines) {
    if (line.durationDays === undefined) {
      findings.push(
        finding({
          checkKind: "DURATION",
          outcome: "BLOCK",
          code: "MISSING_DURATION",
          message: "候选处方行缺少疗程天数。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
      continue;
    }
    const days = canonicalizeDecimalAmount(line.durationDays);
    const rule = pack.durationRules.find(
      (item) => item.drugCode === line.drugCode,
    );
    if (
      rule &&
      (Number(days) < Number(rule.minDays) ||
        Number(days) > Number(rule.maxDays))
    ) {
      findings.push(
        finding({
          checkKind: "DURATION",
          outcome: "BLOCK",
          code: "DURATION_OUT_OF_RANGE",
          message: "疗程天数超出规则包允许范围。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (findings.length > 0) {
    return findings;
  }
  return [
    finding({
      checkKind: "DURATION",
      outcome: "PASS",
      code: "DURATION_WITHIN_RULES",
      message: "疗程检查已覆盖且未触发限制。",
    }),
  ];
}

function evaluateAuthority(input: PrescriptionSafetyInput): SafetyFinding[] {
  if (input.actorQualification !== "PHYSICIAN") {
    return [
      finding({
        checkKind: "PROFESSIONAL_AUTHORITY",
        outcome: "BLOCK",
        code: "PHYSICIAN_REQUIRED",
        message:
          "处方安全评估与后续签方需要医师资格，护士或非临床人员不得通过。",
      }),
    ];
  }
  return [
    finding({
      checkKind: "PROFESSIONAL_AUTHORITY",
      outcome: "PASS",
      code: "PHYSICIAN_QUALIFIED",
      message: "当前主体具备医师资格。",
    }),
  ];
}

function evaluateRedFlag(
  input: PrescriptionSafetyInput,
  pack: SafetyRulePack,
): SafetyFinding[] {
  const applicable = pack.redFlagRules.filter((rule) =>
    input.lines.some((line) => line.drugCode === rule.drugCode),
  );
  if (
    applicable.length > 0 &&
    input.patientContext.redFlagEstablishment === "NOT_ESTABLISHED"
  ) {
    return [
      finding({
        checkKind: "RED_FLAG",
        outcome: "ABSTAIN",
        code: "RED_FLAG_STATUS_NOT_ESTABLISHED",
        message: "存在红旗规则但红旗上下文未建立，不能通过红旗检查。",
        drugCodes: applicable.map((rule) => rule.drugCode),
      }),
    ];
  }
  const flags = new Set(input.patientContext.redFlagCodes);
  const blocked: SafetyFinding[] = [];
  for (const line of input.lines) {
    const matched = pack.redFlagRules.filter(
      (rule) => rule.drugCode === line.drugCode && flags.has(rule.redFlagCode),
    );
    if (matched.length > 0) {
      blocked.push(
        finding({
          checkKind: "RED_FLAG",
          outcome: "BLOCK",
          code: "RED_FLAG_MATCH",
          message: "候选药品与已建立红旗风险匹配。",
          drugCodes: [line.drugCode],
          lineIds: [line.lineId],
        }),
      );
    }
  }
  if (blocked.length > 0) {
    return blocked;
  }
  return [
    finding({
      checkKind: "RED_FLAG",
      outcome: "PASS",
      code: "NO_RED_FLAG_MATCH",
      message: "红旗检查已覆盖且未触发限制。",
    }),
  ];
}
