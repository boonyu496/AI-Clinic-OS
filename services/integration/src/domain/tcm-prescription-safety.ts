import { z } from "zod";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import { decimalAmountSchema } from "./drug-dose.js";
import { tcmProcessingCodes } from "./tcm-processing.js";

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

export class TcmSafetyRulePackIntegrityError extends Error {
  readonly code = "TCM_SAFETY_RULE_PACK_INTEGRITY_FAILED" as const;

  constructor(message: string) {
    super(message);
    this.name = "TcmSafetyRulePackIntegrityError";
  }
}

export const tcmSafetyCheckKinds = [
  "TCM_CATALOG",
  "TCM_EIGHTEEN_INCOMPATIBLES",
  "TCM_NINETEEN_FEARS",
  "TCM_PREGNANCY_FORBIDDEN",
  "TCM_TOXIC_HERB",
  "TCM_DOSE_RANGE",
  "TCM_DUPLICATE_HERB",
  "TCM_PROCESSING",
  "TCM_PROFESSIONAL_AUTHORITY",
] as const;

export type TcmSafetyCheckKind = (typeof tcmSafetyCheckKinds)[number];

export const tcmHerbFamilyApplicabilityStates = [
  "RULE",
  "NOT_APPLICABLE",
  "UNWRITTEN",
] as const;

export type TcmHerbFamilyApplicabilityState =
  (typeof tcmHerbFamilyApplicabilityStates)[number];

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
  TCM_PROCESSING: z.enum(["COVERED", "NOT_COVERED"]),
  TCM_PROFESSIONAL_AUTHORITY: z.enum(["COVERED", "NOT_COVERED"]),
});

const aliasMemberSchema = z.object({
  herbCode: herbCodeSchema,
  name: z.string().min(1),
});

const identityGroupSchema = z.object({
  canonicalCode: herbCodeSchema,
  canonicalName: z.string().min(1),
  aliases: z.array(aliasMemberSchema),
});

const herbDoseRangeSchema = z
  .object({
    herbCode: herbCodeSchema,
    minDoseG: decimalAmountSchema.optional(),
    maxDoseG: decimalAmountSchema,
    unit: z.literal("g"),
  })
  .refine(
    (rule) =>
      rule.minDoseG === undefined ||
      Number(rule.minDoseG) <= Number(rule.maxDoseG),
    "中药剂量规则下限不得大于上限。",
  );

export const tcmSafetyRulePackSchema = z.object({
  rulePackId: z.string().min(1).max(128),
  rulePackVersion: z.string().min(1).max(64),
  license: z.enum(["FIRST_PARTY_CLINIC_AUTHORED", "SYNTHETIC_TEST_ONLY"]),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  coverage: tcmCoverageSchema,
  coreHerbCodes: z.array(herbCodeSchema),
  sameSubstanceAliasGroups: z.array(identityGroupSchema),
  incompatibilityIdentityGroups: z.array(identityGroupSchema),
  herbFamilyApplicability: z.array(
    z.object({
      herbCode: herbCodeSchema,
      TCM_DOSE_RANGE: z.enum(tcmHerbFamilyApplicabilityStates),
      TCM_TOXIC_HERB: z.enum(tcmHerbFamilyApplicabilityStates),
      TCM_PREGNANCY_FORBIDDEN: z.enum(tcmHerbFamilyApplicabilityStates),
      TCM_PROCESSING: z.enum(tcmHerbFamilyApplicabilityStates),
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
      maxDoseG: decimalAmountSchema,
    }),
  ),
  herbDoseRanges: z.array(herbDoseRangeSchema),
  processingCatalogVersion: z.string().min(1).max(64),
  processingRules: z.array(
    z.object({
      herbCode: herbCodeSchema,
      allowedCodes: z.array(z.enum(tcmProcessingCodes)).min(1),
    }),
  ),
});

export type TcmSafetyRulePack = z.infer<typeof tcmSafetyRulePackSchema>;

