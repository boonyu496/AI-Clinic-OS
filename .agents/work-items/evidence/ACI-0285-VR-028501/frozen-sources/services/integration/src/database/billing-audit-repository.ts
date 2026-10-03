import { createHash, randomUUID } from "node:crypto";
import type {
  BillingAuditInput,
  BillingAuditRepository,
} from "../ports/billing-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function billingAuditHash(input: BillingAuditInput): string {
  return createHash("sha256")
    .update(
      [
        input.action,
        input.outcome,
        input.tenantId,
        input.clinicId,
        input.actorId,
        input.actorRole,
        input.correlationId,
        input.chargeId ?? "",
        input.paymentId ?? "",
        input.operationId ?? "",
        input.failureCode ?? "",
      ].join(":"),
    )
    .digest("hex");
}

export class PostgresBillingAuditRepository implements BillingAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async append(input: BillingAuditInput): Promise<void> {
    await this.database.query(
      `INSERT INTO billing_audit_event (
         id, tenant_id, clinic_id, event_type, actor_id, actor_role,
         correlation_id, resource_hash, charge_id, operation_id, failure_code
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        `${input.action}:${input.outcome}`,
        input.actorId,
        input.actorRole,
        input.correlationId,
        billingAuditHash(input),
        input.chargeId ?? null,
        input.operationId ?? null,
        input.failureCode ?? null,
      ],
    );
  }
}
