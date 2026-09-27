import { createHash, randomUUID } from "node:crypto";
import type {
  PatientConfirmationAppointmentBindingAuditInput,
  PatientConfirmationAuditInput,
  PatientConfirmationEncounterBindingAuditInput,
} from "../domain/patient-confirmation.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function referenceHash(
  input:
    | PatientConfirmationAuditInput
    | PatientConfirmationEncounterBindingAuditInput
    | PatientConfirmationAppointmentBindingAuditInput,
  operation: "confirmed" | "encounter-bound" | "appointment-bound",
): string {
  const bindingKey =
    "encounterIdempotencyKey" in input
      ? input.encounterIdempotencyKey
      : "appointmentIdempotencyKey" in input
        ? input.appointmentIdempotencyKey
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
        bindingKey ?? "",
      ].join(":"),
    )
    .digest("hex");
}

/**
 * Stores minimum confirmation-workflow evidence only. Patient demographics,
 * search criteria, raw idempotency keys and FHIR resources are excluded.
 */
export class PostgresPatientConfirmationAuditRepository implements PatientConfirmationAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async recordConfirmationReconciliation(
    input: Omit<PatientConfirmationAuditInput, "confirmationId"> & {
      confirmationId?: string;
      idempotencyKey: string;
      result: "FOUND" | "ABSENT";
    },
  ): Promise<void> {
    const hash = createHash("sha256")
      .update(
        JSON.stringify([
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.actorId,
          input.idempotencyKey,
          input.result,
          input.confirmationId ?? null,
        ]),
      )
      .digest("hex");
    await this.database.query(
      `INSERT INTO patient_confirmation_reconciliation_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
        confirmation_id, correlation_id, resource_hash, result, encounter_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        "PATIENT_CONFIRMATION_RECONCILED",
        input.actorId,
        input.actorRole,
        input.patientId,
        input.confirmationId ?? null,
        input.correlationId,
        hash,
        input.result,
        null,
      ],
    );
  }

  async recordEncounterReconciliation(
    input: PatientConfirmationEncounterBindingAuditInput & {
      result: "FOUND" | "ABSENT";
      encounterId?: string;
    },
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO patient_confirmation_reconciliation_audit_event (
         id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
         confirmation_id, correlation_id, resource_hash, result, encounter_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        "PATIENT_CONFIRMATION_ENCOUNTER_RECONCILED",
        input.actorId,
        input.actorRole,
        input.patientId,
        input.confirmationId,
        input.correlationId,
        referenceHash(input, "encounter-bound"),
        input.result,
        input.encounterId ?? null,
      ],
    );
  }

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
      "encounter-bound",
    );
  }

  async recordAppointmentBinding(
    input: PatientConfirmationAppointmentBindingAuditInput,
  ): Promise<void> {
    await this.record(
      input,
      "PATIENT_CONFIRMATION_BOUND_TO_APPOINTMENT_REQUEST",
      "appointment-bound",
    );
  }

  private async record(
    input:
      | PatientConfirmationAuditInput
      | PatientConfirmationEncounterBindingAuditInput
      | PatientConfirmationAppointmentBindingAuditInput,
    eventType:
      | "PATIENT_CONFIRMATION_RECORDED"
      | "PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST"
      | "PATIENT_CONFIRMATION_BOUND_TO_APPOINTMENT_REQUEST",
    operation: "confirmed" | "encounter-bound" | "appointment-bound",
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
