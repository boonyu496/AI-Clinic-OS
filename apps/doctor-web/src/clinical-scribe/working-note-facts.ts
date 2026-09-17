import type { ClinicalScribeNoteDraft } from "../api/clinic-api";

export interface ScribeWorkingNoteFacts {
  sourceSessionId?: string;
  subjective?: string;
  objective?: string;
}

const SUBJECTIVE_FIELDS = new Set<string>([
  "CHIEF_COMPLAINT",
  "HISTORY_OF_PRESENT_ILLNESS",
  "PAST_MEDICAL_HISTORY",
  "ALLERGY",
  "MEDICATION_HISTORY",
]);

const PLACEHOLDER_SCRIBE_TEXTS = new Set(["未提供", "未提及", "无相关信息"]);

export function scribeFieldLabel(field: string): string {
  return (
    (
      {
        CHIEF_COMPLAINT: "主诉",
        HISTORY_OF_PRESENT_ILLNESS: "现病史",
        PAST_MEDICAL_HISTORY: "既往史",
        ALLERGY: "过敏史",
        MEDICATION_HISTORY: "用药史",
        EXAM: "查体",
      } as Record<string, string>
    )[field] ?? field
  );
}

export function isUsableScribeText(text: string | undefined): text is string {
  const trimmed = text?.trim() ?? "";
  if (!trimmed) return false;
  const normalized = trimmed.replace(/[。．.]+$/u, "");
  return !PLACEHOLDER_SCRIBE_TEXTS.has(normalized);
}

function mergeSegment(current: string, incoming: string | undefined): string {
  if (!isUsableScribeText(incoming)) {
    return current;
  }
  const existing = current.trim();
  if (!existing) {
    return incoming.trim();
  }
  if (existing.includes(incoming.trim())) {
    return current;
  }
  return `${existing}\n${incoming.trim()}`;
}

export function scribeWorkingFactsFromDraft(
  draft: ClinicalScribeNoteDraft,
): ScribeWorkingNoteFacts {
  const subjectiveFields = draft.fields.filter(
    (field) =>
      SUBJECTIVE_FIELDS.has(field.field) && isUsableScribeText(field.text),
  );
  const subjective =
    subjectiveFields.length === 1 &&
    subjectiveFields[0]?.field === "CHIEF_COMPLAINT"
      ? subjectiveFields[0].text.trim()
      : subjectiveFields
          .map(
            (field) => `${scribeFieldLabel(field.field)}：${field.text.trim()}`,
          )
          .join("\n");
  const examText = draft.fields.find((field) => field.field === "EXAM")?.text;
  const objective = isUsableScribeText(examText) ? examText.trim() : undefined;
  return {
    sourceSessionId: draft.sessionId,
    ...(subjective ? { subjective } : {}),
    ...(objective ? { objective } : {}),
  };
}

export function mergeScribeFactsIntoNote(
  current: {
    subjective: string;
    objective: string;
  },
  facts: ScribeWorkingNoteFacts,
): {
  subjective: string;
  objective: string;
  changed: boolean;
  filledFromScribe: boolean;
} {
  const subjective = mergeSegment(current.subjective, facts.subjective);
  const objective = mergeSegment(current.objective, facts.objective);
  const filledFromScribe =
    subjective !== current.subjective || objective !== current.objective;
  return {
    subjective,
    objective,
    changed: filledFromScribe,
    filledFromScribe,
  };
}
