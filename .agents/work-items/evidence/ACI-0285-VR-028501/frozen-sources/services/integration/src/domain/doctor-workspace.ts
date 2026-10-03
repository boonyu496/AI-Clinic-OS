import type { EncounterSummary } from "./patient.js";

import type { ClinicRole } from "./authorization-actions.js";

export const identityConfirmationStatuses = [
  "not-recorded",
  "recorded",
] as const;

export type IdentityConfirmationStatus =
  (typeof identityConfirmationStatuses)[number];

export interface PatientSafetyProfile {
  id: string;
  displayName: string;
  gender?: "male" | "female" | "other" | "unknown";
  birthDate?: string;
  ageYears?: number;
  patientNumber?: string;
  identityConfirmation: IdentityConfirmationStatus;
}

export function overlayIdentityConfirmation(
  bound: boolean,
): IdentityConfirmationStatus {
  return bound ? "recorded" : "not-recorded";
}

export interface EncounterHistoryItem {
  id: string;
  status: string;
  startedAt?: string;
  encounterType?: string;
  clinicianDisplay?: string;
}

export interface DoctorWorkspace {
  patient: PatientSafetyProfile;
  currentEncounter: EncounterSummary;
  clinicId: string;
  history: EncounterHistoryItem[];
}

export interface EncounterDraftSummary {
  encounterId: string;
  status: "draft";
  updatedAt: string;
  version: number;
}

export type WorkspaceHistoryItem = EncounterHistoryItem & {
  draftStatus: "draft-present" | "no-working-draft";
};

export interface DoctorWorkspaceView extends Omit<DoctorWorkspace, "history"> {
  history: WorkspaceHistoryItem[];
}

export interface DoctorWorkspaceReadInput {
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  actorId: string;
  actorRole: ClinicRole;
  correlationId: string;
  historyEncounterIds: readonly string[];
}

export interface EncounterDraftSummaryReadInput {
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterIds: readonly string[];
}