export const tcmPrescriptionHerbLineSchema = z.object({
  lineId: z.string().min(1).max(128),
  herbCode: herbCodeSchema,
  herbName: z.string().min(1),
  amountG: decimalAmountSchema.optional(),
  processingCode: z.enum(tcmProcessingCodes),
  processingSourceVersion: z.string().min(1).max(64),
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

const PER_HERB_FAMILIES = [
  "TCM_DOSE_RANGE",
  "TCM_TOXIC_HERB",
  "TCM_PREGNANCY_FORBIDDEN",
  "TCM_PROCESSING",
] as const;

type PerHerbFamily = (typeof PER_HERB_FAMILIES)[number];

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

function overallOutcome(findings: TcmSafetyFinding[]): TcmSafetyOverallOutcome {
  if (findings.some((item) => item.outcome === "BLOCK")) return "BLOCKED";
  if (findings.some((item) => item.outcome === "ABSTAIN")) return "ABSTAINED";
  return "PASS";
}

function pairKey(left: string, right: string): string {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

function resolveGroupCanonical(
  herbCode: string,
  groups: TcmSafetyRulePack["sameSubstanceAliasGroups"],
): string {
  for (const group of groups) {
    if (group.canonicalCode === herbCode) return group.canonicalCode;
    if (group.aliases.some((alias) => alias.herbCode === herbCode)) {
      return group.canonicalCode;
    }
  }
  return herbCode;
}

function sameSubstanceCode(herbCode: string, pack: TcmSafetyRulePack): string {
  return resolveGroupCanonical(herbCode, pack.sameSubstanceAliasGroups);
}

function incompatibilityCode(
  herbCode: string,
  pack: TcmSafetyRulePack,
): string {
  return resolveGroupCanonical(herbCode, pack.incompatibilityIdentityGroups);
}

function applicabilityFor(herbCode: string, pack: TcmSafetyRulePack) {
  const exact = pack.herbFamilyApplicability.find(
    (row) => row.herbCode === herbCode,
  );
  if (exact) return exact;
  const canonical = sameSubstanceCode(herbCode, pack);
  return pack.herbFamilyApplicability.find((row) => row.herbCode === canonical);
}

function toxicityLabel(
  toxicity: TcmSafetyRulePack["toxicHerbs"][number]["toxicity"],
): string {
  if (toxicity === "GREATLY_TOXIC") return "大毒";
  if (toxicity === "TOXIC") return "有毒";
  return "小毒";
}

function packPayloadForHash(
  pack: TcmSafetyRulePack,
): Omit<TcmSafetyRulePack, "contentHash"> {
  return Object.fromEntries(
    Object.entries(pack).filter(([key]) => key !== "contentHash"),
  ) as Omit<TcmSafetyRulePack, "contentHash">;
}

function assertUniqueCodes(codes: string[], label: string): void {
  if (new Set(codes).size !== codes.length) {
    throw new TcmSafetyRulePackIntegrityError(
      `${label} 含重复编码，规则包已拒绝。`,
    );
  }
}

function assertCoveredFamilyHasRules(
  pack: TcmSafetyRulePack,
  kind: TcmSafetyCheckKind,
  rules: unknown[],
  label: string,
): void {
  if (pack.coverage[kind] === "COVERED" && rules.length === 0) {
    throw new TcmSafetyRulePackIntegrityError(
      `规则包声明覆盖${label}，但规则内容为空，已失败关闭。`,
    );
  }
}

function ruleExists(
  herbCode: string,
  codes: string[],
  pack: TcmSafetyRulePack,
): boolean {
  const identity = sameSubstanceCode(herbCode, pack);
  return codes.some(
    (code) => code === herbCode || sameSubstanceCode(code, pack) === identity,
  );
}

function assertApplicabilityConsistency(pack: TcmSafetyRulePack): void {
  const applicabilityCodes = pack.herbFamilyApplicability.map(
    (row) => row.herbCode,
  );
  assertUniqueCodes(applicabilityCodes, "herbFamilyApplicability");
  const core = new Set(pack.coreHerbCodes);
  for (const code of pack.coreHerbCodes) {
    if (!applicabilityCodes.includes(code)) {
      throw new TcmSafetyRulePackIntegrityError(
        `核心目录中药「${code}」缺少逐族适用性声明，已失败关闭。`,
      );
    }
  }
  for (const row of pack.herbFamilyApplicability) {
    if (!core.has(row.herbCode)) {
      throw new TcmSafetyRulePackIntegrityError(
        `适用性声明含目录外中药「${row.herbCode}」，已失败关闭。`,
      );
    }
  }

  const doseCodes = pack.herbDoseRanges.map((rule) => rule.herbCode);
  const toxicCodes = pack.toxicHerbs.map((rule) => rule.herbCode);
  const pregnancyCodes = pack.pregnancyForbiddenHerbs.map(
    (rule) => rule.herbCode,
  );
  const processingCodes = pack.processingRules.map((rule) => rule.herbCode);
  assertUniqueCodes(doseCodes, "herbDoseRanges");
  assertUniqueCodes(toxicCodes, "toxicHerbs");
  assertUniqueCodes(pregnancyCodes, "pregnancyForbiddenHerbs");
  assertUniqueCodes(processingCodes, "processingRules");

  const familyRules: Record<PerHerbFamily, string[]> = {
    TCM_DOSE_RANGE: doseCodes,
    TCM_TOXIC_HERB: toxicCodes,
    TCM_PREGNANCY_FORBIDDEN: pregnancyCodes,
    TCM_PROCESSING: processingCodes,
  };

  for (const row of pack.herbFamilyApplicability) {
    for (const family of PER_HERB_FAMILIES) {
      const exists = ruleExists(row.herbCode, familyRules[family], pack);
      if (row[family] === "RULE" && !exists) {
        throw new TcmSafetyRulePackIntegrityError(
          `中药「${row.herbCode}」声明 ${family} 为 RULE，但未写入对应规则。`,
        );
      }
      if (row[family] !== "RULE" && exists) {
        throw new TcmSafetyRulePackIntegrityError(
          `中药「${row.herbCode}」的 ${family} 适用性与已写入规则冲突。`,
        );
      }
    }
  }

  for (const group of pack.sameSubstanceAliasGroups) {
    const members = [
      group.canonicalCode,
      ...group.aliases.map((item) => item.herbCode),
    ];
    const rows = members.map((code) =>
      pack.herbFamilyApplicability.find((row) => row.herbCode === code),
    );
    if (rows.some((row) => row === undefined)) continue;
    const first = rows[0];
    if (first === undefined) continue;
    for (const row of rows.slice(1)) {
      if (row === undefined) continue;
      for (const family of PER_HERB_FAMILIES) {
        if (row[family] !== first[family]) {
          throw new TcmSafetyRulePackIntegrityError(
            `同物异名组「${group.canonicalCode}」的 ${family} 适用性不一致。`,
          );
        }
      }
    }
  }
}

export function parseValidatedTcmSafetyRulePack(
  raw: unknown,
): TcmSafetyRulePack {
  const parsed = tcmSafetyRulePackSchema.parse(raw);
  const recomputed = hashCanonicalJson(packPayloadForHash(parsed));
  if (recomputed !== parsed.contentHash) {
    throw new TcmSafetyRulePackIntegrityError(
      "中药安全规则包内容哈希与正文不一致，已拒绝加载。",
    );
  }

  assertUniqueCodes(parsed.coreHerbCodes, "coreHerbCodes");
  assertCoveredFamilyHasRules(
    parsed,
    "TCM_CATALOG",
    parsed.coreHerbCodes,
    "核心目录",
  );
  assertCoveredFamilyHasRules(
    parsed,
    "TCM_EIGHTEEN_INCOMPATIBLES",
    parsed.eighteenIncompatibleRules,
    "十八反",
  );
  assertCoveredFamilyHasRules(
    parsed,
    "TCM_NINETEEN_FEARS",
    parsed.nineteenFearRules,
    "十九畏",
  );
  assertCoveredFamilyHasRules(
    parsed,
    "TCM_PREGNANCY_FORBIDDEN",
    parsed.pregnancyForbiddenHerbs,
    "妊娠禁忌",
  );
  assertCoveredFamilyHasRules(
    parsed,
    "TCM_TOXIC_HERB",
    parsed.toxicHerbs,
    "毒性药材",
  );
  assertCoveredFamilyHasRules(
    parsed,
    "TCM_DOSE_RANGE",
    parsed.herbDoseRanges,
    "剂量范围",
  );
  assertCoveredFamilyHasRules(
    parsed,
    "TCM_PROCESSING",
    parsed.processingRules,
    "炮制",
  );
  assertApplicabilityConsistency(parsed);
  return parsed;
}

export function evaluateTcmPrescriptionSafety(
  rawInput: unknown,
  rawPack: unknown,
): TcmPrescriptionSafetyEvaluation {
  const input = tcmPrescriptionSafetyInputSchema.parse(rawInput);
  const pack = parseValidatedTcmSafetyRulePack(rawPack);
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
      return evaluateDuplicateHerb(input, pack);
    case "TCM_PROCESSING":
      return evaluateTcmProcessing(input, pack);
    case "TCM_PROFESSIONAL_AUTHORITY":
      return evaluateTcmAuthority(input);
  }
}

function evaluateTcmCatalog(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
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
    input.herbs.map((herb) => [incompatibilityCode(herb.herbCode, pack), herb]),
  );
  const blocked: TcmSafetyFinding[] = [];
  const seen = new Set<string>();

  for (const rule of pack.eighteenIncompatibleRules) {
    const codeA = incompatibilityCode(rule.herbCodeA, pack);
    const codeB = incompatibilityCode(rule.herbCodeB, pack);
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
                incompatibilityCode(herb.herbCode, pack) === codeA ||
                incompatibilityCode(herb.herbCode, pack) === codeB,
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
    input.herbs.map((herb) => [incompatibilityCode(herb.herbCode, pack), herb]),
  );
  const blocked: TcmSafetyFinding[] = [];
  const seen = new Set<string>();

  for (const rule of pack.nineteenFearRules) {
    const codeA = incompatibilityCode(rule.herbCodeA, pack);
    const codeB = incompatibilityCode(rule.herbCodeB, pack);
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
                incompatibilityCode(herb.herbCode, pack) === codeA ||
                incompatibilityCode(herb.herbCode, pack) === codeB,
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

function pregnancyRuleForHerb(herbCode: string, pack: TcmSafetyRulePack) {
  const identity = sameSubstanceCode(herbCode, pack);
  return pack.pregnancyForbiddenHerbs.find(
    (rule) =>
      rule.herbCode === herbCode ||
      sameSubstanceCode(rule.herbCode, pack) === identity,
  );
}

function evaluateTcmPregnancy(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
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

  const findings: TcmSafetyFinding[] = [];
  for (const herb of input.herbs) {
    const applicability =
      applicabilityFor(herb.herbCode, pack)?.TCM_PREGNANCY_FORBIDDEN ??
      "UNWRITTEN";
    if (applicability === "NOT_APPLICABLE") continue;
    const rule = pregnancyRuleForHerb(herb.herbCode, pack);
    if (applicability === "UNWRITTEN" || !rule) {
      findings.push(
        finding({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          outcome: "ABSTAIN",
          code: "TCM_PREGNANCY_RULE_UNWRITTEN",
          message: "妊娠或哺乳场景未写入该中药规则，不能视为已通过。",
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }
    findings.push(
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
  if (findings.length > 0) return findings;

  return [
    finding({
      checkKind: "TCM_PREGNANCY_FORBIDDEN",
      outcome: "PASS",
      code: "TCM_PREGNANCY_NO_RESTRICTED_HERB",
      message: "妊娠/哺乳场景下未触发已写入的禁忌或慎用中药。",
    }),
  ];
}

function toxicRuleForHerb(herbCode: string, pack: TcmSafetyRulePack) {
  const identity = sameSubstanceCode(herbCode, pack);
  return pack.toxicHerbs.find(
    (rule) =>
      rule.herbCode === herbCode ||
      sameSubstanceCode(rule.herbCode, pack) === identity,
  );
}

function evaluateToxicHerb(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const findings: TcmSafetyFinding[] = [];

  for (const herb of input.herbs) {
    const applicability =
      applicabilityFor(herb.herbCode, pack)?.TCM_TOXIC_HERB ?? "UNWRITTEN";
    if (applicability === "NOT_APPLICABLE") continue;
    const rule = toxicRuleForHerb(herb.herbCode, pack);
    if (applicability === "UNWRITTEN" || !rule) {
      findings.push(
        finding({
          checkKind: "TCM_TOXIC_HERB",
          outcome: "ABSTAIN",
          code: "TCM_TOXICITY_UNWRITTEN",
          message: `中药「${herb.herbName}」未写入毒性分类，不能视为已通过。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }

    if (herb.amountG === undefined) {
      findings.push(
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
      findings.push(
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

  if (findings.length > 0) return findings;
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
  const identity = sameSubstanceCode(herbCode, pack);
  return pack.herbDoseRanges.find(
    (rule) =>
      rule.herbCode === herbCode ||
      sameSubstanceCode(rule.herbCode, pack) === identity,
  );
}

function evaluateTcmDoseRange(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const findings: TcmSafetyFinding[] = [];
  const totals = new Map<
    string,
    { amount: number; herbCodes: string[]; lineIds: string[]; name: string }
  >();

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

    const applicability =
      applicabilityFor(herb.herbCode, pack)?.TCM_DOSE_RANGE ?? "UNWRITTEN";
    if (applicability === "NOT_APPLICABLE") continue;
    if (applicability === "UNWRITTEN") {
      findings.push(
        finding({
          checkKind: "TCM_DOSE_RANGE",
          outcome: "ABSTAIN",
          code: "TCM_DOSE_RULE_UNWRITTEN",
          message: `中药「${herb.herbName}」未写入剂量规则，不能视为已通过。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }

    const identity = sameSubstanceCode(herb.herbCode, pack);
    const existing = totals.get(identity);
    if (existing) {
      existing.amount += Number(herb.amountG);
      existing.herbCodes.push(herb.herbCode);
      existing.lineIds.push(herb.lineId);
    } else {
      totals.set(identity, {
        amount: Number(herb.amountG),
        herbCodes: [herb.herbCode],
        lineIds: [herb.lineId],
        name: herb.herbName,
      });
    }
  }

  for (const [identity, total] of totals) {
    const rule = doseRuleForHerb(identity, pack);
    if (!rule) {
      findings.push(
        finding({
          checkKind: "TCM_DOSE_RANGE",
          outcome: "ABSTAIN",
          code: "TCM_DOSE_RULE_UNWRITTEN",
          message: `中药「${total.name}」未写入剂量规则，不能视为已通过。`,
          herbCodes: total.herbCodes,
          lineIds: total.lineIds,
        }),
      );
      continue;
    }
    const belowMin =
      rule.minDoseG !== undefined && total.amount < Number(rule.minDoseG);
    if (belowMin || total.amount > Number(rule.maxDoseG)) {
      findings.push(
        finding({
          checkKind: "TCM_DOSE_RANGE",
          outcome: "BLOCK",
          code: "TCM_DOSE_OUT_OF_RANGE",
          message: `中药「${total.name}」用量 ${total.amount}g 超出常用范围${rule.minDoseG !== undefined ? ` ${rule.minDoseG}-` : " ≤"}${rule.maxDoseG}g。`,
          herbCodes: total.herbCodes,
          lineIds: total.lineIds,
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
      message: "中药剂量在已写入规则范围内。",
    }),
  ];
}

function evaluateDuplicateHerb(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const counts = new Map<
    string,
    { name: string; herbCodes: string[]; lineIds: string[] }
  >();

  for (const herb of input.herbs) {
    const identity = sameSubstanceCode(herb.herbCode, pack);
    const existing = counts.get(identity);
    if (existing) {
      existing.lineIds.push(herb.lineId);
      existing.herbCodes.push(herb.herbCode);
    } else {
      counts.set(identity, {
        name: herb.herbName,
        herbCodes: [herb.herbCode],
        lineIds: [herb.lineId],
      });
    }
  }

  const duplicates: TcmSafetyFinding[] = [];
  for (const [identity, value] of counts) {
    if (value.lineIds.length > 1) {
      duplicates.push(
        finding({
          checkKind: "TCM_DUPLICATE_HERB",
          outcome: "BLOCK",
          code: "TCM_DUPLICATE_HERB_IN_PRESCRIPTION",
          message: `同一处方中同物异名或重复出现「${value.name}」${value.lineIds.length}次。`,
          herbCodes: [...new Set([identity, ...value.herbCodes])],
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
      message: "未发现同物异名或重复中药。",
    }),
  ];
}

function processingRuleForHerb(
  herbCode: string,
  pack: TcmSafetyRulePack,
): TcmSafetyRulePack["processingRules"][number] | undefined {
  const identity = sameSubstanceCode(herbCode, pack);
  return pack.processingRules.find(
    (rule) =>
      rule.herbCode === herbCode ||
      sameSubstanceCode(rule.herbCode, pack) === identity,
  );
}

function evaluateTcmProcessing(
  input: TcmPrescriptionSafetyInput,
  pack: TcmSafetyRulePack,
): TcmSafetyFinding[] {
  const findings: TcmSafetyFinding[] = [];

  for (const herb of input.herbs) {
    if (herb.processingSourceVersion !== pack.processingCatalogVersion) {
      findings.push(
        finding({
          checkKind: "TCM_PROCESSING",
          outcome: "ABSTAIN",
          code: "TCM_PROCESSING_SOURCE_VERSION_MISMATCH",
          message: `中药「${herb.herbName}」炮制来源版本与规则包不一致，不能视为已通过。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }

    const applicability =
      applicabilityFor(herb.herbCode, pack)?.TCM_PROCESSING ?? "UNWRITTEN";
    if (applicability === "NOT_APPLICABLE") {
      findings.push(
        finding({
          checkKind: "TCM_PROCESSING",
          outcome: "ABSTAIN",
          code: "TCM_PROCESSING_NOT_APPLICABLE",
          message: `中药「${herb.herbName}」当前炮制检查不适用，不能视为已通过。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }

    const rule = processingRuleForHerb(herb.herbCode, pack);
    if (applicability === "UNWRITTEN" || !rule) {
      findings.push(
        finding({
          checkKind: "TCM_PROCESSING",
          outcome: "ABSTAIN",
          code: "TCM_PROCESSING_UNWRITTEN",
          message: `中药「${herb.herbName}」未写入炮制规则，不能视为已通过。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
      continue;
    }

    if (!rule.allowedCodes.includes(herb.processingCode)) {
      findings.push(
        finding({
          checkKind: "TCM_PROCESSING",
          outcome: "ABSTAIN",
          code: "TCM_PROCESSING_NOT_COVERED",
          message: `中药「${herb.herbName}」的炮制「${herb.processingCode}」未被规则覆盖，不能视为已通过。`,
          herbCodes: [herb.herbCode],
          lineIds: [herb.lineId],
        }),
      );
    }
  }

  if (findings.length > 0) return findings;
  return [
    finding({
      checkKind: "TCM_PROCESSING",
      outcome: "PASS",
      code: "TCM_PROCESSING_COVERED",
      message: "炮制身份已按受控目录与规则包来源版本核对。",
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
