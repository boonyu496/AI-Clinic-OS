import type { ClinicalScribeNoteDraft } from "../api/clinic-api";

export interface ScribeWorkingNoteFacts {
  subjective?: string;
  objective?: string;
}

export type ScribeWorkingNoteAdoptionResult =
  | { outcome: "APPLIED" | "ALREADY_PRESENT" }
  | { outcome: "BLOCKED"; message: string };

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

export function scribeWorkingFactsFromDraft(
  draft: ClinicalScribeNoteDraft,
): ScribeWorkingNoteFacts {
  const subjectiveFields = draft.fields.filter(
    (field) =>
      field.text.trim() &&
      [
        "CHIEF_COMPLAINT",
        "HISTORY_OF_PRESENT_ILLNESS",
        "PAST_MEDICAL_HISTORY",
        "ALLERGY",
        "MEDICATION_HISTORY",
      ].includes(field.field),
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
  const objective = draft.fields
    .find((field) => field.field === "EXAM")
    ?.text.trim();
  return {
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
  const subjective = current.subjective.trim()
    ? current.subjective
    : facts.subjective?.trim() || current.subjective;
  const objective = current.objective.trim()
    ? current.objective
    : facts.objective?.trim() || current.objective;
  const filledFromScribe =
    (!current.subjective.trim() && Boolean(facts.subjective?.trim())) ||
    (!current.objective.trim() && Boolean(facts.objective?.trim()));
  return {
    subjective,
    objective,
    changed:
      subjective !== current.subjective || objective !== current.objective,
    filledFromScribe,
  };
}
