import { z } from "zod";

export const vitalSignCodeSchema = z.enum([
  "heart-rate",
  "systolic-bp",
  "diastolic-bp",
  "temperature",
  "respiratory-rate",
  "oxygen-saturation",
]);

export const vitalSignSchema = z.object({
  patientId: z.string().min(1),
  encounterId: z.string().min(1).optional(),
  code: vitalSignCodeSchema,
  value: z.number(),
  unit: z.string().min(1),
  observedAt: z.string().datetime(),
});

export type VitalSignInput = z.infer<typeof vitalSignSchema>;

export const allergyIntoleranceSchema = z.object({
  patientId: z.string().min(1),
  substance: z.string().min(1),
  criticality: z.enum(["low", "high", "unable-to-assess"]).optional(),
  reaction: z.string().min(1).optional(),
  recordedAt: z.string().datetime().optional(),
});

export type AllergyIntoleranceInput = z.infer<typeof allergyIntoleranceSchema>;

export interface VitalSignRecord {
  id: string;
  patientId: string;
  code: string;
  value: number;
  unit: string;
  observedAt: string;
}

export interface AllergyIntoleranceRecord {
  id: string;
  patientId: string;
  substance: string;
  criticality?: string;
  reaction?: string;
}
