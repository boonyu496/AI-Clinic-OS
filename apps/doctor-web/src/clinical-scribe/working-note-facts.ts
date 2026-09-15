import type { ClinicalScribeNoteDraft } from "../api/clinic-api";

export interface ScribeWorkingNoteFacts {
  subjective?: string;
  objective?: string;
}

export function scribeFieldLabel(field: string): string {
  if (field === "CHIEF_COMPLAINT") return "主诉";
  if (field === "EXAM") return "查体";
  return field;
}

export function scribeWorkingFactsFromDraft(
  draft: ClinicalScribeNoteDraft,
): ScribeWorkingNoteFacts {
  const subjective = draft.fields
    .find((field) => field.field === "CHIEF_COMPLAINT")
    ?.text.trim();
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
    : (facts.subjective ?? current.subjective);
  const objective = current.objective.trim()
    ? current.objective
    : (facts.objective ?? current.objective);
  const filledFromScribe =
    (!current.subjective.trim() && Boolean(facts.subjective)) ||
    (!current.objective.trim() && Boolean(facts.objective));
  return {
    subjective,
    objective,
    changed: subjective !== current.subjective || objective !== current.objective,
    filledFromScribe,
  };
}
