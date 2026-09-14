import { createHash, randomUUID } from "node:crypto";
import {
  nextPlatformClinicStatus,
  type PlatformClinicRecord,
  type PlatformClinicBindingProvenance,
  type PlatformClinicStatus,
} from "../domain/platform-clinic-lifecycle.js";
import {
  PlatformClinicRegistryAuditWriteError,
  PlatformClinicRegistryConflictError,
  type PlatformClinicRegistry,
} from "../ports/platform-clinic-registry.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface RegistryRow {
  tenant_id: string;
  clinic_id: string;
  tenant_display_name: string;
  clinic_display_name: string;
  timezone: string;
  status: PlatformClinicStatus;
  status_version: number;
  medplum_organization_ref: string | null;
  erp_company_ref: string | null;
  bindings_verified_at: Date | string | null;
  binding_provenance: PlatformClinicBindingProvenance;
  suspension_reason: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const SELECT_COLUMNS = `
  clinic.tenant_id, clinic.clinic_id,
  tenant.display_name AS tenant_display_name,
  clinic.display_name AS clinic_display_name, clinic.timezone, clinic.status,
  clinic.status_version, clinic.medplum_organization_ref,
  clinic.erp_company_ref, clinic.bindings_verified_at,
  clinic.binding_provenance, clinic.suspension_reason,
  clinic.created_at, clinic.updated_at`;

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function optionalIso(value: Date | string | null): string | null {
  return value ? asIso(value) : null;
}

