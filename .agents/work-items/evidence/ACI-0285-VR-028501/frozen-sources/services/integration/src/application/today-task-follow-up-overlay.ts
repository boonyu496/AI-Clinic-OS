import type { FollowUpSummary } from "../domain/follow-up.js";
import type { RequestContext } from "../domain/patient.js";
import {
  businessDateInClinicTimezone,
  projectTodayTask,
  type TodayTaskRef,
} from "../domain/today-task-board.js";

export interface FollowUpOverlayGateway {
  listFollowUps?(
    context: RequestContext,
    query: { date: string; status?: "requested" | "completed" | "cancelled" },
  ): Promise<FollowUpSummary[]>;
}

export function followUpTasksFromSummaries(input: {
  context: RequestContext;
  businessDate: string;
  summaries: readonly FollowUpSummary[];
}): TodayTaskRef[] {
  return input.summaries.flatMap((summary) => {
    if (summary.status !== "requested") return [];
    if (Number.isNaN(Date.parse(summary.dueAt))) return [];
    const dueDate = businessDateInClinicTimezone(new Date(summary.dueAt));
    if (dueDate !== input.businessDate) return [];
    try {
      return [
        projectTodayTask({
          id: summary.id,
          tenantId: input.context.tenantId,
          clinicId: input.context.clinicId,
          businessDate: input.businessDate,
          kind: "FOLLOW_UP",
          sourceKind: "FOLLOW_UP_TASK",
          sourceId: summary.id,
          encounterId: summary.encounterId,
          patientId: summary.patient.id,
          status: "OPEN",
          openedAt: new Date(summary.dueAt).toISOString(),
        }),
      ];
    } catch {
      return [];
    }
  });
}

export async function tryListFollowUpOverlay(input: {
  gateway?: FollowUpOverlayGateway;
  context: RequestContext;
  businessDate: string;
}): Promise<TodayTaskRef[]> {
  const list = input.gateway?.listFollowUps;
  if (!list) return [];
  try {
    const summaries = await list(input.context, {
      date: input.businessDate,
      status: "requested",
    });
    return followUpTasksFromSummaries({
      context: input.context,
      businessDate: input.businessDate,
      summaries,
    });
  } catch {
    return [];
  }
}
