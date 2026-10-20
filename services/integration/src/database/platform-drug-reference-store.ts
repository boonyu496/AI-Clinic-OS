import { createHash, randomUUID } from "node:crypto";
import {
  createClinicDrugRegimenOverlay,
  normalizePlatformDrugReference,
  readClinicDrugRegimenOverlay,
  readPlatformDrugReference,
  type PlatformDrugReference,
} from "../domain/platform-drug-reference.js";
import { AppError } from "../errors.js";
import type {
  PlatformDrugReferenceCallInput,
  PlatformDrugReferenceCallResult,
  PlatformDrugReferenceOverlayReadInput,
  PlatformDrugReferenceOverlayReadResult,
  PlatformDrugReferenceOverlayWriteInput,
  PlatformDrugReferenceOverlayWriteResult,
  PlatformDrugReferenceStore,
} from "../ports/platform-drug-reference-store.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

type ReferenceRow = {
  reference_id: string;
  approval_number: string;
  generic_name: string;
  dosage_form: string;
  strength: string;
  manufacturer: string;
  content_sha256: string | null;
  knowledge_scope: PlatformDrugReference["knowledgeScope"] | null;
  source_kind: PlatformDrugReference["sourceKind"] | null;
  version_label: string | null;
  instruction_text: string | null;
  license_status: PlatformDrugReference["licenseStatus"] | null;
  valid_until: Date | string | null;
  publication_status: PlatformDrugReference["publicationStatus"] | null;
  review_status: PlatformDrugReference["reviewStatus"] | null;
};

type ReadRow = {
  id: string;
  reference_id: string;
  tenant_id: string;
  clinic_id: string;
  practitioner_id: string;
  practitioner_reference: string | null;
  encounter_id: string;
  read_at: Date;
  operation_id: string | null;
  payload_hash: string | null;
  version_label: string | null;
  clinically_usable: boolean | null;
};

type OverlayRow = {
  overlay_id: string;
  reference_id: string;
  tenant_id: string;
  clinic_id: string;
  indication: string;
  dose: string;
  route: string;
  operation_id: string | null;
  payload_hash: string | null;
  platform_version_label: string | null;
};

