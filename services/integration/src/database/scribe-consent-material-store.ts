import { createHash, randomUUID } from "node:crypto";
import {
  consentMaterialContentHash,
  validateApprovedConsentMaterial,
  type ApprovedConsentMaterial,
} from "../domain/clinical-scribe.js";
import type { RequestContext } from "../domain/patient.js";
import type {
  RegisterScribeConsentMaterialInput,
  ScribeConsentMaterialStore,
} from "../ports/clinical-scribe-consent-material.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

export class PostgresScribeConsentMaterialStore implements ScribeConsentMaterialStore {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async getApprovedMaterial(
    context: RequestContext,
  ): Promise<ApprovedConsentMaterial | undefined> {
    const result = await this.database.query<{
      material_version: string;
      display_text: string;
      content_sha256: string;
      approved_at: Date;
      expires_at: Date | null;
      synthetic_test_only: boolean;
    }>(
      `SELECT material_version, display_text, content_sha256, approved_at,
              expires_at, synthetic_test_only
       FROM clinical_scribe_consent_material
       WHERE tenant_id = $1 AND clinic_id = $2 AND status = 'APPROVED'`,
      [context.tenantId, context.clinicId],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    return {
      version: row.material_version,
      displayText: row.display_text,
      contentSha256: row.content_sha256,
      approvedAt: new Date(row.approved_at).toISOString(),
      ...(row.expires_at
        ? { expiresAt: new Date(row.expires_at).toISOString() }
        : {}),
      status: "APPROVED",
      syntheticTestOnly: row.synthetic_test_only,
    };
  }

  async register(
    input: RegisterScribeConsentMaterialInput,
  ): Promise<ApprovedConsentMaterial> {
    const contentSha256 = consentMaterialContentHash(input.displayText);
    const material = validateApprovedConsentMaterial(
      {
        version: input.version,
        displayText: input.displayText,
        contentSha256,
        approvedAt: input.at.toISOString(),
        status: "APPROVED",
        syntheticTestOnly: false,
      },
      input.at,
    );
    return this.database.transaction(async (transaction: SqlExecutor) => {
      const existing = await transaction.query<{ content_sha256: string }>(
        `SELECT content_sha256 FROM clinical_scribe_consent_material
         WHERE tenant_id = $1 AND clinic_id = $2 FOR UPDATE`,
        [input.tenantId, input.clinicId],
      );
      if (existing.rows[0]?.content_sha256 === contentSha256) {
        return material;
      }
      await transaction.query(
        `INSERT INTO clinical_scribe_consent_material (
           id, tenant_id, clinic_id, material_version, display_text,
           content_sha256, status, approved_at, actor_id
         ) VALUES ($1, $2, $3, $4, $5, $6, 'APPROVED', $7, $8)
         ON CONFLICT (tenant_id, clinic_id) DO UPDATE SET
           material_version = EXCLUDED.material_version,
           display_text = EXCLUDED.display_text,
           content_sha256 = EXCLUDED.content_sha256,
           approved_at = EXCLUDED.approved_at,
           actor_id = EXCLUDED.actor_id,
           synthetic_test_only = FALSE`,
        [
          randomUUID(),
          input.tenantId,
          input.clinicId,
          material.version,
          material.displayText,
          contentSha256,
          input.at.toISOString(),
          input.actorId,
        ],
      );
      const resourceHash = createHash("sha256")
        .update(
          [
            "SCRIBE_CONSENT_MATERIAL_REGISTERED",
            input.tenantId,
            input.clinicId,
            material.version,
            contentSha256,
            input.correlationId,
          ].join(":"),
        )
        .digest("hex");
      await transaction.query(
        `INSERT INTO clinic_scribe_runtime_audit_event (
           id, tenant_id, clinic_id, event_type, actor_id, actor_role,
           subject_ref, correlation_id, resource_hash
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          randomUUID(),
          input.tenantId,
          input.clinicId,
          "SCRIBE_CONSENT_MATERIAL_REGISTERED",
          input.actorId,
          "DOCTOR",
          material.version,
          input.correlationId,
          resourceHash,
        ],
      );
      return material;
    });
  }
}
