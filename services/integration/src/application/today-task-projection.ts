import {
  businessDateInClinicTimezone,
  projectTodayTask,
  type TodayTaskRef,
} from "../domain/today-task-board.js";
import type { RequestContext } from "../domain/patient.js";
import type { TodayTaskProjectionRepository } from "../ports/today-task-board-provider.js";

export function waitingIntakeFromEncounter(input: {
  context: RequestContext;
  encounter: { id: string; patientId: string };
  now?: Date;
}): TodayTaskRef {
  const now = input.now ?? new Date();
  return projectTodayTask({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    businessDate: businessDateInClinicTimezone(now),
    kind: "WAITING_INTAKE",
    sourceKind: "ENCOUNTER",
    sourceId: input.encounter.id,
    encounterId: input.encounter.id,
    patientId: input.encounter.patientId,
    status: "OPEN",
    openedAt: now.toISOString(),
  });
}

export async function tryProjectWaitingIntake(input: {
  repository: TodayTaskProjectionRepository;
  context: RequestContext;
  encounter: { id: string; patientId: string };
  now?: Date;
}): Promise<"projected" | "skipped"> {
  try {
    await input.repository.upsert(waitingIntakeFromEncounter(input));
    return "projected";
  } catch {
    return "skipped";
  }
}

export function closeWaitingIntakeFromEncounter(input: {
  context: RequestContext;
  encounter: { id: string; patientId: string };
  now?: Date;
}): TodayTaskRef {
  const now = input.now ?? new Date();
  return projectTodayTask({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    businessDate: businessDateInClinicTimezone(now),
    kind: "WAITING_INTAKE",
    sourceKind: "ENCOUNTER",
    sourceId: input.encounter.id,
    encounterId: input.encounter.id,
    patientId: input.encounter.patientId,
    status: "CLOSED",
    openedAt: now.toISOString(),
    closedAt: now.toISOString(),
  });
}

export async function tryCloseWaitingIntake(input: {
  repository: TodayTaskProjectionRepository;
  context: RequestContext;
  encounter: { id: string; patientId: string };
  now?: Date;
}): Promise<"projected" | "skipped"> {
  try {
    await input.repository.upsert(closeWaitingIntakeFromEncounter(input));
    return "projected";
  } catch {
    return "skipped";
  }
}

export function noteUnsignedFromNote(input: {
  context: RequestContext;
  note: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "DRAFT_AI_GENERATED" | "CLINICIAN_CONFIRMED" | string;
  };
  now?: Date;
}): TodayTaskRef {
  const now = input.now ?? new Date();
  const isConfirmed = input.note.status === "CLINICIAN_CONFIRMED";
  return projectTodayTask({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    businessDate: businessDateInClinicTimezone(now),
    kind: "NOTE_UNSIGNED",
    sourceKind: "NOTE",
    sourceId: input.note.id,
    encounterId: input.note.encounterId,
    patientId: input.note.patientId,
    status: isConfirmed ? "CLOSED" : "OPEN",
    openedAt: now.toISOString(),
    ...(isConfirmed ? { closedAt: now.toISOString() } : {}),
  });
}

export async function tryProjectNoteUnsigned(input: {
  repository: TodayTaskProjectionRepository;
  context: RequestContext;
  note: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "DRAFT_AI_GENERATED" | "CLINICIAN_CONFIRMED" | string;
  };
  now?: Date;
}): Promise<"projected" | "skipped"> {
  try {
    await input.repository.upsert(noteUnsignedFromNote(input));
    return "projected";
  } catch {
    return "skipped";
  }
}

export function rxUnsignedFromPrescription(input: {
  context: RequestContext;
  prescription: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "DRAFT" | "SIGNED" | "CLINICIAN_CONFIRMED" | "CANCELLED" | string;
  };
  now?: Date;
}): TodayTaskRef {
  const now = input.now ?? new Date();
  const isClosed =
    input.prescription.status === "CLINICIAN_CONFIRMED" ||
    input.prescription.status === "SIGNED" ||
    input.prescription.status === "CANCELLED";
  return projectTodayTask({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    businessDate: businessDateInClinicTimezone(now),
    kind: "RX_UNSIGNED",
    sourceKind: "PRESCRIPTION",
    sourceId: input.prescription.id,
    encounterId: input.prescription.encounterId,
    patientId: input.prescription.patientId,
    status: isClosed ? "CLOSED" : "OPEN",
    openedAt: now.toISOString(),
    ...(isClosed ? { closedAt: now.toISOString() } : {}),
  });
}

