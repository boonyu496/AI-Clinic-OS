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
