export const medicationRequestStatusValues = [
  "active",
  "on-hold",
  "cancelled",
  "completed",
  "entered-in-error",
  "stopped",
  "draft",
  "unknown",
] as const;

export type MedicationRequestStatus =
  (typeof medicationRequestStatusValues)[number];

export interface MedicationRequestDto {
  id: string;
  version?: string;
  encounterId?: string;
  status: MedicationRequestStatus | string;
  intent?: string;
  drugCode: string;
  drugDisplayName?: string;
  authoredOn?: string;
}

export function isConfirmedActiveMedicationFact(
  item: MedicationRequestDto,
): boolean {
  return (
    item.status === "active" &&
    typeof item.drugCode === "string" &&
    item.drugCode.trim().length > 0
  );
}

export function isUncodedActiveMedicationFact(
  item: MedicationRequestDto,
): boolean {
  return (
    item.status === "active" &&
    (typeof item.drugCode !== "string" || item.drugCode.trim().length === 0)
  );
}
