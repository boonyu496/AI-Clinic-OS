import { createHash, randomUUID } from "node:crypto";
import { sealProviderSecret } from "../domain/scribe-runtime-policy.js";
import type {
  AssignClinicCapabilityInput,
  ClinicCapabilityStatusView,
  PlatformClinicDirectoryEntry,
  ProviderSecretCustody,
  ProviderSecretStatus,
  PutPlatformProviderSecretInput,
  PutProviderSecretResult,
} from "../ports/provider-secret-custody.js";
import {
  ProviderSecretAuditWriteError,
  ProviderSecretConflictError,
} from "../ports/provider-secret-custody.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface CapabilityJoinRow {
  secret_kind: string;
  capability_status: string | null;
  display_name: string | null;
  version: number | null;
  updated_at: Date | string | null;
  platform_status: string | null;
}

function asIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function viewFromRow(
  kind: PutPlatformProviderSecretInput["kind"],
  row: CapabilityJoinRow | undefined,
): ClinicCapabilityStatusView {
  if (!row?.capability_status) {
    return {
      kind,
      state: "UNAVAILABLE",
      vendorDisplayName: null,
      version: null,
      updatedAt: null,
    };
  }
  if (row.capability_status === "DISABLED" || row.platform_status !== "ACTIVE") {
    return {
      kind,
      state: "DISABLED",
      vendorDisplayName: row.display_name,
      version: row.version,
      updatedAt: asIso(row.updated_at),
    };
  }
  return {
    kind,
    state: "AVAILABLE",
    vendorDisplayName: row.display_name,
    version: row.version,
    updatedAt: asIso(row.updated_at),
  };
}

