import { z } from "zod";
import type { PatientCandidate, RequestContext } from "./patient.js";

export const appointmentContractVersion =
  "aci0181-staff-appointment-v1" as const;
export const appointmentClinicTimezone = "Asia/Shanghai" as const;

export const appointmentStatuses = ["booked", "arrived", "cancelled"] as const;
export type AppointmentStatus = (typeof appointmentStatuses)[number];

export const appointmentReasonCodes = [
  "NEW_CONCERN",
  "FOLLOW_UP",
  "ROUTINE",
  "OTHER",
] as const;

export const appointmentCancellationCodes = [
  "PATIENT_REQUEST",
  "CLINIC_REQUEST",
  "DUPLICATE",
  "OTHER",
] as const;

const scopedId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

const offsetDateTime = z.string().datetime({ offset: true });
const fhirVersionToken = z.string().regex(/^[A-Za-z0-9.-]{1,64}$/);

export const appointmentBookingInputSchema = z
  .object({
    patientId: scopedId,
    confirmationId: z.string().uuid(),
    scheduledStart: offsetDateTime,
    durationMinutes: z.number().int().min(5).max(240),
    reasonCode: z.enum(appointmentReasonCodes),
  })
  .strict();

export type AppointmentBookingInput = z.infer<
  typeof appointmentBookingInputSchema
>;

export const appointmentListQuerySchema = z
  .object({
    date: z.string().date(),
    status: z.enum(appointmentStatuses).optional(),
  })
  .strict();

export type AppointmentListQuery = z.infer<typeof appointmentListQuerySchema>;

export const appointmentArrivalInputSchema = z
  .object({ expectedVersion: fhirVersionToken })
  .strict();

export const appointmentCancellationInputSchema = z
  .object({
    expectedVersion: fhirVersionToken,
    cancellationCode: z.enum(appointmentCancellationCodes),
  })
  .strict();

export interface AppointmentSummary {
  id: string;
  patient: PatientCandidate;
  status: AppointmentStatus;
  scheduledStart: string;
  scheduledEnd: string;
  reasonCode: (typeof appointmentReasonCodes)[number];
  cancellationCode?: (typeof appointmentCancellationCodes)[number];
  version: string;
}

export interface AppointmentCreateCommand {
  context: RequestContext;
  patientId: string;
  scheduledStart: string;
  scheduledEnd: string;
  reasonCode: (typeof appointmentReasonCodes)[number];
  idempotencyKey: string;
}

export interface AppointmentTransitionCommand {
  context: RequestContext;
  appointmentId: string;
  expectedVersion: string;
  idempotencyKey: string;
  targetStatus: "arrived" | "cancelled";
  cancellationCode?: (typeof appointmentCancellationCodes)[number];
}

export class AppointmentRuleError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppointmentRuleError";
  }
}

export function scheduledEnd(start: string, durationMinutes: number): string {
  return new Date(Date.parse(start) + durationMinutes * 60_000).toISOString();
}

export function assertBookableStart(start: string, now: Date): void {
  const startTime = Date.parse(start);
  if (startTime < now.getTime() - 5 * 60_000) {
    throw new AppointmentRuleError(
      409,
      "APPOINTMENT_START_IN_PAST",
      "预约时间不能早于当前时间。",
    );
  }
  if (startTime > now.getTime() + 366 * 24 * 60 * 60_000) {
    throw new AppointmentRuleError(
      409,
      "APPOINTMENT_START_TOO_FAR",
      "预约时间超出可安排范围。",
    );
  }
}

export function clinicDateRange(date: string): { start: string; end: string } {
  const start = new Date(`${date}T00:00:00+08:00`);
  const nextDate = new Date(`${date}T00:00:00Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const next = nextDate.toISOString().slice(0, 10);
  return {
    start: start.toISOString(),
    end: new Date(`${next}T00:00:00+08:00`).toISOString(),
  };
}

export function assertTransitionAllowed(
  current: AppointmentStatus,
  target: "arrived" | "cancelled",
): void {
  if (current === target) return;
  if (current !== "booked") {
    throw new AppointmentRuleError(
      409,
      "APPOINTMENT_STATUS_CONFLICT",
      "当前预约状态不允许执行该操作。",
    );
  }
}
