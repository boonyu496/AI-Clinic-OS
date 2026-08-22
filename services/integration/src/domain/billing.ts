import { z } from "zod";

const entityIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

const currencySchema = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/);
const minorAmountSchema = z.number().int().safe().min(0);
const quantityDecimalSchema = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/);

export const billingChargeStatuses = ["DRAFT", "POSTED", "VOIDED"] as const;
export const billingChargeStatusSchema = z.enum(billingChargeStatuses);

export const billableServiceItemSchema = z.object({
  id: entityIdSchema,
  code: z.string().trim().min(1).max(64),
  displayName: z.string().trim().min(1).max(120),
  active: z.boolean(),
  currency: currencySchema,
  defaultUnitAmountMinor: minorAmountSchema,
  providerReference: z.string().trim().min(1).max(128),
});

export const billingChargeLineSchema = z.object({
  lineId: entityIdSchema,
  serviceItemId: entityIdSchema,
  serviceCodeSnapshot: z.string().trim().min(1).max(64),
  serviceNameSnapshot: z.string().trim().min(1).max(120),
  quantityDecimal: quantityDecimalSchema,
  unitAmountMinor: minorAmountSchema,
  lineAmountMinor: minorAmountSchema,
});

export const billingChargeSchema = z.object({
  id: entityIdSchema,
  tenantId: entityIdSchema,
  clinicId: entityIdSchema,
  encounterId: entityIdSchema.optional(),
  status: billingChargeStatusSchema,
  currency: currencySchema,
  postedChargeTotalMinor: minorAmountSchema,
  businessDate: z.string().date(),
  providerReference: z.string().trim().min(1).max(128),
  sourceOperationId: z.string().trim().min(1).max(128),
  correlationId: z.string().trim().min(1).max(128),
  lines: z.array(billingChargeLineSchema).min(1),
});

export const dailySummarySchema = z.object({
  businessDate: z.string().date(),
  clinicTimezone: z.string().trim().min(1).max(64),
  currency: currencySchema,
  postedChargeTotalMinor: minorAmountSchema,
  postedChargeCount: z.number().int().min(0),
  voidedChargeCount: z.number().int().min(0),
  byServiceItem: z.array(
    z.object({
      serviceItemId: entityIdSchema,
      serviceName: z.string().trim().min(1).max(120),
      postedChargeTotalMinor: minorAmountSchema,
      postedChargeCount: z.number().int().min(0),
    }),
  ),
});

export const serviceItemSearchSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  active: z.coerce.boolean().optional(),
});

export const billingChargeCreateSchema = z.object({
  encounterId: entityIdSchema.optional(),
  businessDate: z.string().date(),
  currency: currencySchema,
  lines: z
    .array(
      z.object({
        serviceItemId: entityIdSchema,
        quantityDecimal: quantityDecimalSchema,
      }),
    )
    .min(1),
});

export const billingChargeVoidSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export const dailySummaryQuerySchema = z.object({
  date: z.string().date(),
});

export type BillableServiceItem = z.infer<typeof billableServiceItemSchema>;
export type BillingCharge = z.infer<typeof billingChargeSchema>;
export type BillingChargeLine = z.infer<typeof billingChargeLineSchema>;
export type BillingChargeStatus = z.infer<typeof billingChargeStatusSchema>;
export type DailySummary = z.infer<typeof dailySummarySchema>;
export type ServiceItemSearch = z.infer<typeof serviceItemSearchSchema>;
export type BillingChargeCreateInput = z.infer<
  typeof billingChargeCreateSchema
>;
export type BillingChargeVoidInput = z.infer<typeof billingChargeVoidSchema>;
export type DailySummaryQuery = z.infer<typeof dailySummaryQuerySchema>;
