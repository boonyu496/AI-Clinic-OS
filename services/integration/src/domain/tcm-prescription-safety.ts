import { z } from "zod";
import { canonicalizeDecimalAmount } from "./drug-dose.js";

/**
 * TCM prescription safety engine.
 *
 * Parallel to prescription-safety.ts. Does not mutate the signed western
 * clinic.p0.core v1 pack or its production pin. This is a deterministic
 * rule layer: not label prose, not a commercial DDI database, and not L4/L5.
 *
 * Production sign-off still requires a clinic-doctor hash pin, same as D-04.
 * Until that pin exists, callers MUST NOT load this pack as the production
 * prescription-safety provider.
 */

export const tcmSafetyEngineVersion = "tcm-safety-engine-v1";

export const tcmSafetyCheckKinds = [
  "TCM_CATALOG",
  "TCM_EIGHTEEN_INCOMPATIBLES",
  "TCM_NINETEEN_FEARS",
  "TCM_PREGNANCY_FORBIDDEN",
  "TCM_TOXIC_HERB",
  "TCM_DOSE_RANGE",
  "TCM_DUPLICATE_HERB",
  "TCM_PROFESSIONAL_AUTHORITY",
] as const;

export type TcmSafetyCheckKind = (typeof tcmSafetyCheckKinds)[number];

export const tcmSafetyFindingOutcomes = ["PASS", "BLOCK", "ABSTAIN"] as const;
export type TcmSafetyFindingOutcome = (typeof tcmSafetyFindingOutcomes)[number];

export const tcmSafetyOverallOutcomes = [
  "PASS",
  "BLOCKED",
  "ABSTAINED",
] as const;
export type TcmSafetyOverallOutcome = (typeof tcmSafetyOverallOutcomes)[number];

const herbCodeSchema = z.string().min(1).max(64);

const tcmCoverageSchema = z.object({
  TCM_CATALOG: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_EIGHTEEN_INCOMPATIBLES: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_NINETEEN_FEARS: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_PREGNANCY_FORBIDDEN: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_TOXIC_HERB: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_DOSE_RANGE: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_DUPLICATE_HERB: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_PROFESSIONAL_AUTHORITY: z.enum(["COVERED", "NOT_COVERED"]),
});

export const tcmSafetyRulePackSchema = z.object({
  rulePackId: z.string().min(1).max(128),
  rulePackVersion: z.string().min(1).max(64),
  license: z.enum(["FIRST_PARTY_CLINIC_AUTHORED", "SYNTHETIC_TEST_ONLY"]),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  coverage: tcmCoverageSchema,
  coreHerbCodes: z.array(herbCodeSchema),
  herbAliasGroups: z.array(
    z.object({
      canonicalCode: herbCodeSchema,
      canonicalName: z.string().min(1),
      aliases: z.array(
        z.object({
          herbCode: herbCodeSchema,
          name: z.string().min(1),
        }),
      ),
    }),
  ),
  eighteenIncompatibleRules: z.array(
    z.object({
      herbCodeA: herbCodeSchema,
      herbCodeB: herbCodeSchema,
      nameA: z.string().min(1),
      nameB: z.string().min(1),
      group: z.string().min(1),
    }),
  ),
  nineteenFearRules: z.array(
    z.object({
      herbCodeA: herbCodeSchema,
      herbCodeB: herbCodeSchema,
      nameA: z.string().min(1),
      nameB: z.string().min(1),
    }),
  ),
  pregnancyForbiddenHerbs: z.array(
    z.object({
      herbCode: herbCodeSchema,
      name: z.string().min(1),
      level: z.enum(["FORBIDDEN", "CAUTION"]),
    }),
  ),
  toxicHerbs: z.array(
    z.object({
      herbCode: herbCodeSchema,
      name: z.string().min(1),
      toxicity: z.enum(["GREATLY_TOXIC", "TOXIC", "SLIGHTLY_TOXIC"]),
      maxDoseG: z.string().transform(canonicalizeDecimalAmount),
    }),
  ),
  herbDoseRanges: z.array(
    z.object({
      herbCode: herbCodeSchema,
      minDoseG: z.string().transform(canonicalizeDecimalAmount).optional(),
      maxDoseG: z.string().transform(canonicalizeDecimalAmount),
      unit: z.literal("g"),
    }),
  ),
});

export type TcmSafetyRulePack = z.infer<typeof tcmSafetyRulePackSchema>;

export const tcmPrescriptionHerbLineSchema = z.object({
  lineId: z.string().min(1).max(64),
  herbCode: herbCodeSchema,
  herbName: z.string().min(1),
  amountG: z.string().transform(canonicalizeDecimalAmount).optional(),
});

