import { z } from "zod";
import {
  diagnosisCatalogSelectionSchema,
  type DiagnosisCatalogSelection,
} from "./diagnosis-catalog-admission.js";
import type { AllergyDto, VitalSignDto } from "./clinical-records.js";

export const clinicalHistoryAvailabilities = [
  "CONFIRMED_FACT",
  "NO_CONFIRMED_RECORD",
  "NOT_AVAILABLE",
  "PARTIAL_DATA",
] as const;

export type ClinicalHistoryAvailability =
  (typeof clinicalHistoryAvailabilities)[number];

export type ConditionVerificationStatus =
  | "unconfirmed"
  | "provisional"
  | "differential"
  | "confirmed"
  | "refuted"
  | "entered-in-error";

export type ConditionClinicalStatus =
  "active" | "recurrence" | "relapse" | "inactive" | "remission" | "resolved";

export const conditionCodingSchema = z
  .object({
    system: z.string().trim().min(1),
    code: z.string().trim().min(1),
    display: z.string().trim().min(1).optional(),
  })
  .strict();

export const conditionRecordInputSchema = z
  .object({
    encounterId: z.string().trim().min(1),
    code: z.array(conditionCodingSchema).min(1),
    clinicalStatus: z.literal("active").default("active"),
    verificationStatus: z.literal("confirmed").default("confirmed"),
    note: z.string().trim().max(1000).optional(),
    catalogSelection: diagnosisCatalogSelectionSchema.optional(),
  })
  .strict();

export type ConditionRecordInput = z.infer<typeof conditionRecordInputSchema>;

export interface ConditionDto {
  id: string;
  version: string;
  encounterId?: string;
  clinicalStatus?: ConditionClinicalStatus;
  verificationStatus: ConditionVerificationStatus;
  code: Array<{
    system: string;
    code: string;
    display?: string;
    version?: string;
  }>;
  catalogSelection?: DiagnosisCatalogSelection;
  recordedDate?: string;
}

export interface ClinicalHistorySection<T> {
  availability: ClinicalHistoryAvailability;
  items: T[];
}

export interface ClinicalHistoryView {
  patientId: string;
  encounterId: string;
  overallAvailability: ClinicalHistoryAvailability;
  allergies: ClinicalHistorySection<AllergyDto>;
  conditions: ClinicalHistorySection<ConditionDto>;
  vitalSigns: ClinicalHistorySection<VitalSignDto>;
}

export function isConfirmedAllergyFact(item: AllergyDto): boolean {
  return (
    item.verificationStatus === "confirmed" ||
    item.verificationStatus === "refuted"
  );
}

export function isConfirmedVitalSignFact(item: VitalSignDto): boolean {
  return item.status === "final" || item.status === "amended";
}

export function isConfirmedConditionFact(item: ConditionDto): boolean {
  return (
    item.verificationStatus === "confirmed" && item.clinicalStatus === "active"
  );
}

export function projectHistorySection<T>(input: {
  unavailable?: boolean | undefined;
  items: readonly T[];
  isConfirmed: (item: T) => boolean;
}): ClinicalHistorySection<T> {
  if (input.unavailable) {
    return { availability: "NOT_AVAILABLE", items: [] };
  }

  const confirmed = input.items.filter(input.isConfirmed);
  const unconfirmedPresent = confirmed.length < input.items.length;

  if (confirmed.length > 0 && unconfirmedPresent) {
    return { availability: "PARTIAL_DATA", items: confirmed };
  }
  if (confirmed.length > 0) {
    return { availability: "CONFIRMED_FACT", items: confirmed };
  }
  if (unconfirmedPresent) {
    return { availability: "PARTIAL_DATA", items: [] };
  }
  return { availability: "NO_CONFIRMED_RECORD", items: [] };
}

export function combineHistoryAvailability(
  sections: readonly ClinicalHistoryAvailability[],
): ClinicalHistoryAvailability {
  if (sections.every((item) => item === "NOT_AVAILABLE")) {
    return "NOT_AVAILABLE";
  }
  if (sections.every((item) => item === "NO_CONFIRMED_RECORD")) {
    return "NO_CONFIRMED_RECORD";
  }
  if (
    sections.some(
      (item) => item === "NOT_AVAILABLE" || item === "PARTIAL_DATA",
    ) ||
    (sections.includes("CONFIRMED_FACT") &&
      sections.includes("NO_CONFIRMED_RECORD"))
  ) {
    return "PARTIAL_DATA";
  }
  if (sections.includes("CONFIRMED_FACT")) {
    return "CONFIRMED_FACT";
  }
  return "PARTIAL_DATA";
}

export function projectClinicalHistory(input: {
  patientId: string;
  encounterId: string;
  allergies: {
    unavailable?: boolean | undefined;
    items: readonly AllergyDto[];
  };
  conditions: {
    unavailable?: boolean | undefined;
    items: readonly ConditionDto[];
  };
  vitalSigns: {
    unavailable?: boolean | undefined;
    items: readonly VitalSignDto[];
  };
}): ClinicalHistoryView {
  const allergies = projectHistorySection({
    unavailable: input.allergies.unavailable,
    items: input.allergies.items,
    isConfirmed: isConfirmedAllergyFact,
  });
  const conditions = projectHistorySection({
    unavailable: input.conditions.unavailable,
    items: input.conditions.items,
    isConfirmed: isConfirmedConditionFact,
  });
  const vitalSigns = projectHistorySection({
    unavailable: input.vitalSigns.unavailable,
    items: input.vitalSigns.items,
    isConfirmed: isConfirmedVitalSignFact,
  });

  return {
    patientId: input.patientId,
    encounterId: input.encounterId,
    overallAvailability: combineHistoryAvailability([
      allergies.availability,
      conditions.availability,
      vitalSigns.availability,
    ]),
    allergies,
    conditions,
    vitalSigns,
  };
}

export function clinicalHistoryResourceIds(
  view: ClinicalHistoryView,
): string[] {
  return [
    ...view.allergies.items.map((item) => item.id),
    ...view.conditions.items.map((item) => item.id),
    ...view.vitalSigns.items.map((item) => item.id),
  ];
}
