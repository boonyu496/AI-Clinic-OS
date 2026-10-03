import { z } from "zod";
import type { PatientCandidate, RequestContext } from "./patient.js";

export const followUpContractVersion = "aci0182-staff-follow-up-v1" as const;
export const followUpClinicTimezone = "Asia/Shanghai" as const;

export const followUpStatuses = [
  "requested",
  "completed",
  "cancelled",
] as const;
export type FollowUpStatus = (typeof followUpStatuses)[number];

export const followUpReasonCodes = [
  "MEDICATION_REVIEW",
  "RESULT_REVIEW",
  "SYMPTOM_CHECK",
  "ROUTINE",
] as const;

export const followUpCancellationCodes = [
  "NO_LONGER_NEEDED",
  "DUPLICATE",
  "ENTERED_IN_ERROR",
] as const;

const scopedId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
const offsetDateTime = z.string().datetime({ offset: true });
const fhirVersionToken = z.string().regex(/^[A-Za-z0-9.-]{1,64}$/);

export const followUpCreateInputSchema = z
  .object({
    patientId: scopedId,
    encounterId: scopedId,
    dueAt: offsetDateTime,
    reasonCode: z.enum(followUpReasonCodes),
  })
  .strict();

export type FollowUpCreateInput = z.infer<typeof followUpCreateInputSchema>;

export const followUpListQuerySchema = z
  .object({
    date: z.string().date(),
    status: z.enum(followUpStatuses).optional(),
  })
  .strict();

export type FollowUpListQuery = z.infer<typeof followUpListQuerySchema>;

export const followUpCompleteInputSchema = z
  .object({ expectedVersion: fhirVersionToken })
  .strict();

export const followUpCancellationInputSchema = z
  .object({
    expectedVersion: fhirVersionToken,
    cancellationCode: z.enum(followUpCancellationCodes),
  })
  .strict();

export interface FollowUpSummary {
  id: string;
  patient: PatientCandidate;
  encounterId: string;
  status: FollowUpStatus;
  dueAt: string;
  reasonCode: (typeof followUpReasonCodes)[number];
  cancellationCode?: (typeof followUpCancellationCodes)[number];
  version: string;
}

export interface FollowUpCreateCommand {
  context: RequestContext;
  patientId: string;
  encounterId: string;
  dueAt: string;
  reasonCode: (typeof followUpReasonCodes)[number];
  authoredAt: string;
  idempotencyKey: string;
}

export interface FollowUpTransitionCommand {
  context: RequestContext;
  followUpId: string;
  expectedVersion: string;
  idempotencyKey: string;
  targetStatus: "completed" | "cancelled";
  cancellationCode?: (typeof followUpCancellationCodes)[number];
  occurredAt: string;
}

export class FollowUpRuleError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "FollowUpRuleError";
  }
}

export function assertFollowUpDueAt(dueAt: string, now: Date): void {
  const dueTime = Date.parse(dueAt);
  if (dueTime < now.getTime() - 5 * 60_000) {
    throw new FollowUpRuleError(
      409,
      "FOLLOW_UP_DUE_IN_PAST",
      "随访时间不能早于当前时间。",
    );
  }
  if (dueTime > now.getTime() + 366 * 24 * 60 * 60_000) {
    throw new FollowUpRuleError(
      409,
      "FOLLOW_UP_DUE_TOO_FAR",
      "随访时间超出可安排范围。",
    );
  }
}

export function assertFollowUpTransitionAllowed(
  current: FollowUpStatus,
  target: "completed" | "cancelled",
): void {
  if (current === target) return;
  if (current !== "requested") {
    throw new FollowUpRuleError(
      409,
      "FOLLOW_UP_STATUS_CONFLICT",
      "当前随访状态不允许执行该操作。",
    );
  }
}