export type TcmPrescriptionHerbLine = z.infer<
  typeof tcmPrescriptionHerbLineSchema
>;

export const tcmPrescriptionSafetyInputSchema = z.object({
  patientId: z.string().min(1).max(128),
  encounterId: z.string().min(1).max(128).optional(),
  actorQualification: z.enum(["PHYSICIAN", "NONE"]),
  pregnancyLactation: z.enum([
    "NOT_ESTABLISHED",
    "NOT_PREGNANT_OR_LACTATING",
    "PREGNANT",
    "LACTATING",
  ]),
  herbs: z.array(tcmPrescriptionHerbLineSchema).min(1),
});

export type TcmPrescriptionSafetyInput = z.infer<
  typeof tcmPrescriptionSafetyInputSchema
>;

export interface TcmSafetyFinding {
  checkKind: TcmSafetyCheckKind;
  outcome: TcmSafetyFindingOutcome;
  code: string;
  message: string;
  herbCodes: string[];
  lineIds: string[];
}

export interface TcmPrescriptionSafetyEvaluation {
  engineVersion: typeof tcmSafetyEngineVersion;
  rulePackId: string;
  rulePackVersion: string;
  rulePackLicense: string;
  rulePackContentHash: string;
  overallOutcome: TcmSafetyOverallOutcome;
  findings: TcmSafetyFinding[];
}

interface FindingDraft {
  checkKind: TcmSafetyCheckKind;
  outcome: TcmSafetyFindingOutcome;
  code: string;
  message: string;
  herbCodes?: string[];
  lineIds?: string[];
}

function finding(draft: FindingDraft): TcmSafetyFinding {
  return {
    checkKind: draft.checkKind,
    outcome: draft.outcome,
    code: draft.code,
    message: draft.message,
    herbCodes: [...new Set(draft.herbCodes ?? [])],
    lineIds: [...new Set(draft.lineIds ?? [])],
  };
}

function notCovered(kind: TcmSafetyCheckKind): TcmSafetyFinding {
  return finding({
    checkKind: kind,
    outcome: "ABSTAIN",
    code: "TCM_RULE_FAMILY_NOT_COVERED",
    message: "当前中医规则包未覆盖该检查族，不能视为已通过。",
  });
}

function overallOutcome(
  findings: TcmSafetyFinding[],
): TcmSafetyOverallOutcome {
  if (findings.some((item) => item.outcome === "BLOCK")) return "BLOCKED";
  if (findings.some((item) => item.outcome === "ABSTAIN")) return "ABSTAINED";
  return "PASS";
}

