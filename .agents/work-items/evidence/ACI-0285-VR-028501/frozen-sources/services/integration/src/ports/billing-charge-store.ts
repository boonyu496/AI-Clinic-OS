import type { BillingCharge } from "../domain/billing.js";
import type { RequestContext } from "../domain/patient.js";

export interface BillingChargeStore {
  get(
    context: RequestContext,
    chargeId: string,
  ): Promise<BillingCharge | undefined>;
  listByClinic(context: RequestContext): Promise<BillingCharge[]>;
  save(context: RequestContext, charge: BillingCharge): Promise<void>;
  findIdempotency(
    context: RequestContext,
    operationKey: string,
  ): Promise<string | undefined>;
  saveIdempotency(
    context: RequestContext,
    operationKey: string,
    chargeId: string,
  ): Promise<void>;
}