export class PostgresProviderSecretCustody implements ProviderSecretCustody {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async getStatus(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ProviderSecretStatus> {
    const rows = await this.loadCapabilityRows(scope);
    const asr = viewFromRow(
      "ASR_TRANSCRIPTION",
      rows.find((row) => row.secret_kind === "ASR_TRANSCRIPTION"),
    );
    const llm = viewFromRow(
      "LLM_NOTE_DRAFT",
      rows.find((row) => row.secret_kind === "LLM_NOTE_DRAFT"),
    );
    return {
      asrConfigured: asr.state === "AVAILABLE",
      llmConfigured: llm.state === "AVAILABLE",
      asr,
      llm,
    };
  }

  async hasConfiguredSecret(
    scope: { tenantId: string; clinicId: string },
    kind: PutPlatformProviderSecretInput["kind"],
  ): Promise<boolean> {
    const status = await this.getStatus(scope);
    return kind === "ASR_TRANSCRIPTION"
      ? status.asrConfigured
      : status.llmConfigured;
  }

  async putPlatformSecret(
    input: PutPlatformProviderSecretInput,
  ): Promise<PutProviderSecretResult> {
    const sealed = sealProviderSecret(input.payload, input.wrappingKeyHex);
    return this.database.transaction(async (transaction: SqlExecutor) => {
      const current = await transaction.query<{
        id: string;
        version: number;
      }>(
        `SELECT id, version FROM platform_provider_secret
         WHERE tenant_id = $1 AND secret_kind = $2
         FOR UPDATE`,
        [input.tenantId, input.kind],
      );
      const version = (current.rows[0]?.version ?? 0) + 1;
      const secretId = current.rows[0]?.id ?? randomUUID();
      await transaction.query(
        `INSERT INTO platform_provider_secret (
           id, tenant_id, secret_kind, vendor, display_name, processing_region,
           secret_ciphertext, secret_iv, secret_auth_tag, version, status,
           actor_id, correlation_id
         ) VALUES ($1, $2, $3, $4, $5, 'CN', $6, $7, $8, $9, 'ACTIVE', $10, $11)
         ON CONFLICT (tenant_id, secret_kind) DO UPDATE SET
           vendor = EXCLUDED.vendor,
           display_name = EXCLUDED.display_name,
           secret_ciphertext = EXCLUDED.secret_ciphertext,
           secret_iv = EXCLUDED.secret_iv,
           secret_auth_tag = EXCLUDED.secret_auth_tag,
           version = EXCLUDED.version,
           status = 'ACTIVE',
           actor_id = EXCLUDED.actor_id,
           correlation_id = EXCLUDED.correlation_id,
           created_at = CURRENT_TIMESTAMP`,
        [
          secretId,
          input.tenantId,
          input.kind,
          input.vendor,
          input.displayName,
          sealed.ciphertext,
          sealed.iv,
          sealed.authTag,
          version,
          input.actorId,
          input.correlationId,
        ],
      );
      let assigned = false;
      if (input.assignClinicId) {
        await this.writeAssignment(transaction, {
          tenantId: input.tenantId,
          clinicId: input.assignClinicId,
          kind: input.kind,
          platformSecretId: secretId,
          actorId: input.actorId,
          correlationId: input.correlationId,
        });
        assigned = true;
      }
      await this.writeAudit(transaction, {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "PROVIDER_SECRET_CONFIGURED",
        actorId: input.actorId,
        subjectRef: `${input.kind}:${version}`,
        correlationId: input.correlationId,
      });
      if (assigned && input.assignClinicId) {
        await this.writeAudit(transaction, {
          tenantId: input.tenantId,
          clinicId: input.assignClinicId,
          eventType: "CLINIC_CAPABILITY_ASSIGNED",
          actorId: input.actorId,
          subjectRef: `${input.kind}:${version}`,
          correlationId: input.correlationId,
        });
      }
      return {
        kind: input.kind,
        configured: true as const,
        version,
        assigned,
      };
    });
  }

  async assignClinicCapability(
    input: AssignClinicCapabilityInput,
  ): Promise<ClinicCapabilityStatusView> {
    return this.database.transaction(async (transaction: SqlExecutor) => {
      const platform = await transaction.query<{
        id: string;
        version: number;
        display_name: string;
        created_at: Date;
      }>(
        `SELECT id, version, display_name, created_at
         FROM platform_provider_secret
         WHERE tenant_id = $1 AND secret_kind = $2 AND status = 'ACTIVE'
         FOR UPDATE`,
        [input.tenantId, input.kind],
      );
      const secret = platform.rows[0];
      if (!secret) {
        throw new ProviderSecretConflictError("PLATFORM_SECRET_NOT_CONFIGURED");
      }
      await this.writeAssignment(transaction, {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        kind: input.kind,
        platformSecretId: secret.id,
        actorId: input.actorId,
        correlationId: input.correlationId,
      });
      await this.writeAudit(transaction, {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "CLINIC_CAPABILITY_ASSIGNED",
        actorId: input.actorId,
        subjectRef: `${input.kind}:${secret.version}`,
        correlationId: input.correlationId,
      });
      return {
        kind: input.kind,
        state: "AVAILABLE" as const,
        vendorDisplayName: secret.display_name,
        version: secret.version,
        updatedAt: asIso(secret.created_at),
      };
    });
  }

  async listPlatformClinics(input: {
    tenantId: string;
    clinicIds: readonly string[];
    actorId: string;
    correlationId: string;
  }): Promise<PlatformClinicDirectoryEntry[]> {
    return this.database.transaction(async (transaction: SqlExecutor) => {
      await this.writeAudit(transaction, {
        tenantId: input.tenantId,
        clinicId: input.clinicIds[0] ?? "unscoped",
        eventType: "PLATFORM_CLINIC_DIRECTORY_VIEWED",
        actorId: input.actorId,
        subjectRef: `clinics:${input.clinicIds.length}`,
        correlationId: input.correlationId,
      });
      const entries: PlatformClinicDirectoryEntry[] = [];
      for (const clinicId of input.clinicIds) {
        const rows = await this.loadCapabilityRows(
          { tenantId: input.tenantId, clinicId },
          transaction,
        );
        entries.push({
          tenantId: input.tenantId,
          clinicId,
          asr: viewFromRow(
            "ASR_TRANSCRIPTION",
            rows.find((row) => row.secret_kind === "ASR_TRANSCRIPTION"),
          ),
          llm: viewFromRow(
            "LLM_NOTE_DRAFT",
            rows.find((row) => row.secret_kind === "LLM_NOTE_DRAFT"),
          ),
        });
      }
      return entries;
    });
  }

  private async loadCapabilityRows(
    scope: { tenantId: string; clinicId: string },
    executor: SqlExecutor = this.database,
  ): Promise<CapabilityJoinRow[]> {
    const result = await executor.query<CapabilityJoinRow>(
      `SELECT
         kind.secret_kind,
         assignment.status AS capability_status,
         platform.display_name,
         platform.version,
         platform.created_at AS updated_at,
         platform.status AS platform_status
       FROM (VALUES ('ASR_TRANSCRIPTION'), ('LLM_NOTE_DRAFT')) AS kind(secret_kind)
       LEFT JOIN clinic_provider_capability assignment
         ON assignment.tenant_id = $1
        AND assignment.clinic_id = $2
        AND assignment.secret_kind = kind.secret_kind
       LEFT JOIN platform_provider_secret platform
         ON platform.id = assignment.platform_secret_id`,
      [scope.tenantId, scope.clinicId],
    );
    return result.rows;
  }

  private async writeAssignment(
    transaction: SqlExecutor,
    input: {
      tenantId: string;
      clinicId: string;
      kind: PutPlatformProviderSecretInput["kind"];
      platformSecretId: string;
      actorId: string;
      correlationId: string;
    },
  ): Promise<void> {
    await transaction.query(
      `INSERT INTO clinic_provider_capability (
         id, tenant_id, clinic_id, secret_kind, platform_secret_id,
         status, actor_id, correlation_id
       ) VALUES ($1, $2, $3, $4, $5, 'AVAILABLE', $6, $7)
       ON CONFLICT (tenant_id, clinic_id, secret_kind) DO UPDATE SET
         platform_secret_id = EXCLUDED.platform_secret_id,
         status = 'AVAILABLE',
         actor_id = EXCLUDED.actor_id,
         correlation_id = EXCLUDED.correlation_id,
         assigned_at = CURRENT_TIMESTAMP`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        input.kind,
        input.platformSecretId,
        input.actorId,
        input.correlationId,
      ],
    );
  }

  private async writeAudit(
    transaction: SqlExecutor,
    input: {
      tenantId: string;
      clinicId: string;
      eventType: string;
      actorId: string;
      subjectRef: string;
      correlationId: string;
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
        `INSERT INTO clinic_scribe_runtime_audit_event (
           id, tenant_id, clinic_id, event_type, actor_id, actor_role,
           subject_ref, correlation_id, resource_hash
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          randomUUID(),
          input.tenantId,
          input.clinicId,
          input.eventType,
          input.actorId,
          "PLATFORM_ADMIN",
          input.subjectRef,
          input.correlationId,
          resourceHash,
        ],
      );
    } catch {
      throw new ProviderSecretAuditWriteError();
    }
  }
}
