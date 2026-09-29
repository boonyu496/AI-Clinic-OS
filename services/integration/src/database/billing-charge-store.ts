import { createHash } from "node:crypto";
import {
  billingChargeSchema,
  billingExpenseSchema,
  type BillingCharge,
  type BillingExpense,
} from "../domain/billing.js";
import type { RequestContext } from "../domain/patient.js";
import type { BillingChargeStore } from "../ports/billing-charge-store.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

interface BillingChargeRow {
  charge_json: unknown;
}

interface BillingExpenseRow {
  expense_json: unknown;
}

export class PostgresBillingChargeStore implements BillingChargeStore {
  constructor(private readonly database: SqlExecutor) {}

  async get(
    context: RequestContext,
    chargeId: string,
  ): Promise<BillingCharge | undefined> {
    const result = await this.database.query<BillingChargeRow>(
      `SELECT charge_json
       FROM billing_charge
       WHERE tenant_id = $1 AND clinic_id = $2 AND charge_id = $3`,
      [context.tenantId, context.clinicId, chargeId],
    );
    const row = result.rows[0];
    return row ? billingChargeSchema.parse(row.charge_json) : undefined;
  }

  async listByClinic(context: RequestContext): Promise<BillingCharge[]> {
    const result = await this.database.query<BillingChargeRow>(
      `SELECT charge_json
       FROM billing_charge
       WHERE tenant_id = $1 AND clinic_id = $2
       ORDER BY updated_at ASC`,
      [context.tenantId, context.clinicId],
    );
    return result.rows.map((row) => billingChargeSchema.parse(row.charge_json));
  }

  async save(context: RequestContext, charge: BillingCharge): Promise<void> {
    const parsed = billingChargeSchema.parse(charge);
    await this.database.query(
      `INSERT INTO billing_charge (
         tenant_id, clinic_id, charge_id, charge_json, updated_at
       ) VALUES ($1, $2, $3, $4::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, clinic_id, charge_id)
       DO UPDATE SET charge_json = EXCLUDED.charge_json,
                     updated_at = CURRENT_TIMESTAMP`,
      [context.tenantId, context.clinicId, parsed.id, JSON.stringify(parsed)],
    );
  }

  async findIdempotency(
    context: RequestContext,
    operationKey: string,
  ): Promise<string | undefined> {
    const result = await this.database.query<{ charge_id: string }>(
      `SELECT charge_id
       FROM billing_charge_idempotency
       WHERE tenant_id = $1 AND clinic_id = $2 AND operation_key_hash = $3`,
      [context.tenantId, context.clinicId, hashKey(operationKey)],
    );
    return result.rows[0]?.charge_id;
  }

  async saveIdempotency(
    context: RequestContext,
    operationKey: string,
    chargeId: string,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO billing_charge_idempotency (
         tenant_id, clinic_id, operation_key_hash, charge_id
       ) VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, clinic_id, operation_key_hash)
       DO NOTHING`,
      [context.tenantId, context.clinicId, hashKey(operationKey), chargeId],
    );
  }

  async getExpense(
    context: RequestContext,
    expenseId: string,
  ): Promise<BillingExpense | undefined> {
    const result = await this.database.query<BillingExpenseRow>(
      `SELECT expense_json
       FROM billing_expense
       WHERE tenant_id = $1 AND clinic_id = $2 AND expense_id = $3`,
      [context.tenantId, context.clinicId, expenseId],
    );
    const row = result.rows[0];
    return row ? billingExpenseSchema.parse(row.expense_json) : undefined;
  }

  async listExpensesByClinic(
    context: RequestContext,
  ): Promise<BillingExpense[]> {
    const result = await this.database.query<BillingExpenseRow>(
      `SELECT expense_json
       FROM billing_expense
       WHERE tenant_id = $1 AND clinic_id = $2
       ORDER BY updated_at ASC`,
      [context.tenantId, context.clinicId],
    );
    return result.rows.map((row) =>
      billingExpenseSchema.parse(row.expense_json),
    );
  }

  async saveExpense(
    context: RequestContext,
    expense: BillingExpense,
  ): Promise<void> {
    const parsed = billingExpenseSchema.parse(expense);
    await this.database.query(
      `INSERT INTO billing_expense (
         tenant_id, clinic_id, expense_id, expense_json, updated_at
       ) VALUES ($1, $2, $3, $4::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, clinic_id, expense_id)
       DO UPDATE SET expense_json = EXCLUDED.expense_json,
                     updated_at = CURRENT_TIMESTAMP`,
      [context.tenantId, context.clinicId, parsed.id, JSON.stringify(parsed)],
    );
  }

  async deleteExpense(
    context: RequestContext,
    expenseId: string,
  ): Promise<void> {
    await this.database.query(
      `DELETE FROM billing_expense
       WHERE tenant_id = $1 AND clinic_id = $2 AND expense_id = $3`,
      [context.tenantId, context.clinicId, expenseId],
    );
  }
}
