import { createHash, randomUUID } from "node:crypto";
import {
  createClinicDrugRegimenOverlay,
  normalizePlatformDrugReference,
  platformCallOperationPayload,
  platformOverlayWriteOperationPayload,
  readClinicDrugRegimenOverlay,
  readPlatformDrugReference,
  type ClinicDrugRegimenOverlay,
  type PlatformDrugReference,
} from "../domain/platform-drug-reference.js";
import {
  isPlatformInstructionCurrentlyEligible,
  type PlatformEligibilityEventKind,
} from "../domain/platform-knowledge-scope.js";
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

type IdentityRow = {
  reference_id: string;
  approval_number: string;
  generic_name: string;
  dosage_form: string;
  strength: string;
  manufacturer: string;
  content_sha256: string | null;
};

type VersionRow = {
  version_id: string;
  reference_id: string;
  version_label: string;
  source_kind: NonNullable<PlatformDrugReference["sourceKind"]>;
  instruction_text: string | null;
  content_sha256: string;
  source_uri: string | null;
  source_locator: string | null;
  license_kind: string;
  license_scope: NonNullable<PlatformDrugReference["licenseScope"]> | null;
  license_reference: string | null;
  license_status: NonNullable<PlatformDrugReference["licenseStatus"]>;
  valid_until: Date | string | null;
  review_status: NonNullable<PlatformDrugReference["reviewStatus"]>;
  publication_status: NonNullable<PlatformDrugReference["publicationStatus"]>;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
  imported_by?: string | null;
};

type EligibilityRow = {
  event_kind: PlatformEligibilityEventKind;
  effective_at: Date | string;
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
  actor_id: string | null;
  payload_hash: string | null;
  version_label: string | null;
  version_id: string | null;
  pinned_content_sha256: string | null;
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
  platform_version_label: string | null;
};

type ReceiptRow = {
  actor_id: string;
  payload_hash: string;
  result_json: unknown;
};

function iso(value: Date | string | null): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function hashPayload(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function mapIdentity(row: IdentityRow): PlatformDrugReference {
  return normalizePlatformDrugReference({
    referenceId: row.reference_id,
    approvalNumber: row.approval_number,
    genericName: row.generic_name,
    dosageForm: row.dosage_form,
    strength: row.strength,
    manufacturer: row.manufacturer,
    contentSha256: row.content_sha256,
  });
}

function mapWithVersion(
  identity: IdentityRow,
  version: VersionRow | undefined,
  currentlyEligible = true,
): PlatformDrugReference {
  const base = mapIdentity(identity);
  if (!version) return base;
  return normalizePlatformDrugReference({
    ...base,
    sourceKind: version.source_kind,
    versionLabel: version.version_label,
    instructionText: version.instruction_text,
    contentSha256: version.content_sha256,
    licenseStatus: version.license_status,
    licenseKind: version.license_kind,
    licenseScope: version.license_scope ?? "UNKNOWN",
    licenseReference: version.license_reference,
    validUntil: iso(version.valid_until),
    publicationStatus: version.publication_status,
    reviewStatus: version.review_status,
    sourceUri: version.source_uri,
    sourceLocator: version.source_locator,
    importedBy: version.imported_by ?? null,
    reviewedBy: version.reviewed_by,
    reviewedAt: iso(version.reviewed_at),
    currentlyEligible,
  });
}

async function lockOperation(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    operationId: string;
    action: string;
  },
): Promise<void> {
  await sql.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    JSON.stringify([
      input.tenantId,
      input.clinicId,
      input.operationId,
      input.action,
    ]),
  ]);
}