export async function tryProjectRxUnsigned(input: {
  repository: TodayTaskProjectionRepository;
  context: RequestContext;
  prescription: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "DRAFT" | "SIGNED" | "CLINICIAN_CONFIRMED" | "CANCELLED" | string;
  };
  now?: Date;
}): Promise<"projected" | "skipped"> {
  try {
    await input.repository.upsert(rxUnsignedFromPrescription(input));
    return "projected";
  } catch {
    return "skipped";
  }
}

export function chargePendingFromBilling(input: {
  context: RequestContext;
  charge: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "DRAFT" | "POSTED" | "VOIDED" | string;
    outstandingMinor?: number;
  };
  now?: Date;
}): TodayTaskRef {
  const now = input.now ?? new Date();
  const isClosed =
    input.charge.status === "VOIDED" ||
    (input.charge.status === "POSTED" &&
      typeof input.charge.outstandingMinor === "number" &&
      input.charge.outstandingMinor <= 0);
  return projectTodayTask({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    businessDate: businessDateInClinicTimezone(now),
    kind: "CHARGE_PENDING",
    sourceKind: "CHARGE",
    sourceId: input.charge.id,
    encounterId: input.charge.encounterId,
    patientId: input.charge.patientId,
    status: isClosed ? "CLOSED" : "OPEN",
    openedAt: now.toISOString(),
    ...(isClosed ? { closedAt: now.toISOString() } : {}),
  });
}

export async function tryProjectChargePending(input: {
  repository: TodayTaskProjectionRepository;
  context: RequestContext;
  charge: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "DRAFT" | "POSTED" | "VOIDED" | string;
    outstandingMinor?: number;
  };
  now?: Date;
}): Promise<"projected" | "skipped"> {
  try {
    await input.repository.upsert(chargePendingFromBilling(input));
    return "projected";
  } catch {
    return "skipped";
  }
}

export function dispensePendingFromDispense(input: {
  context: RequestContext;
  dispense: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "PENDING" | "VERIFIED" | "CANCELLED" | string;
  };
  now?: Date;
}): TodayTaskRef {
  const now = input.now ?? new Date();
  const isClosed =
    input.dispense.status === "VERIFIED" ||
    input.dispense.status === "CANCELLED";
  return projectTodayTask({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    businessDate: businessDateInClinicTimezone(now),
    kind: "DISPENSE_PENDING",
    sourceKind: "DISPENSE",
    sourceId: input.dispense.id,
    encounterId: input.dispense.encounterId,
    patientId: input.dispense.patientId,
    status: isClosed ? "CLOSED" : "OPEN",
    openedAt: now.toISOString(),
    ...(isClosed ? { closedAt: now.toISOString() } : {}),
  });
}

export async function tryProjectDispensePending(input: {
  repository: TodayTaskProjectionRepository;
  context: RequestContext;
  dispense: {
    id: string;
    encounterId: string;
    patientId: string;
    status: "PENDING" | "VERIFIED" | "CANCELLED" | string;
  };
  now?: Date;
}): Promise<"projected" | "skipped"> {
  try {
    await input.repository.upsert(dispensePendingFromDispense(input));
    return "projected";
  } catch {
    return "skipped";
  }
}

export function reconciliationExceptionFromDailySummary(input: {
  context: RequestContext;
  summary: {
    businessDate: string;
    varianceMinor: number;
  };
  now?: Date;
}): TodayTaskRef {
  const now = input.now ?? new Date();
  const isBalanced = input.summary.varianceMinor === 0;
  return projectTodayTask({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    businessDate: input.summary.businessDate,
    kind: "EXCEPTION",
    exceptionCode: "RECONCILIATION_FAILED",
    sourceKind: "CHARGE",
    sourceId: `recon-${input.summary.businessDate}`,
    encounterId: "system",
    patientId: "system",
    status: isBalanced ? "CLOSED" : "OPEN",
    openedAt: now.toISOString(),
    ...(isBalanced ? { closedAt: now.toISOString() } : {}),
  });
}

export async function tryProjectReconciliationCheck(input: {
  repository: TodayTaskProjectionRepository;
  context: RequestContext;
  summary: {
    businessDate: string;
    varianceMinor: number;
  };
  now?: Date;
}): Promise<"projected" | "skipped"> {
  try {
    await input.repository.upsert(
      reconciliationExceptionFromDailySummary(input),
    );
    return "projected";
  } catch {
    return "skipped";
  }
}
