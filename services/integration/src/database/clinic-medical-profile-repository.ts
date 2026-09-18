import { randomUUID } from "node:crypto";
import type {
  ClinicMedicalProfileAuditInput,
  ClinicMedicalProfileRecord,
  ClinicMedicalProfileScope,
  ClinicMedicineType,
} from "../domain/clinic-medical-profile.js";
import { isClinicMedicineType } from "../domain/clinic-medical-profile.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileConflictError,
  type ClinicMedicalProfileRepository,
} from "../ports/clinic-medical-profile-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface ProfileRow {
  tenant_id: string;
  clinic_id: string;
  medicine_type: string;
  version: number;
  last_idempotency_key: string;
  last_correlation_id: string;
  updated_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toRecord(row: ProfileRow): ClinicMedicalProfileRecord {
  if (!isClinicMedicineType(row.medicine_type)) {
    throw new Error("clinic medical profile medicine_type is invalid");
  }
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    medicineType: row.medicine_type as ClinicMedicineType,
    version: row.version,
    lastIdempotencyKey: row.last_idempotency_key,
    lastCorrelationId: row.last_correlation_id,
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
    updatedBy: row.updated_by,
  };
}

export class PostgresClinicMedicalProfileRepository implements ClinicMedicalProfileRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async find(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileRecord | null> {
    const result = await this.database.query<ProfileRow>(
      `SELECT tenant_id, clinic_id, medicine_type, version,
              last_idempotency_key, last_correlation_id, updated_by,
              created_at, updated_at
         FROM clinic_medical_profile
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [scope.tenantId, scope.clinicId],
    );
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  }

  async saveWithAudit(input: {
    record: ClinicMedicalProfileRecord;
    previousVersion: number | null;
    audit: ClinicMedicalProfileAuditInput;
    expectedVersion: number;
    clinicExists: boolean;
  }): Promise<ClinicMedicalProfileRecord> {
    if (!input.clinicExists) {
      throw new ClinicMedicalProfileClinicMissingError();
    }
    try {
      return await this.database.transaction(async (trx) => {
        const current = await trx.query<ProfileRow>(
          `SELECT tenant_id, clinic_id, medicine_type, version,
                  last_idempotency_key, last_correlation_id, updated_by,
                  created_at, updated_at
             FROM clinic_medical_profile
            WHERE tenant_id = $1 AND clinic_id = $2
            FOR UPDATE`,
          [input.record.tenantId, input.record.clinicId],
        );
        const existing = current.rows[0];
        if (
          existing &&
          existing.last_idempotency_key === input.record.lastIdempotencyKey
        ) {
          return toRecord(existing);
        }
        if ((existing?.version ?? 0) !== input.expectedVersion) {
          throw new ClinicMedicalProfileConflictError();
        }
        await upsertProfile(trx, input.record);
        await insertAudit(trx, input.audit);
        const saved = await trx.query<ProfileRow>(
          `SELECT tenant_id, clinic_id, medicine_type, version,
                  last_idempotency_key, last_correlation_id, updated_by,
                  created_at, updated_at
             FROM clinic_medical_profile
            WHERE tenant_id = $1 AND clinic_id = $2`,
          [input.record.tenantId, input.record.clinicId],
        );
        const row = saved.rows[0];
        if (!row) {
          throw new ClinicMedicalProfileAuditWriteError();
        }
        return toRecord(row);
      });
    } catch (error) {
      if (
        error instanceof ClinicMedicalProfileConflictError ||
        error instanceof ClinicMedicalProfileClinicMissingError ||
        error instanceof ClinicMedicalProfileAuditWriteError
      ) {
        throw error;
      }
      throw new ClinicMedicalProfileAuditWriteError();
    }
  }
}

async function upsertProfile(
  database: SqlExecutor,
  record: ClinicMedicalProfileRecord,
): Promise<void> {
  await database.query(
    `INSERT INTO clinic_medical_profile (
      tenant_id, clinic_id, medicine_type, version,
      last_idempotency_key, last_correlation_id, updated_by,
      created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (tenant_id, clinic_id)
    DO UPDATE SET
      medicine_type = EXCLUDED.medicine_type,
      version = EXCLUDED.version,
      last_idempotency_key = EXCLUDED.last_idempotency_key,
      last_correlation_id = EXCLUDED.last_correlation_id,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at`,
    [
      record.tenantId,
      record.clinicId,
      record.medicineType,
      record.version,
      record.lastIdempotencyKey,
      record.lastCorrelationId,
      record.updatedBy,
      record.createdAt,
      record.updatedAt,
    ],
  );
}

async function insertAudit(
  database: SqlExecutor,
  audit: ClinicMedicalProfileAuditInput,
): Promise<void> {
  await database.query(
    `INSERT INTO clinic_medical_profile_audit_event (
      id, event_type, actor_id, actor_role, tenant_id, clinic_id,
      medicine_type, version, correlation_id, resource_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      randomUUID(),
      audit.eventType,
      audit.actorId,
      audit.actorRole,
      audit.tenantId,
      audit.clinicId,
      audit.medicineType,
      audit.version,
      audit.correlationId,
      audit.resourceHash,
    ],
  );
}