async function loadEligibility(
  sql: SqlExecutor,
  versionId: string,
  nowIso: string,
): Promise<boolean> {
  const { rows } = await sql.query<EligibilityRow>(
    `SELECT event_kind, effective_at
       FROM platform_drug_instruction_eligibility_event
      WHERE version_id = $1
      ORDER BY effective_at ASC, created_at ASC`,
    [versionId],
  );
  return isPlatformInstructionCurrentlyEligible(
    rows.map((row) => ({
      eventKind: row.event_kind,
      effectiveAt: iso(row.effective_at) ?? "",
    })),
    nowIso,
  );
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

async function loadReceipt(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    operationId: string;
    action: string;
  },
): Promise<ReceiptRow | undefined> {
  const { rows } = await sql.query<ReceiptRow>(
    `SELECT actor_id, payload_hash, result_json
       FROM platform_drug_reference_operation_receipt
      WHERE tenant_id = $1 AND clinic_id = $2 AND operation_id = $3 AND action = $4`,
    [input.tenantId, input.clinicId, input.operationId, input.action],
  );
  return rows[0];
}

async function insertReceipt(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    operationId: string;
    action: string;
    actorId: string;
    payloadHash: string;
    result: unknown;
  },
): Promise<void> {
  await sql.query(
    `INSERT INTO platform_drug_reference_operation_receipt (
      id, tenant_id, clinic_id, operation_id, action, actor_id, payload_hash, result_json
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.operationId,
      input.action,
      input.actorId,
      input.payloadHash,
      JSON.stringify(input.result),
    ],
  );
}

export class PostgresPlatformDrugReferenceStore
  implements PlatformDrugReferenceStore
{
  constructor(private readonly database: TransactionalSqlExecutor) {}

  private async loadIdentity(
    sql: SqlExecutor,
    referenceId: string,
  ): Promise<IdentityRow | undefined> {
    const { rows } = await sql.query<IdentityRow>(
      `SELECT reference_id, approval_number, generic_name, dosage_form, strength,
              manufacturer, content_sha256
         FROM platform_drug_reference
        WHERE reference_id = $1`,
      [referenceId],
    );
    return rows[0];
  }

  private async loadLatestVersion(
    sql: SqlExecutor,
    referenceId: string,
  ): Promise<VersionRow | undefined> {
    const { rows } = await sql.query<VersionRow>(
      `SELECT version_id, reference_id, version_label, source_kind, instruction_text,
              content_sha256, source_uri, source_locator, license_kind, license_scope,
              license_reference, license_status, valid_until, review_status,
              publication_status, reviewed_by, reviewed_at, imported_by
         FROM platform_drug_instruction_version
        WHERE reference_id = $1
        ORDER BY created_at DESC, version_id DESC
        LIMIT 1`,
      [referenceId],
    );
    return rows[0];
  }

  private async loadVersionById(
    sql: SqlExecutor,
    versionId: string,
  ): Promise<VersionRow | undefined> {
    const { rows } = await sql.query<VersionRow>(
      `SELECT version_id, reference_id, version_label, source_kind, instruction_text,
              content_sha256, source_uri, source_locator, license_kind, license_scope,
              license_reference, license_status, valid_until, review_status,
              publication_status, reviewed_by, reviewed_at, imported_by
         FROM platform_drug_instruction_version
        WHERE version_id = $1`,
      [versionId],
    );
    return rows[0];
  }

  async list(nowIso = new Date().toISOString()): Promise<readonly PlatformDrugReference[]> {
    const { rows } = await this.database.query<IdentityRow>(
      `SELECT reference_id, approval_number, generic_name, dosage_form, strength,
              manufacturer, content_sha256
         FROM platform_drug_reference
         ORDER BY approval_number ASC, reference_id ASC`,
      [],
    );
    const merged: PlatformDrugReference[] = [];
    for (const identity of rows) {
      const version = await this.loadLatestVersion(
        this.database,
        identity.reference_id,
      );
      const eligible = version
        ? await loadEligibility(this.database, version.version_id, nowIso)
        : true;
      merged.push(mapWithVersion(identity, version, eligible));
    }
    return merged;
  }

  async recordCall(
    input: PlatformDrugReferenceCallInput,
  ): Promise<PlatformDrugReferenceCallResult> {
    const payload = hashPayload(
      platformCallOperationPayload({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        actorId: input.actorId,
        referenceId: input.referenceId,
        practitionerId: input.practitionerId,
        practitionerReference: input.practitionerReference,
        encounterId: input.encounterId,
      }),
    );
    try {
      return await this.database.transaction(async (sql) => {
        await lockOperation(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "CALL",
        });
        const receipt = await loadReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "CALL",
        });
        if (receipt) {
          if (
            receipt.actor_id !== input.actorId ||
            receipt.payload_hash !== payload
          ) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
              message: "同一操作号已用于不同调用内容或操作者。",
            };
          }
          const stored = receipt.result_json as {
            readRecord: {
              id: string;
              referenceId: string;
              tenantId: string;
              clinicId: string;
              practitionerId: string;
              practitionerReference: string;
              encounterId: string;
              readAt: string;
              versionLabel: string | null;
              versionId: string | null;
              pinnedContentSha256: string | null;
            };
          };
          const identity = await this.loadIdentity(
            sql,
            stored.readRecord.referenceId,
          );
          if (!identity) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_NOT_FOUND",
              message: "平台药品参考不存在。",
            };
          }
          const version = stored.readRecord.versionId
            ? await this.loadVersionById(sql, stored.readRecord.versionId)
            : undefined;
          const eligible = version
            ? await loadEligibility(sql, version.version_id, input.readAt)
            : true;
          const reference = mapWithVersion(identity, version, eligible);
          const domain = readPlatformDrugReference({
            reference,
            tenantId: stored.readRecord.tenantId,
            clinicId: stored.readRecord.clinicId,
            practitionerId: stored.readRecord.practitionerId,
            practitionerReference: stored.readRecord.practitionerReference,
            encounterId: stored.readRecord.encounterId,
            readAt: input.readAt,
            versionId: stored.readRecord.versionId,
            pinnedContentSha256: stored.readRecord.pinnedContentSha256,
          });
          if (!domain.ok) return domain;
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            operationId: input.operationId,
            action: "CALL_REPLAYED",
            referenceId: stored.readRecord.referenceId,
            actorId: input.actorId,
            practitionerReference: input.practitionerReference,
            encounterId: input.encounterId,
            payloadHash: payload,
            correlationId: input.correlationId,
          });
          return {
            ok: true as const,
            reference: domain.reference,
            read: {
              id: stored.readRecord.id,
              ...domain.read,
              readAt: stored.readRecord.readAt,
              versionLabel: stored.readRecord.versionLabel,
              versionId: stored.readRecord.versionId,
              pinnedContentSha256: stored.readRecord.pinnedContentSha256,
              clinicallyUsable: domain.read.clinicallyUsable,
            },
            replayed: true,
            clinicallyUsable: domain.read.clinicallyUsable,
          };
        }

        const identity = await this.loadIdentity(sql, input.referenceId);
        if (!identity) {
          return {
            ok: false as const,
            code: "PLATFORM_REFERENCE_NOT_FOUND",
            message: "平台药品参考不存在。",
          };
        }
        const version = await this.loadLatestVersion(sql, input.referenceId);
        const eligible = version
          ? await loadEligibility(sql, version.version_id, input.readAt)
          : true;
        const reference = mapWithVersion(identity, version, eligible);
        const domain = readPlatformDrugReference({
          reference,
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          practitionerId: input.practitionerId,
          practitionerReference: input.practitionerReference,
          encounterId: input.encounterId,
          readAt: input.readAt,
          versionId: version?.version_id ?? null,
          pinnedContentSha256: version?.content_sha256 ?? reference.contentSha256,
        });
        if (!domain.ok) return domain;

        const id = randomUUID();
        await sql.query(
          `INSERT INTO platform_drug_reference_read (
             id, reference_id, tenant_id, clinic_id, practitioner_id, encounter_id,
             read_at, operation_id, actor_id, practitioner_reference, correlation_id,
             payload_hash, version_label, clinically_usable, version_id, pinned_content_sha256
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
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
            domain.read.versionId,
            domain.read.pinnedContentSha256,
          ],
        );
        const okResult = {
          ok: true as const,
          reference: domain.reference,
          read: { id, ...domain.read },
          replayed: false,
          clinicallyUsable: domain.read.clinicallyUsable,
        };
        await insertReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "CALL",
          actorId: input.actorId,
          payloadHash: payload,
          result: {
            readRecord: {
              id,
              referenceId: domain.read.referenceId,
              tenantId: domain.read.tenantId,
              clinicId: domain.read.clinicId,
              practitionerId: domain.read.practitionerId,
              practitionerReference: domain.read.practitionerReference,
              encounterId: domain.read.encounterId,
              readAt: domain.read.readAt,
              versionLabel: domain.read.versionLabel,
              versionId: domain.read.versionId,
              pinnedContentSha256: domain.read.pinnedContentSha256,
            },
          },
        });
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
        return okResult;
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
    const payload = hashPayload(
      platformOverlayWriteOperationPayload({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        actorId: input.actorId,
        referenceId: input.referenceId,
        indication: input.indication,
        dose: input.dose,
        route: input.route,
      }),
    );
    try {
      return await this.database.transaction(async (sql) => {
        await lockOperation(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_SAVE",
        });
        const receipt = await loadReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_SAVE",
        });
        if (receipt) {
          if (
            receipt.actor_id !== input.actorId ||
            receipt.payload_hash !== payload
          ) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
              message: "同一操作号已用于不同诊所用法或操作者。",
            };
          }
          const stored = receipt.result_json as {
            reference: PlatformDrugReference;
            overlay: ClinicDrugRegimenOverlay;
          };
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            operationId: input.operationId,
            action: "OVERLAY_SAVE_REPLAYED",
            referenceId: stored.overlay.platformReferenceId,
            actorId: input.actorId,
            practitionerReference: input.practitionerReference,
            encounterId: null,
            payloadHash: payload,
            correlationId: input.correlationId,
          });
          return {
            ok: true as const,
            reference: stored.reference,
            overlay: stored.overlay,
            replayed: true,
          };
        }

        const identity = await this.loadIdentity(sql, input.referenceId);
        if (!identity) {
          return {
            ok: false as const,
            code: "PLATFORM_REFERENCE_NOT_FOUND",
            message: "平台药品参考不存在。",
          };
        }
        const version = await this.loadLatestVersion(sql, input.referenceId);
        const eligible = version
          ? await loadEligibility(sql, version.version_id, new Date().toISOString())
          : true;
        const reference = mapWithVersion(identity, version, eligible);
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
        const okResult = {
          ok: true as const,
          reference: domain.reference,
          overlay: domain.overlay,
          replayed: false,
        };
        await insertReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_SAVE",
          actorId: input.actorId,
          payloadHash: payload,
          result: {
            reference: domain.reference,
            overlay: domain.overlay,
          },
        });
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
        return okResult;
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
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      actorId: input.actorId,
      referenceId: input.referenceId,
    });
    try {
      return await this.database.transaction(async (sql) => {
        await lockOperation(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_READ",
        });
        const receipt = await loadReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_READ",
        });
        if (receipt) {
          if (
            receipt.actor_id !== input.actorId ||
            receipt.payload_hash !== payload
          ) {
            return {
              ok: false as const,
              code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
              message: "同一操作号已用于不同诊所用法读取或操作者。",
            };
          }
          const stored = receipt.result_json as {
            overlay: ClinicDrugRegimenOverlay;
          };
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            operationId: input.operationId,
            action: "OVERLAY_READ_REPLAYED",
            referenceId: stored.overlay.platformReferenceId,
            actorId: input.actorId,
            practitionerReference: input.practitionerReference,
            encounterId: null,
            payloadHash: payload,
            correlationId: input.correlationId,
          });
          return {
            ok: true as const,
            overlay: stored.overlay,
            replayed: true,
          };
        }

        const { rows } = await sql.query<OverlayRow>(
          `SELECT overlay_id, reference_id, tenant_id, clinic_id, indication,
                  dose, route, platform_version_label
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
        await insertReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: "OVERLAY_READ",
          actorId: input.actorId,
          payloadHash: payload,
          result: { overlay: domain.overlay },
        });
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
