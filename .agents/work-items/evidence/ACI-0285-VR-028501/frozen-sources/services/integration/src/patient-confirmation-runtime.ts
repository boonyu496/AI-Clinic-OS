import { PostgresPatientConfirmationAuditRepository } from "./database/patient-confirmation-audit-repository.js";
import { PostgresPatientConfirmationGate } from "./database/patient-confirmation-gate.js";
import type { TransactionalSqlExecutor } from "./database/encounter-note-repository.js";
import type { PatientConfirmationAuditRepository } from "./ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "./ports/patient-confirmation-gate.js";

export interface PatientConfirmationRuntime {
  patientConfirmationGate: PatientConfirmationGate;
  patientConfirmationAuditRepository: PatientConfirmationAuditRepository;
}

export function resolvePatientConfirmationRuntime(input: {
  database?: TransactionalSqlExecutor;
  now?: () => Date;
}): PatientConfirmationRuntime | undefined {
  if (!input.database) return undefined;

  return {
    patientConfirmationGate: new PostgresPatientConfirmationGate(
      input.database,
      input.now ?? (() => new Date()),
    ),
    patientConfirmationAuditRepository:
      new PostgresPatientConfirmationAuditRepository(input.database),
  };
}
