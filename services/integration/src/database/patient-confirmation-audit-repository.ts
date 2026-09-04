import { createHash, randomUUID } from "node:crypto";
import type {
  PatientConfirmationAuditInput,
  PatientConfirmationEncounterBindingAuditInput,
} from "../domain/patient-confirmation.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function referenceHash(
  input:
    | PatientConfirmationAuditInput
    | PatientConfirmationEncounterBindingAuditInput,
  operation: "confirmed" | "bound",
): string {
  const encounterKey =
    "encounterIdempotencyKey" in input
      ? input.encounterIdempotencyKey
      : undefined;
  return createHash("sha256")
    .update(
      [
        "patient-confirmation",
        operation,
        input.context.tenantId,
        input.context.clinicId,
        input.patientId,
        input.actorId,
        input.confirmationId,
        input.correlationId,
        encounterKey ?? "",
      ].join(":"),
    )
    .digest("hex");
}

/**
 * Stores confirmation workflow audit evidence only. It deliberately excludes
 * patient demographics, clinical text, search criteria, and FHIR resources.
 */
export class PostgresPatientConfirmationAuditRepository implements PatientConfirmationAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async recordConfirmation(
    input: PatientConfirmationAuditInput,
  ): Promise<void> {
    await this.record(input, "PATIENT_CONFIRMATION_RECORDED", "confirmed");
  }

  async recordEncounterBinding(
    input: PatientConfirmationEncounterBindingAuditInput,
  ): Promise<void> {
    await this.record(
      input,
      "PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST",
      "bound",
    );
  }

  private async record(
    input:
      | PatientConfirmationAuditInput
      | PatientConfirmationEncounterBindingAuditInput,
    eventType:
      | "PATIENT_CONFIRMATION_RECORDED"
      | "PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST",
    operation: "confirmed" | "bound",
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO patient_confirmation_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
        confirmation_id, correlation_id, resource_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (tenant_id, clinic_id, event_type, actor_id, patient_id, confirmation_id)
      DO NOTHING`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        eventType,
        input.actorId,
        input.actorRole,
        input.patientId,
        input.confirmationId,
        input.correlationId,
        referenceHash(input, operation),
      ],
    );
  }
}