function iso(value: Date | string | null): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function hashPayload(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function mapReference(row: ReferenceRow): PlatformDrugReference {
  return normalizePlatformDrugReference({
    referenceId: row.reference_id,
    approvalNumber: row.approval_number,
    genericName: row.generic_name,
    dosageForm: row.dosage_form,
    strength: row.strength,
    manufacturer: row.manufacturer,
    contentSha256: row.content_sha256,
    ...(row.knowledge_scope ? { knowledgeScope: row.knowledge_scope } : {}),
    ...(row.source_kind ? { sourceKind: row.source_kind } : {}),
    versionLabel: row.version_label,
    instructionText: row.instruction_text,
    ...(row.license_status ? { licenseStatus: row.license_status } : {}),
    validUntil: iso(row.valid_until),
    ...(row.publication_status
      ? { publicationStatus: row.publication_status }
      : {}),
    ...(row.review_status ? { reviewStatus: row.review_status } : {}),
  });
}

async function insertAudit(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    operationId: string;
    action: string;
    referenceId: string | null;
    actorId: string;
    practitionerReference: string;
    encounterId: string | null;
    payloadHash: string;
    correlationId: string;
  },
): Promise<void> {
  await sql.query(
    `INSERT INTO platform_drug_reference_audit (
      id, tenant_id, clinic_id, operation_id, action, reference_id,
      actor_id, practitioner_reference, encounter_id, payload_hash, correlation_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.operationId,
      input.action,
      input.referenceId,
      input.actorId,
      input.practitionerReference,
      input.encounterId,
      input.payloadHash,
      input.correlationId,
    ],
  );
}

export class PostgresPlatformDrugReferenceStore
  implements PlatformDrugReferenceStore
{
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async list(): Promise<readonly PlatformDrugReference[]> {
    const { rows } = await this.database.query<ReferenceRow>(
      `SELECT reference_id, approval_number, generic_name, dosage_form, strength,
              manufacturer, content_sha256, knowledge_scope, source_kind,
              version_label, instruction_text, license_status, valid_until,
              publication_status, review_status
         FROM platform_drug_reference
         ORDER BY approval_number ASC, reference_id ASC`,
      [],
    );
    return rows.map(mapReference);
  }

  private async loadReference(
    sql: SqlExecutor,
    referenceId: string,
  ): Promise<PlatformDrugReference | undefined> {
    const { rows } = await sql.query<ReferenceRow>(
      `SELECT reference_id, approval_number, generic_name, dosage_form, strength,
              manufacturer, content_sha256, knowledge_scope, source_kind,
              version_label, instruction_text, license_status, valid_until,
              publication_status, review_status
         FROM platform_drug_reference
        WHERE reference_id = $1`,
      [referenceId],
    );
    const row = rows[0];
    return row ? mapReference(row) : undefined;
  }

  async recordCall(
    input: PlatformDrugReferenceCallInput,
  ): Promise<PlatformDrugReferenceCallResult> {
    const payload = hashPayload({
      referenceId: input.referenceId,
      practitionerReference: input.practitionerReference,
      encounterId: input.encounterId,
      readAt: input.readAt,
    });
    try {
      return await this.database.transaction(async (sql) => {
        const prior = await sql.query<ReadRow>(
          `SELECT id, reference_id, tenant_id, clinic_id, practitioner_id,
                  practitioner_reference, encounter_id, read_at, operation_id,
                  payload_hash, version_label, clinically_usable
             FROM platform_drug_reference_read
            WHERE tenant_id = $1 AND clinic_id = $2 AND operation_id = $3`,
          [input.tenantId, input.clinicId, input.operationId],
        );
        const existing = prior.rows[0];
        if (existing) {
          if (existing.payload_hash && existing.payload_hash !== payload) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
              message: "同一操作号已用于不同调用内容。",
            };
          }
          const reference = await this.loadReference(sql, existing.reference_id);
          if (!reference) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_NOT_FOUND",
              message: "平台药品参考不存在。",
            };
          }
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            operationId: input.operationId,
            action: "CALL_REPLAYED",
            referenceId: existing.reference_id,
            actorId: input.actorId,
            practitionerReference: input.practitionerReference,
            encounterId: input.encounterId,
            payloadHash: payload,
            correlationId: input.correlationId,
          });
          return {
            ok: true as const,
            reference,
            read: {
              id: existing.id,
              referenceId: existing.reference_id,
              tenantId: existing.tenant_id,
              clinicId: existing.clinic_id,
              practitionerId: existing.practitioner_id,
              practitionerReference:
                existing.practitioner_reference ?? input.practitionerReference,
              encounterId: existing.encounter_id,
              readAt: existing.read_at.toISOString(),
              versionLabel: existing.version_label,
              clinicallyUsable: Boolean(existing.clinically_usable),
            },
            replayed: true,
            clinicallyUsable: Boolean(existing.clinically_usable),
          };
        }

        const reference = await this.loadReference(sql, input.referenceId);
        if (!reference) {
          return {
            ok: false as const,
            code: "PLATFORM_REFERENCE_NOT_FOUND",
            message: "平台药品参考不存在。",
          };
        }
        const domain = readPlatformDrugReference({
          reference,
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          practitionerId: input.practitionerId,
          practitionerReference: input.practitionerReference,
          encounterId: input.encounterId,
          readAt: input.readAt,
        });
        if (!domain.ok) return domain;

        const id = randomUUID();
        await sql.query(
          `INSERT INTO platform_drug_reference_read (
             id, reference_id, tenant_id, clinic_id, practitioner_id, encounter_id,
             read_at, operation_id, actor_id, practitioner_reference, correlation_id,
             payload_hash, version_label, clinically_usable
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            id,
            domain.read.referenceId,
            domain.read.tenantId,
            domain.read.clinicId,
            domain.read.practitionerId,
            domain.read.encounterId,
            domain.read.readAt,
            input.operationId,
            input.actorId,
            domain.read.practitionerReference,
            input.correlationId,
            payload,
            domain.read.versionLabel,
            domain.read.clinicallyUsable,
          ],
        );
        await insertAudit(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "CALL_RECORDED",
          referenceId: domain.read.referenceId,
          actorId: input.actorId,
          practitionerReference: input.practitionerReference,
          encounterId: input.encounterId,
          payloadHash: payload,
          correlationId: input.correlationId,
        });
        return {
          ok: true as const,
          reference: domain.reference,
          read: { id, ...domain.read },
          replayed: false,
          clinicallyUsable: domain.read.clinicallyUsable,
        };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        throw new AppError(
          503,
          "PLATFORM_REFERENCE_OUTCOME_UNKNOWN",
          "平台药品参考调用结果待核实，请保留原操作号核对。",
          true,
        );
      }
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "PLATFORM_REFERENCE_AUDIT_UNAVAILABLE",
        "平台药品参考调用或必需审计暂不可用。",
        false,
      );
    }
  }

  async saveOverlay(
    input: PlatformDrugReferenceOverlayWriteInput,
  ): Promise<PlatformDrugReferenceOverlayWriteResult> {
    const payload = hashPayload({
      referenceId: input.referenceId,
      indication: input.indication,
      dose: input.dose,
      route: input.route,
    });
    try {
      return await this.database.transaction(async (sql) => {
        const prior = await sql.query<OverlayRow>(
          `SELECT overlay_id, reference_id, tenant_id, clinic_id, indication,
                  dose, route, operation_id, payload_hash, platform_version_label
             FROM clinic_drug_regimen_overlay
            WHERE tenant_id = $1 AND clinic_id = $2 AND operation_id = $3`,
          [input.tenantId, input.clinicId, input.operationId],
        );
        const existing = prior.rows[0];
        if (existing) {
          if (existing.payload_hash && existing.payload_hash !== payload) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
              message: "同一操作号已用于不同诊所用法。",
            };
          }
          const reference = await this.loadReference(sql, existing.reference_id);
          if (!reference) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_NOT_FOUND",
              message: "平台药品参考不存在。",
            };
          }
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            operationId: input.operationId,
            action: "OVERLAY_SAVE_REPLAYED",
            referenceId: existing.reference_id,
            actorId: input.actorId,
            practitionerReference: input.practitionerReference,
            encounterId: null,
            payloadHash: payload,
            correlationId: input.correlationId,
          });
          return {
            ok: true as const,
            reference,
            overlay: {
              overlayId: existing.overlay_id,
              platformReferenceId: existing.reference_id,
              tenantId: existing.tenant_id,
              clinicId: existing.clinic_id,
              indication: existing.indication,
              dose: existing.dose,
              route: existing.route,
              platformVersionLabel: existing.platform_version_label,
            },
            replayed: true,
          };
        }

        const reference = await this.loadReference(sql, input.referenceId);
        if (!reference) {
          return {
            ok: false as const,
            code: "PLATFORM_REFERENCE_NOT_FOUND",
            message: "平台药品参考不存在。",
          };
        }
        const domain = createClinicDrugRegimenOverlay({
          overlayId: input.overlayId,
          reference,
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          indication: input.indication,
          dose: input.dose,
          route: input.route,
        });
        if (!domain.ok) return domain;

        await sql.query(
          `INSERT INTO clinic_drug_regimen_overlay (
             overlay_id, reference_id, tenant_id, clinic_id, indication, dose, route,
             operation_id, actor_id, practitioner_reference, correlation_id,
             payload_hash, platform_version_label
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           ON CONFLICT (tenant_id, clinic_id, reference_id) DO UPDATE SET
             overlay_id = EXCLUDED.overlay_id,
             indication = EXCLUDED.indication,
             dose = EXCLUDED.dose,
             route = EXCLUDED.route,
             operation_id = EXCLUDED.operation_id,
             actor_id = EXCLUDED.actor_id,
             practitioner_reference = EXCLUDED.practitioner_reference,
             correlation_id = EXCLUDED.correlation_id,
             payload_hash = EXCLUDED.payload_hash,
             platform_version_label = EXCLUDED.platform_version_label`,
          [
            domain.overlay.overlayId,
            domain.overlay.platformReferenceId,
            domain.overlay.tenantId,
            domain.overlay.clinicId,
            domain.overlay.indication,
            domain.overlay.dose,
            domain.overlay.route,
            input.operationId,
            input.actorId,
            input.practitionerReference,
            input.correlationId,
            payload,
            domain.overlay.platformVersionLabel,
          ],
        );
        await insertAudit(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_SAVED",
          referenceId: domain.overlay.platformReferenceId,
          actorId: input.actorId,
          practitionerReference: input.practitionerReference,
          encounterId: null,
          payloadHash: payload,
          correlationId: input.correlationId,
        });
        return {
          ok: true as const,
          reference: domain.reference,
          overlay: domain.overlay,
          replayed: false,
        };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        throw new AppError(
          503,
          "PLATFORM_REFERENCE_OUTCOME_UNKNOWN",
          "诊所用法保存结果待核实，请保留原操作号核对。",
          true,
        );
      }
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "PLATFORM_REFERENCE_AUDIT_UNAVAILABLE",
        "诊所用法保存或必需审计暂不可用。",
        false,
      );
    }
  }

  async readOverlay(
    input: PlatformDrugReferenceOverlayReadInput,
  ): Promise<PlatformDrugReferenceOverlayReadResult> {
    const payload = hashPayload({
      referenceId: input.referenceId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
    });
    try {
      return await this.database.transaction(async (sql) => {
        const { rows } = await sql.query<OverlayRow>(
          `SELECT overlay_id, reference_id, tenant_id, clinic_id, indication,
                  dose, route, operation_id, payload_hash, platform_version_label
             FROM clinic_drug_regimen_overlay
            WHERE tenant_id = $1 AND clinic_id = $2 AND reference_id = $3`,
          [input.tenantId, input.clinicId, input.referenceId],
        );
        const row = rows[0];
        if (!row) {
          return {
            ok: false as const,
            code: "CLINIC_OVERLAY_NOT_FOUND",
            message: "本诊所没有这条用法。",
          };
        }
        const domain = readClinicDrugRegimenOverlay({
          overlay: {
            overlayId: row.overlay_id,
            platformReferenceId: row.reference_id,
            tenantId: row.tenant_id,
            clinicId: row.clinic_id,
            indication: row.indication,
            dose: row.dose,
            route: row.route,
            platformVersionLabel: row.platform_version_label,
          },
          tenantId: input.tenantId,
          clinicId: input.clinicId,
        });
        if (!domain.ok) return domain;
        await insertAudit(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_READ",
          referenceId: row.reference_id,
          actorId: input.actorId,
          practitionerReference: input.practitionerReference,
          encounterId: null,
          payloadHash: payload,
          correlationId: input.correlationId,
        });
        return { ok: true as const, overlay: domain.overlay, replayed: false };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "PLATFORM_REFERENCE_AUDIT_UNAVAILABLE",
        "诊所用法读取或必需审计暂不可用。",
        false,
      );
    }
  }
}
