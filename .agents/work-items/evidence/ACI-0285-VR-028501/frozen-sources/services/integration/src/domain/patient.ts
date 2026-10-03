import { z } from "zod";

const scopedId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

const optionalText = (maximum: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z.string().trim().min(1).max(maximum).optional(),
  );

export const requestContextSchema = z.object({
  tenantId: scopedId,
  clinicId: scopedId,
});

export const patientSearchSchema = z
  .object({
    name: optionalText(100),
    phone: optionalText(32),
    patientNumber: optionalText(64),
  })
  .refine(
    ({ name, patientNumber, phone }) => Boolean(name || patientNumber || phone),
    { message: "姓名、手机号或患者号至少填写一项。" },
  );

export const minimalPatientSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: optionalText(32),
  gender: z.enum(["male", "female", "other", "unknown"]).optional(),
  birthDate: optionalText(10).refine(
    (value) => value === undefined || /^\d{4}-\d{2}-\d{2}$/.test(value),
    "出生日期必须使用 YYYY-MM-DD。",
  ),
  patientNumber: optionalText(64),
});

export const patientIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9.-]{1,64}$/);

export const patientConfirmationParamsSchema = z.object({
  patientId: patientIdSchema,
});

export const startEncounterSchema = z.object({
  patientId: patientIdSchema,
  confirmationId: z.string().uuid(),
});

export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._:-]{8,128}$/);

export type RequestContext = z.infer<typeof requestContextSchema>;
export type PatientSearchCriteria = z.infer<typeof patientSearchSchema>;
export type MinimalPatientInput = z.infer<typeof minimalPatientSchema>;

export type PatientMatchField = "name" | "phone" | "patientNumber";

export interface PatientCandidate {
  id: string;
  displayName: string;
  maskedPhone?: string;
  gender?: "male" | "female" | "other" | "unknown";
  birthDate?: string;
  patientNumber?: string;
  matchedBy: PatientMatchField[];
  requiresHumanConfirmation: true;
}

export interface EncounterSummary {
  id: string;
  patientId: string;
  status: "in-progress";
  startedAt: string;
}
