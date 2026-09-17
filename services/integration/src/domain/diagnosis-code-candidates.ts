import { z } from "zod";
import {
  diagnosisCodeCatalogCopy,
  type DiagnosisCodeItem,
  rankDiagnosisCodeMatches,
} from "./diagnosis-code-catalog.js";
import { isConfirmedVitalSignFact } from "./clinical-history.js";
import type { VitalSignDto } from "./clinical-records.js";

export const diagnosisCandidatePromptVersion = "diagnosis-code-candidate-v1";
export const diagnosisCandidateMaxItems = 4;

export const diagnosisCandidateCopy = {
  emptyNote:
    "病历事实不足，无法给出编码候选。请补充主诉或查体后重试，或直接检索编码。",
  catalogUnavailable: diagnosisCodeCatalogCopy.notConfigured,
  generatorUnavailable: "编码候选暂时不可用。可继续检索或手写诊断并签署。",
  ready:
    "根据当前主诉/查体的编码候选。点选只填入检索，须医生签署后才写入病历。",
  unbound: "目录无精确编码，请检索或手写。",
  redFlag: "病历中有急症提示，编码候选不能排除急症。",
  allDropped:
    "模型依据无法回指当前主诉/查体原文，未展示编码候选。请直接检索或手写。",
} as const;

export const diagnosisCandidateOutcomes = [
  "READY",
  "ABSTAINED",
  "UNAVAILABLE",
] as const;

export type DiagnosisCandidateOutcome =
  (typeof diagnosisCandidateOutcomes)[number];

const PLACEHOLDER_TEXTS = new Set(["未提供", "未提及", "无相关信息"]);

const CODE_LIKE_NAME = /^[A-Za-z][A-Za-z0-9.xX+*/]{0,62}$/u;

const RED_FLAG_PHRASES = [
  "胸痛",
  "呼吸困难",
  "气促",
  "喘不过气",
  "咯血",
  "意识不清",
  "意识改变",
  "昏迷",
  "抽搐",
  "呕血",
  "黑便",
  "颈项强直",
  "剧烈头痛",
] as const;

export const diagnosisCandidateInputSchema = z.strictObject({
  subjective: z.string().max(8_000).optional().default(""),
  objective: z.string().max(8_000).optional().default(""),
});

export type DiagnosisCandidateInput = z.infer<
  typeof diagnosisCandidateInputSchema
>;

export const llmDiagnosisImpressionSchema = z.strictObject({
  impressions: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(80),
        evidenceQuote: z.string().trim().min(1).max(240),
        field: z.enum(["subjective", "objective"]),
      }),
    )
    .max(8),
  missingFacts: z.array(z.string().trim().min(1).max(120)).max(8).optional(),
});

export type LlmDiagnosisImpressionPayload = z.infer<
  typeof llmDiagnosisImpressionSchema
>;

export interface SanitizedDiagnosisImpression {
  name: string;
  evidenceQuote: string;
  evidenceField: "subjective" | "objective";
}

export interface BoundDiagnosisCandidate extends SanitizedDiagnosisImpression {
  catalogBound: boolean;
  code?: string;
  display?: string;
  unboundReason?: string;
}

const PROHIBITED_IMPRESSION =
  /处方|用药|剂量|治疗方案|建议用药|risk score|prescribe/iu;

export function usableClinicalText(text: string | undefined): string {
  const trimmed = text?.replace(/\s+/gu, " ").trim() ?? "";
  if (!trimmed) return "";
  const normalized = trimmed.replace(/[。．.]+$/u, "");
  return PLACEHOLDER_TEXTS.has(normalized) ? "" : trimmed;
}

export function hasUsableDiagnosisNote(
  subjective?: string,
  objective?: string,
): boolean {
  return Boolean(
    usableClinicalText(subjective) || usableClinicalText(objective),
  );
}

export function detectDiagnosisRedFlags(text: string): string[] {
  return RED_FLAG_PHRASES.filter((phrase) => text.includes(phrase));
}

export function isEvidenceSubstring(source: string, quote: string): boolean {
  const needle = quote.trim();
  return needle.length > 0 && source.includes(needle);
}

export function sanitizeLlmImpressions(input: {
  payload: LlmDiagnosisImpressionPayload;
  subjective: string;
  objective: string;
}): SanitizedDiagnosisImpression[] {
  const seen = new Set<string>();
  const accepted: SanitizedDiagnosisImpression[] = [];
  for (const impression of input.payload.impressions) {
    if (PROHIBITED_IMPRESSION.test(impression.name)) continue;
    if (CODE_LIKE_NAME.test(impression.name)) continue;
    const source =
      impression.field === "subjective" ? input.subjective : input.objective;
    if (!isEvidenceSubstring(source, impression.evidenceQuote)) continue;
    const name = impression.name.replace(/\s+/gu, " ").trim();
    if (seen.has(name)) continue;
    seen.add(name);
    accepted.push({
      name,
      evidenceQuote: impression.evidenceQuote.trim(),
      evidenceField: impression.field,
    });
    if (accepted.length >= diagnosisCandidateMaxItems) break;
  }
  return accepted;
}

export function bindImpressionToCatalog(
  name: string,
  items: readonly DiagnosisCodeItem[],
): Pick<
  BoundDiagnosisCandidate,
  "catalogBound" | "code" | "display" | "unboundReason"
> {
  const ranked = rankDiagnosisCodeMatches(items, name, 3);
  const hit = ranked[0];
  if (!hit) {
    return {
      catalogBound: false,
      unboundReason: diagnosisCandidateCopy.unbound,
    };
  }
  return {
    catalogBound: true,
    code: hit.code,
    display: hit.display,
  };
}

export function ageYearsFromBirthDate(
  birthDate: string | undefined,
  now: Date,
): number | undefined {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/u.test(birthDate)) return undefined;
  const [year, month, day] = birthDate.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  let age = now.getUTCFullYear() - year;
  const monthDelta = now.getUTCMonth() + 1 - month;
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  return age >= 0 && age < 130 ? age : undefined;
}

export function summarizeConfirmedVitals(
  items: readonly VitalSignDto[],
): Array<{ code: string; value: number; unit?: string }> {
  return items.filter(isConfirmedVitalSignFact).flatMap((item) => {
    if (typeof item.value === "number") {
      return [
        {
          code: item.code,
          value: item.value,
          ...(item.unit ? { unit: item.unit } : {}),
        },
      ];
    }
    return (item.components ?? []).map((component) => ({
      code: component.code,
      value: component.value,
      unit: component.unit,
    }));
  });
}

export function publicDiagnosisCandidateItem(
  item: BoundDiagnosisCandidate,
  index: number,
  catalog?: { codingSystem: string; codingVersion: string },
): {
  id: string;
  name: string;
  evidenceQuote: string;
  evidenceField: "subjective" | "objective";
  catalogBound: boolean;
  code?: string;
  display?: string;
  system?: string;
  version?: string;
  unboundReason?: string;
} {
  return {
    id: String(index),
    name: item.name,
    evidenceQuote: item.evidenceQuote,
    evidenceField: item.evidenceField,
    catalogBound: item.catalogBound,
    ...(item.code ? { code: item.code } : {}),
    ...(item.display ? { display: item.display } : {}),
    ...(item.catalogBound && catalog
      ? { system: catalog.codingSystem, version: catalog.codingVersion }
      : {}),
    ...(item.unboundReason ? { unboundReason: item.unboundReason } : {}),
  };
}