function toRecord(row: RegistryRow): PlatformClinicRecord {
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    tenantDisplayName: row.tenant_display_name,
    clinicDisplayName: row.clinic_display_name,
    timezone: row.timezone,
    status: row.status,
    statusVersion: row.status_version,
    binding: {
      medplumOrganizationRef: row.medplum_organization_ref,
      erpCompanyRef: row.erp_company_ref,
      verifiedAt: optionalIso(row.bindings_verified_at),
      provenance: row.binding_provenance,
    },
    suspensionReason: row.suspension_reason,
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

export class PostgresPlatformClinicRegistry implements PlatformClinicRegistry {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async list(input: {
    actorId: string;
    correlationId: string;
  }): Promise<PlatformClinicRecord[]> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<RegistryRow>(
        `SELECT ${SELECT_COLUMNS}
           FROM platform_clinic_registry clinic
           JOIN platform_tenant_registry tenant
             ON tenant.tenant_id = clinic.tenant_id
          ORDER BY tenant.display_name, clinic.display_name`,
        [],
      );
      await this.audit(transaction, {
        eventType: "PLATFORM_CLINIC_DIRECTORY_VIEWED",
        actorId: input.actorId,
        tenantId: "GLOBAL",
        clinicId: "GLOBAL",
        subjectRef: `count:${result.rows.length}`,
        correlationId: input.correlationId,
      });
      return result.rows.map(toRecord);
    });
  }

  async find(input: {
    tenantId: string;
    clinicId: string;
  }): Promise<PlatformClinicRecord | undefined> {
    const result = await this.database.query<RegistryRow>(
      `SELECT ${SELECT_COLUMNS}
         FROM platform_clinic_registry clinic
         JOIN platform_tenant_registry tenant
           ON tenant.tenant_id = clinic.tenant_id
        WHERE clinic.tenant_id = $1 AND clinic.clinic_id = $2`,
      [input.tenantId, input.clinicId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : undefined;
  }

  async createTenantWithPrimaryClinic(input: {
    tenantId: string;
    clinicId: string;
    tenantDisplayName: string;
    clinicDisplayName: string;
    timezone: string;
    idempotencyKey: string;
    actorId: string;
    correlationId: string;
  }): Promise<{ clinic: PlatformClinicRecord; replayed: boolean }> {
    const idempotencyHash = createHash("sha256")
      .update(`${input.actorId}:${input.idempotencyKey}`)
      .digest("hex");
    return this.database.transaction(async (transaction) => {
      const replay = await transaction.query<RegistryRow>(
        `SELECT ${SELECT_COLUMNS}
           FROM platform_clinic_registry clinic
           JOIN platform_tenant_registry tenant
             ON tenant.tenant_id = clinic.tenant_id
          WHERE clinic.provisioning_idempotency_hash = $1`,
        [idempotencyHash],
      );
      if (replay.rows[0]) {
        return { clinic: toRecord(replay.rows[0]), replayed: true };
      }
      const conflict = await transaction.query(
        `SELECT 1 FROM platform_tenant_registry WHERE tenant_id = $1
         UNION ALL
         SELECT 1 FROM platform_clinic_registry
          WHERE tenant_id = $1 OR clinic_id = $2
         LIMIT 1`,
        [input.tenantId, input.clinicId],
      );
      if (conflict.rows[0]) {
        throw new PlatformClinicRegistryConflictError(
          "PLATFORM_TENANT_OR_CLINIC_ALREADY_EXISTS",
        );
      }
      await transaction.query(
        `INSERT INTO platform_tenant_registry (
           tenant_id, display_name, status, created_by, correlation_id
         ) VALUES ($1, $2, 'PENDING_CONFIGURATION', $3, $4)`,
        [
          input.tenantId,
          input.tenantDisplayName,
          input.actorId,
          input.correlationId,
        ],
      );
      await transaction.query(
        `INSERT INTO platform_clinic_registry (
           tenant_id, clinic_id, display_name, timezone, is_primary, status,
           provisioning_idempotency_hash, created_by, correlation_id
         ) VALUES ($1, $2, $3, $4, TRUE, 'PENDING_CONFIGURATION', $5, $6, $7)`,
        [
          input.tenantId,
          input.clinicId,
          input.clinicDisplayName,
          input.timezone,
          idempotencyHash,
          input.actorId,
          input.correlationId,
        ],
      );
      await this.audit(transaction, {
        eventType: "TENANT_PRIMARY_CLINIC_CREATED",
        actorId: input.actorId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        toStatus: "PENDING_CONFIGURATION",
        subjectRef: "tenant-and-primary-clinic",
        correlationId: input.correlationId,
      });
      const created = await this.locked(transaction, input);
      return { clinic: toRecord(created), replayed: false };
    });
  }

  async bindExternalSystems(input: {
    tenantId: string;
    clinicId: string;
    medplumOrganizationRef: string;
    erpCompanyRef: string;
    expectedVersion: number;
    actorId: string;
    correlationId: string;
  }): Promise<PlatformClinicRecord> {
    return this.database.transaction(async (transaction) => {
      const current = toRecord(await this.locked(transaction, input));
      this.assertVersion(current, input.expectedVersion);
      if (current.status !== "PENDING_CONFIGURATION") {
        throw new PlatformClinicRegistryConflictError(
          "CLINIC_BINDING_STATE_INVALID",
        );
      }
      const updated = await transaction.query<RegistryRow>(
        `UPDATE platform_clinic_registry clinic
            SET medplum_organization_ref = $3, erp_company_ref = $4,
                bindings_verified_at = NULL,
                binding_provenance = 'PLATFORM_MANAGED_UNVERIFIED',
                status_version = status_version + 1,
                updated_at = CURRENT_TIMESTAMP
           FROM platform_tenant_registry tenant
          WHERE clinic.tenant_id = tenant.tenant_id
            AND clinic.tenant_id = $1 AND clinic.clinic_id = $2
          RETURNING ${SELECT_COLUMNS}`,
        [
          input.tenantId,
          input.clinicId,
          input.medplumOrganizationRef,
          input.erpCompanyRef,
        ],
      );
      await this.audit(transaction, {
        eventType: "CLINIC_EXTERNAL_BINDINGS_RECORDED",
        actorId: input.actorId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        subjectRef: "external-bindings",
        correlationId: input.correlationId,
      });
      return toRecord(this.requireRow(updated.rows[0]));
    });
  }

  async verifyExternalBindings(input: {
    tenantId: string;
    clinicId: string;
    expectedVersion: number;
    verificationNote: string;
    actorId: string;
    correlationId: string;
  }): Promise<PlatformClinicRecord> {
    return this.database.transaction(async (transaction) => {
      const current = toRecord(await this.locked(transaction, input));
      this.assertVersion(current, input.expectedVersion);
      if (
        current.status !== "PENDING_CONFIGURATION" ||
        !current.binding.medplumOrganizationRef ||
        !current.binding.erpCompanyRef
      ) {
        throw new PlatformClinicRegistryConflictError(
          "CLINIC_EXTERNAL_BINDINGS_INCOMPLETE",
        );
      }
      const updated = await transaction.query<RegistryRow>(
        `UPDATE platform_clinic_registry clinic
            SET bindings_verified_at = CURRENT_TIMESTAMP,
                binding_provenance = 'PLATFORM_VERIFIED',
                status_version = status_version + 1,
                updated_at = CURRENT_TIMESTAMP
           FROM platform_tenant_registry tenant
          WHERE clinic.tenant_id = tenant.tenant_id
            AND clinic.tenant_id = $1 AND clinic.clinic_id = $2
          RETURNING ${SELECT_COLUMNS}`,
        [input.tenantId, input.clinicId],
      );
      await this.audit(transaction, {
        eventType: "CLINIC_EXTERNAL_BINDINGS_VERIFIED",
        actorId: input.actorId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        subjectRef: createHash("sha256")
          .update(input.verificationNote)
          .digest("hex"),
        correlationId: input.correlationId,
      });
      return toRecord(this.requireRow(updated.rows[0]));
    });
  }

  async transition(input: {
    tenantId: string;
    clinicId: string;
    transition: "ACTIVATE" | "SUSPEND" | "RESTORE";
    expectedVersion: number;
    reason: string;
    actorId: string;
    correlationId: string;
  }): Promise<PlatformClinicRecord> {
    return this.database.transaction(async (transaction) => {
      const current = toRecord(await this.locked(transaction, input));
      this.assertVersion(current, input.expectedVersion);
      let nextStatus: PlatformClinicStatus;
      try {
        nextStatus = nextPlatformClinicStatus(
          current.status,
          input.transition,
          current.binding,
        );
      } catch (error) {
        throw new PlatformClinicRegistryConflictError(
          error instanceof Error
            ? error.message
            : "CLINIC_LIFECYCLE_TRANSITION_INVALID",
        );
      }
      const suspensionReason =
        input.transition === "SUSPEND" ? input.reason : null;
      const updated = await transaction.query<RegistryRow>(
        `UPDATE platform_clinic_registry clinic
            SET status = $3, suspension_reason = $4,
                status_version = status_version + 1,
                updated_at = CURRENT_TIMESTAMP
           FROM platform_tenant_registry tenant
          WHERE clinic.tenant_id = tenant.tenant_id
            AND clinic.tenant_id = $1 AND clinic.clinic_id = $2
          RETURNING ${SELECT_COLUMNS}`,
        [input.tenantId, input.clinicId, nextStatus, suspensionReason],
      );
      await transaction.query(
        `UPDATE platform_tenant_registry
            SET status = $2, status_version = status_version + 1,
                updated_at = CURRENT_TIMESTAMP
          WHERE tenant_id = $1`,
        [input.tenantId, nextStatus],
      );
      await this.audit(transaction, {
        eventType: `CLINIC_${input.transition}`,
        actorId: input.actorId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        fromStatus: current.status,
        toStatus: nextStatus,
        subjectRef: createHash("sha256").update(input.reason).digest("hex"),
        correlationId: input.correlationId,
      });
      return toRecord(this.requireRow(updated.rows[0]));
    });
  }

  private async locked(
    transaction: SqlExecutor,
    input: { tenantId: string; clinicId: string },
  ): Promise<RegistryRow> {
    const result = await transaction.query<RegistryRow>(
      `SELECT ${SELECT_COLUMNS}
         FROM platform_clinic_registry clinic
         JOIN platform_tenant_registry tenant
           ON tenant.tenant_id = clinic.tenant_id
        WHERE clinic.tenant_id = $1 AND clinic.clinic_id = $2
        FOR UPDATE OF clinic`,
      [input.tenantId, input.clinicId],
    );
    if (!result.rows[0]) {
      throw new PlatformClinicRegistryConflictError(
        "PLATFORM_CLINIC_NOT_FOUND",
      );
    }
    return result.rows[0];
  }

  private assertVersion(
    current: PlatformClinicRecord,
    expectedVersion: number,
  ): void {
    if (current.statusVersion !== expectedVersion) {
      throw new PlatformClinicRegistryConflictError(
        "PLATFORM_CLINIC_VERSION_CONFLICT",
      );
    }
  }

  private requireRow(row: RegistryRow | undefined): RegistryRow {
    if (!row) throw new Error("Platform clinic update returned no row");
    return row;
  }

  private async audit(
    transaction: SqlExecutor,
    input: {
      eventType: string;
      actorId: string;
      tenantId: string;
      clinicId: string;
      subjectRef: string;
      correlationId: string;
      fromStatus?: string;
      toStatus?: string;
    },
  ): Promise<void> {
    const resourceHash = createHash("sha256")
      .update(
        [
          input.eventType,
          input.tenantId,
          input.clinicId,
          input.subjectRef,
          input.correlationId,
        ].join(":"),
      )
      .digest("hex");
    try {
      await transaction.query(
        `INSERT INTO platform_clinic_lifecycle_audit_event (
           id, event_type, actor_id, actor_role, tenant_id, clinic_id,
           from_status, to_status, subject_ref, correlation_id, resource_hash
         ) VALUES ($1,$2,$3,'PLATFORM_ADMIN',$4,$5,$6,$7,$8,$9,$10)`,
        [
          randomUUID(),
          input.eventType,
          input.actorId,
          input.tenantId,
          input.clinicId,
          input.fromStatus ?? null,
          input.toStatus ?? null,
          input.subjectRef,
          input.correlationId,
          resourceHash,
        ],
      );
    } catch {
      throw new PlatformClinicRegistryAuditWriteError();
    }
  }
}
