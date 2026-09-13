import { createHash, randomUUID } from "node:crypto";
import {
  evaluateProviderSecretSubmission,
  sealProviderSecret,
} from "../domain/scribe-runtime-policy.js";
import type {
  ProviderSecretCustody,
  ProviderSecretStatus,
  PutProviderSecretInput,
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

export class PostgresProviderSecretCustody implements ProviderSecretCustody {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async getStatus(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ProviderSecretStatus> {
    const result = await this.database.query<{ secret_kind: string }>(
      `SELECT secret_kind FROM clinic_provider_secret
       WHERE tenant_id = $1 AND clinic_id = $2`,
      [scope.tenantId, scope.clinicId],
    );
    const kinds = new Set(result.rows.map((row) => row.secret_kind));
    return {
      asrConfigured: kinds.has("ASR_TRANSCRIPTION"),
      llmConfigured: kinds.has("LLM_NOTE_DRAFT"),
    };
  }

  async hasConfiguredSecret(
    scope: { tenantId: string; clinicId: string },
    kind: PutProviderSecretInput["kind"],
  ): Promise<boolean> {
    const result = await this.database.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM clinic_provider_secret
         WHERE tenant_id = $1 AND clinic_id = $2 AND secret_kind = $3
       ) AS present`,
      [scope.tenantId, scope.clinicId, kind],
    );
    return Boolean(result.rows[0]?.present);
  }

  async putSecret(
    input: PutProviderSecretInput,
  ): Promise<PutProviderSecretResult> {
    const evaluation = evaluateProviderSecretSubmission({
      kind: input.kind,
      secret: input.secret,
      processingRegion: "CN",
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new ProviderSecretConflictError(evaluation.reason);
    }
    const sealed = sealProviderSecret(input.secret, input.wrappingKeyHex);
    return this.database.transaction(async (transaction: SqlExecutor) => {
      const current = await transaction.query<{ version: number }>(
        `SELECT version FROM clinic_provider_secret
         WHERE tenant_id = $1 AND clinic_id = $2 AND secret_kind = $3
         FOR UPDATE`,
        [input.tenantId, input.clinicId, evaluation.kind],
      );
      const version = (current.rows[0]?.version ?? 0) + 1;
      await transaction.query(
        `INSERT INTO clinic_provider_secret (
           id, tenant_id, clinic_id, secret_kind, processing_region,
           secret_ciphertext, secret_iv, secret_auth_tag, version,
           actor_id, correlation_id
         ) VALUES ($1, $2, $3, $4, 'CN', $5, $6, $7, $8, $9, $10)
         ON CONFLICT (tenant_id, clinic_id, secret_kind) DO UPDATE SET
           secret_ciphertext = EXCLUDED.secret_ciphertext,
           secret_iv = EXCLUDED.secret_iv,
           secret_auth_tag = EXCLUDED.secret_auth_tag,
           version = EXCLUDED.version,
           actor_id = EXCLUDED.actor_id,
           correlation_id = EXCLUDED.correlation_id,
           created_at = CURRENT_TIMESTAMP`,
        [
          randomUUID(),
          input.tenantId,
          input.clinicId,
          evaluation.kind,
          sealed.ciphertext,
          sealed.iv,
          sealed.authTag,
          version,
          input.actorId,
          input.correlationId,
        ],
      );
      const resourceHash = createHash("sha256")
        .update(
          [
            "PROVIDER_SECRET_CONFIGURED",
            input.tenantId,
            input.clinicId,
            evaluation.kind,
            String(version),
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
            "PROVIDER_SECRET_CONFIGURED",
            input.actorId,
            "CLINIC_ADMIN",
            evaluation.kind,
            input.correlationId,
            resourceHash,
          ],
        );
      } catch {
        throw new ProviderSecretAuditWriteError();
      }
      return { kind: evaluation.kind, configured: true as const, version };
    });
  }
}