function pairKey(left: string, right: string): string {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

function canonicalHerbCode(
  herbCode: string,
  pack: TcmSafetyRulePack,
): string {
  for (const group of pack.herbAliasGroups) {
    if (group.canonicalCode === herbCode) {
      return group.canonicalCode;
    }
    if (group.aliases.some((alias) => alias.herbCode === herbCode)) {
      return group.canonicalCode;
    }
  }
  return herbCode;
}

function toxicityLabel(
  toxicity: TcmSafetyRulePack["toxicHerbs"][number]["toxicity"],
): string {
  if (toxicity === "GREATLY_TOXIC") return "大毒";
  if (toxicity === "TOXIC") return "有毒";
  return "小毒";
}

export function evaluateTcmPrescriptionSafety(
  rawInput: unknown,
  rawPack: unknown,
): TcmPrescriptionSafetyEvaluation {
  const input = tcmPrescriptionSafetyInputSchema.parse(rawInput);
  const pack = tcmSafetyRulePackSchema.parse(rawPack);
  const findings: TcmSafetyFinding[] = [];

  for (const kind of tcmSafetyCheckKinds) {
    if (pack.coverage[kind] === "NOT_COVERED") {
      findings.push(notCovered(kind));
      continue;
    }
    findings.push(...evaluateCoveredKind(kind, input, pack));
  }

  return {
    engineVersion: tcmSafetyEngineVersion,
    rulePackId: pack.rulePackId,
    rulePackVersion: pack.rulePackVersion,
    rulePackLicense: pack.license,
    rulePackContentHash: pack.contentHash,
    overallOutcome: overallOutcome(findings),
    findings,
  };
}

function evaluateCoveredKind(
  kind: TcmSafetyCheckKind,
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  switch (kind) {
    case "TCM_CATALOG":
      return evaluateTcmCatalog(input, pack);
    case "TCM_EIGHTEEN_INCOMPATIBLES":
      return evaluateEighteenIncompatibles(input, pack);
    case "TCM_NINETEEN_FEARS":
      return evaluateNineteenFears(input, pack);
    case "TCM_PREGNANCY_FORBIDDEN":
      return evaluateTcmPregnancy(input, pack);
    case "TCM_TOXIC_HERB":
      return evaluateToxicHerb(input, pack);
    case "TCM_DOSE_RANGE":
      return evaluateTcmDoseRange(input, pack);
    case "TCM_DUPLICATE_HERB":
      return evaluateDuplicateHerb(input);
    case "TCM_PROFESSIONAL_AUTHORITY":
      return evaluateTcmAuthority(input);
  }
}

function evaluateTcmCatalog(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  if (pack.coreHerbCodes.length === 0) {
    return [
      finding({
        checkKind: "TCM_CATALOG",
        outcome: "ABSTAIN",
        code: "TCM_CATALOG_EMPTY",
        message: "规则包声明覆盖目录，但核心中药目录为空，不能视为已通过。",
      }),
    ];
  }

  const allowed = new Set(pack.coreHerbCodes);
  const uncovered = input.herbs.filter((herb) => !allowed.has(herb.herbCode));
  if (uncovered.length > 0) {
    return uncovered.map((herb) =>
      finding({
        checkKind: "TCM_CATALOG",
        outcome: "ABSTAIN",
        code: "TCM_HERB_NOT_COVERED",
        message: `中药「${herb.herbName}」暂未纳入核心安全规则库，请核对药典或教材。签署不代表安全通过。`,
        herbCodes: [herb.herbCode],
        lineIds: [herb.lineId],
      }),
    );
  }

  return [
    finding({
      checkKind: "TCM_CATALOG",
      outcome: "PASS",
      code: "TCM_CATALOG_COVERED",
      message: "候选中药均在核心安全规则目录内。",
    }),
  ];
}

function evaluateEighteenIncompatibles(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const present = new Map(
    input.herbs.map((herb) => [
      canonicalHerbCode(herb.herbCode, pack),
      herb,
    ]),
  );
  const blocked: TcmSafetyFinding[] = [];
  const seen = new Set<string>();

  for (const rule of pack.eighteenIncompatibleRules) {
    const codeA = canonicalHerbCode(rule.herbCodeA, pack);
    const codeB = canonicalHerbCode(rule.herbCodeB, pack);
    const key = pairKey(codeA, codeB);
    if (seen.has(key)) continue;
    if (present.has(codeA) && present.has(codeB)) {
      seen.add(key);
      blocked.push(
        finding({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          outcome: "BLOCK",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
          message: `十八反配伍禁忌：${rule.nameA}反${rule.nameB}（${rule.group}）。`,
          herbCodes: [rule.herbCodeA, rule.herbCodeB],
          lineIds: input.herbs
            .filter(
              (herb) =>
                canonicalHerbCode(herb.herbCode, pack) === codeA ||
                canonicalHerbCode(herb.herbCode, pack) === codeB,
            )
            .map((herb) => herb.lineId),
        }),
      );
    }
  }

  if (blocked.length > 0) return blocked;
  return [
    finding({
      checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
      outcome: "PASS",
      code: "NO_EIGHTEEN_INCOMPATIBLE_MATCH",
      message: "未匹配十八反配伍禁忌。",
    }),
  ];
}

function evaluateNineteenFears(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const present = new Map(
    input.herbs.map((herb) => [
      canonicalHerbCode(herb.herbCode, pack),
      herb,
    ]),
  );
  const blocked: TcmSafetyFinding[] = [];
  const seen = new Set<string>();

  for (const rule of pack.nineteenFearRules) {
    const codeA = canonicalHerbCode(rule.herbCodeA, pack);
    const codeB = canonicalHerbCode(rule.herbCodeB, pack);
    const key = pairKey(codeA, codeB);
    if (seen.has(key)) continue;
    if (present.has(codeA) && present.has(codeB)) {
      seen.add(key);
      blocked.push(
        finding({
          checkKind: "TCM_NINETEEN_FEARS",
          outcome: "BLOCK",
          code: "NINETEEN_FEAR_MATCH",
          message: `十九畏配伍禁忌：${rule.nameA}畏${rule.nameB}。`,
          herbCodes: [rule.herbCodeA, rule.herbCodeB],
          lineIds: input.herbs
            .filter(
              (herb) =>
                canonicalHerbCode(herb.herbCode, pack) === codeA ||
                canonicalHerbCode(herb.herbCode, pack) === codeB,
            )
            .map((herb) => herb.lineId),
        }),
      );
    }
  }

  if (blocked.length > 0) return blocked;
  return [
    finding({
      checkKind: "TCM_NINETEEN_FEARS",
      outcome: "PASS",
      code: "NO_NINETEEN_FEAR_MATCH",
      message: "未匹配十九畏配伍禁忌。",
    }),
  ];
}

function pregnancyRuleForHerb(
  herbCode: string,
  pack: TcmSafetyRulePack,
) {
  const exact = pack.pregnancyForbiddenHerbs.find(
    (rule) => rule.herbCode === herbCode,
  );
  if (exact) return exact;
  const canonical = canonicalHerbCode(herbCode, pack);
  return pack.pregnancyForbiddenHerbs.find(
    (rule) => canonicalHerbCode(rule.herbCode, pack) === canonical,
  );
}

function evaluateTcmPregnancy(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const applicable: Array<{
    herb: TcmPrescriptionHerbLine;
    rule: TcmSafetyRulePack["pregnancyForbiddenHerbs"][number];
  }> = [];
  for (const herb of input.herbs) {
    const rule = pregnancyRuleForHerb(herb.herbCode, pack);
    if (rule) applicable.push({ herb, rule });
  }

  if (input.pregnancyLactation === "NOT_ESTABLISHED") {
    return [
      finding({
        checkKind: "TCM_PREGNANCY_FORBIDDEN",
        outcome: "ABSTAIN",
        code: "TCM_PREGNANCY_STATUS_NOT_ESTABLISHED",
        message: "妊娠/哺乳状态未建立，不能通过该项检查。",
        herbCodes: input.herbs.map((herb) => herb.herbCode),
      }),
    ];
  }

  if (
    input.pregnancyLactation !== "PREGNANT" &&
    input.pregnancyLactation !== "LACTATING"
  ) {
    return [
      finding({
        checkKind: "TCM_PREGNANCY_FORBIDDEN",
        outcome: "PASS",
        code: "TCM_PREGNANCY_NOT_APPLICABLE",
        message: "非妊娠/哺乳状态，妊娠禁忌中药检查不适用。",
      }),
    ];
  }

  const blocked: TcmSafetyFinding[] = [];
  for (const { herb, rule } of applicable) {
    blocked.push(
      finding({
        checkKind: "TCM_PREGNANCY_FORBIDDEN",
        outcome: "BLOCK",
        code:
          rule.level === "FORBIDDEN"
            ? "TCM_PREGNANCY_HERB_FORBIDDEN"
            : "TCM_PREGNANCY_HERB_CAUTION",
        message:
          rule.level === "FORBIDDEN"
            ? `妊娠/哺乳禁用中药：${rule.name}。`
            : `妊娠/哺乳慎用中药：${rule.name}，不得视为已通过。`,
        herbCodes: [herb.herbCode],
        lineIds: [herb.lineId],
      }),
    );
  }
  if (blocked.length > 0) return blocked;

  return [
    finding({
      checkKind: "TCM_PREGNANCY_FORBIDDEN",
      outcome: "ABSTAIN",
      code: "TCM_PREGNANCY_RULE_UNWRITTEN",
      message: "妊娠或哺乳场景未写入该中药规则，不能视为已通过。",
      herbCodes: input.herbs.map((herb) => herb.herbCode),
      lineIds: input.herbs.map((herb) => herb.lineId),
    }),
  ];
}

function toxicRuleForHerb(herbCode: string, pack: TcmSafetyRulePack) {
  const exact = pack.toxicHerbs.find((rule) => rule.herbCode === herbCode);
  if (exact) return exact;
  const canonical = canonicalHerbCode(herbCode, pack);
  return pack.toxicHerbs.find(
    (rule) => canonicalHerbCode(rule.herbCode, pack) === canonical,
  );
}

function evaluateToxicHerb(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const blocked: TcmSafetyFinding[] = [];

  for (const herb of input.herbs) {
    const rule = toxicRuleForHerb(herb.herbCode, pack);
    if (!rule) continue;

    if (herb.amountG === undefined) {
      blocked.push(
        finding({
          checkKind: "TCM_TOXIC_HERB",
          outcome: "BLOCK",
          code: "TCM_TOXIC_HERB_MISSING_DOSE",
          message: `毒性药材「${rule.name}」（${toxicityLabel(rule.toxicity)}）缺少用量，不能通过安全检查。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }

    if (Number(herb.amountG) > Number(rule.maxDoseG)) {
      blocked.push(
        finding({
          checkKind: "TCM_TOXIC_HERB",
          outcome: "BLOCK",
          code: "TCM_TOXIC_HERB_OVER_LIMIT",
          message: `毒性药材「${rule.name}」用量 ${herb.amountG}g 超出极量 ${rule.maxDoseG}g。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
    }
  }

  if (blocked.length > 0) return blocked;
  return [
    finding({
      checkKind: "TCM_TOXIC_HERB",
      outcome: "PASS",
      code: "TCM_TOXIC_HERB_CLEAR",
      message: "毒性药材检查已覆盖且未触发限制。",
    }),
  ];
}

function doseRuleForHerb(herbCode: string, pack: TcmSafetyRulePack) {
  const exact = pack.herbDoseRanges.find((rule) => rule.herbCode === herbCode);
  if (exact) return exact;
  const canonical = canonicalHerbCode(herbCode, pack);
  return pack.herbDoseRanges.find(
    (rule) => canonicalHerbCode(rule.herbCode, pack) === canonical,
  );
}

function evaluateTcmDoseRange(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const findings: TcmSafetyFinding[] = [];

  for (const herb of input.herbs) {
    if (herb.amountG === undefined) {
      findings.push(
        finding({
          checkKind: "TCM_DOSE_RANGE",
          outcome: "BLOCK",
          code: "TCM_MISSING_DOSE",
          message: "候选中药行缺少用量，不能通过剂量检查。",
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }

    const rule = doseRuleForHerb(herb.herbCode, pack);
    if (!rule) continue;

    const amount = Number(herb.amountG);
    const belowMin =
      rule.minDoseG !== undefined && amount < Number(rule.minDoseG);
    if (belowMin || amount > Number(rule.maxDoseG)) {
      findings.push(
        finding({
          checkKind: "TCM_DOSE_RANGE",
          outcome: "BLOCK",
          code: "TCM_DOSE_OUT_OF_RANGE",
          message: `中药「${herb.herbName}」用量 ${herb.amountG}g 超出常用范围${rule.minDoseG !== undefined ? ` ${rule.minDoseG}-` : " ≤"}${rule.maxDoseG}g。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
    }
  }

  if (findings.length > 0) return findings;
  return [
    finding({
      checkKind: "TCM_DOSE_RANGE",
      outcome: "PASS",
      code: "TCM_DOSE_WITHIN_RANGE",
      message: "中药剂量在已覆盖规则范围内，或该药品无剂量上下限。",
    }),
  ];
}

function evaluateDuplicateHerb(
  input: TcmPrescriptionSafetyInput,
): TcmSafetyFinding[] {
  const counts = new Map<string, { name: string; lineIds: string[] }>();

  for (const herb of input.herbs) {
    const existing = counts.get(herb.herbCode);
    if (existing) {
      existing.lineIds.push(herb.lineId);
    } else {
      counts.set(herb.herbCode, {
        name: herb.herbName,
        lineIds: [herb.lineId],
      });
    }
  }

  const duplicates: TcmSafetyFinding[] = [];
  for (const [herbCode, value] of counts) {
    if (value.lineIds.length > 1) {
      duplicates.push(
        finding({
          checkKind: "TCM_DUPLICATE_HERB",
          outcome: "BLOCK",
          code: "TCM_DUPLICATE_HERB_IN_PRESCRIPTION",
          message: `同一处方中重复出现「${value.name}」${value.lineIds.length}次。`,
          herbCodes: [herbCode],
          lineIds: value.lineIds,
        }),
      );
    }
  }

  if (duplicates.length > 0) return duplicates;
  return [
    finding({
      checkKind: "TCM_DUPLICATE_HERB",
      outcome: "PASS",
      code: "TCM_NO_DUPLICATE_HERB",
      message: "未发现重复中药。",
    }),
  ];
}

function evaluateTcmAuthority(
  input: TcmPrescriptionSafetyInput,
): TcmSafetyFinding[] {
  if (input.actorQualification !== "PHYSICIAN") {
    return [
      finding({
        checkKind: "TCM_PROFESSIONAL_AUTHORITY",
        outcome: "BLOCK",
        code: "TCM_PHYSICIAN_REQUIRED",
        message:
          "中药处方安全评估与后续签方需要医师资格，护士或非临床人员不得通过。",
      }),
    ];
  }
  return [
    finding({
      checkKind: "TCM_PROFESSIONAL_AUTHORITY",
      outcome: "PASS",
      code: "TCM_PHYSICIAN_QUALIFIED",
      message: "当前主体具备医师资格。",
    }),
  ];
}
