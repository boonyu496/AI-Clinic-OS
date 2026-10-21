/**
 * ACI-0486 C1 SQL store: instruction origin mapping.
 * Same-transaction identity validation + CAS + audit + receipt.
 */

import { randomUUID } from "node:crypto";
import {
  applyInstructionOriginMappingDecision,
  assertClinicInstructionEligibleForPlatformMapping,
  assertPlatformTargetMatchesInstruction,
  clinicInstructionOriginMappingOperationPayload,
  hashClinicInstructionOriginMappingPayload,
  projectPublicInstructionOriginMapping,
  type ClinicInstructionOriginMappingDecisionReceipt,
  type ClinicInstructionOriginMappingRecord,
  type ClinicInstructionOriginMappingStatus,
} from "../domain/clinic-instruction-origin-mapping.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import type { KnowledgeReleaseProvenance } from "../domain/knowledge-provenance.js";
import type {
  ClinicInstructionOriginMappingDecideInput,
  ClinicInstructionOriginMappingDecideResult,
  ClinicInstructionOriginMappingGetInput,
  ClinicInstructionOriginMappingGetResult,
  ClinicInstructionOriginMappingStore,
} from "../ports/clinic-instruction-origin-mapping-store.js";
import {
  evaluateProductGateFromLoad,
  tryLoadProductInstructionSnapshot,
} from "./clinic-platform-product-instruction-adoption-loader.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

const DECIDE_ACTION = "DECIDE_ORIGIN_MAPPING";

type MappingRow = {
  tenant_id: string;
  clinic_id: string;
  knowledge_release_id: string;
  instruction_id: string;
  status: ClinicInstructionOriginMappingStatus;
  revision: number;
  catalog_kind: "PLATFORM_PRODUCT_INSTRUCTION";
  source_id: string;
  version_id: string;
  content_sha256: string;
  practitioner_reference: string;
  actor_id: string;
  decided_at: Date | string;
  correlation_id: string;
};

type ReceiptRow = {
  actor_id: string;
  payload_hash: string;
  result_json: unknown;
};

type ReleaseRow = {
  id: string;
  tenant_id: string;
  clinic_id: string;
  source_kind: string;
  title: string;
  publisher: string;
  version_label: string;
  license_kind: string;
  content_sha256: string;
  status: string;
  review_status: string;
  imported_by: string;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
  source_url: string | null;
  source_provenance: KnowledgeReleaseProvenance | null;
};

type InstructionRow = {
  id: string;
  release_id: string;
  tenant_id: string;
  clinic_id: string;
  drug_code: string;
  generic_name: string;
  approval_number: string | null;
  dosage_form: string | null;
  strength: string | null;
  manufacturer: string | null;
  indications: unknown;
  contraindications: unknown;
  adult_dosage: unknown;
  pediatric_dosage: unknown | null;
  precautions: unknown | null;
  interactions: unknown | null;
  adverse_reactions: unknown | null;
  source_name: string;
  source_url: string | null;
  version_label: string;
  published_date: string | null;
  review_status: "DRAFT" | "APPROVED" | "REJECTED";
  source_file_sha256: string | null;
  imported_by: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
};

type DrugRow = {
  id: string;
  nedl_code: string | null;
  generic_name: string;
  approval_number: string | null;
  dosage_form: string | null;
  strength: string | null;
  manufacturer: string | null;
};

function asIsoString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.toISOString();
}

function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code =
    "code" in error ? String((error as { code?: unknown }).code) : "";
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return (
    code === "42P01" ||
    (/clinic_instruction_origin_mapping|knowledge_ingestion_release|knowledge_reference_drug|platform_drug_/i.test(
      message,
    ) &&
      /does not exist|undefined_table/i.test(message))
  );
}

function parseJsonIfNeeded<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function mapMappingRow(row: MappingRow): ClinicInstructionOriginMappingRecord {
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    knowledgeReleaseId: row.knowledge_release_id,
    instructionId: row.instruction_id,
    status: row.status,
    revision: row.revision,
    catalogKind: row.catalog_kind,
    sourceId: row.source_id,
    versionId: row.version_id,
    contentSha256: row.content_sha256,
    practitionerReference: row.practitioner_reference,
    actorId: row.actor_id,
    decidedAt: asIsoString(row.decided_at) ?? "",
    correlationId: row.correlation_id,
  };
}

function mapInstruction(row: InstructionRow): StructuredDrugInstruction {
  const adult = parseJsonIfNeeded<
    StructuredDrugInstruction["adultDosage"] | null
  >(row.adult_dosage, null);
  if (!adult) {
    throw new Error("INSTRUCTION_ORIGIN_MAPPING_INSTRUCTION_CORRUPT");
  }
  return {
    id: row.id,
    releaseId: row.release_id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    drugCode: row.drug_code,
    genericName: row.generic_name,
    approvalNumber: row.approval_number,
    dosageForm: row.dosage_form,
    strength: row.strength,
    manufacturer: row.manufacturer,
    sourceFileSha256: row.source_file_sha256,
    importedBy: row.imported_by,
    reviewedBy: row.reviewed_by,
    reviewedAt: asIsoString(row.reviewed_at),
    indications: parseJsonIfNeeded(row.indications, []),
    contraindications: parseJsonIfNeeded(row.contraindications, []),
    adultDosage: adult,
    pediatricDosage: row.pediatric_dosage
      ? parseJsonIfNeeded(row.pediatric_dosage, null)
      : null,
    precautions: row.precautions
      ? parseJsonIfNeeded(row.precautions, undefined)
      : undefined,
    interactions: row.interactions
      ? parseJsonIfNeeded(row.interactions, undefined)
      : undefined,
    adverseReactions: row.adverse_reactions
      ? parseJsonIfNeeded(row.adverse_reactions, undefined)
      : undefined,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    versionLabel: row.version_label,
    publishedDate: row.published_date,
    reviewStatus: row.review_status,
  };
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

async function lockMappingKey(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<void> {
  await sql.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    JSON.stringify([
      "origin-mapping-key",
      input.tenantId,
      input.clinicId,
      input.knowledgeReleaseId,
      input.instructionId,
    ]),
  ]);
}

async function loadReceipt(
  sql: SqlExecutor,
  input: { tenantId: string; clinicId: string; operationId: string },
): Promise<ReceiptRow | null> {
  const { rows } = await sql.query<ReceiptRow>(
    `SELECT actor_id, payload_hash, result_json
       FROM clinic_instruction_origin_mapping_operation_receipt
      WHERE tenant_id = $1 AND clinic_id = $2 AND operation_id = $3 AND action = $4`,
    [input.tenantId, input.clinicId, input.operationId, DECIDE_ACTION],
  );
  return rows[0] ?? null;
}

async function loadMappingRow(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<ClinicInstructionOriginMappingRecord | null> {
  const { rows } = await sql.query<MappingRow>(
    `SELECT tenant_id, clinic_id, knowledge_release_id, instruction_id, status,
            revision, catalog_kind, source_id, version_id, content_sha256,
            practitioner_reference, actor_id, decided_at, correlation_id
       FROM clinic_instruction_origin_mapping
      WHERE tenant_id = $1 AND clinic_id = $2
        AND knowledge_release_id = $3 AND instruction_id = $4
      FOR UPDATE`,
    [
      input.tenantId,
      input.clinicId,
      input.knowledgeReleaseId,
      input.instructionId,
    ],
  );
  return rows[0] ? mapMappingRow(rows[0]) : null;
}

async function loadMappingRowShared(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<ClinicInstructionOriginMappingRecord | null> {
  const { rows } = await sql.query<MappingRow>(
    `SELECT tenant_id, clinic_id, knowledge_release_id, instruction_id, status,
            revision, catalog_kind, source_id, version_id, content_sha256,
            practitioner_reference, actor_id, decided_at, correlation_id
       FROM clinic_instruction_origin_mapping
      WHERE tenant_id = $1 AND clinic_id = $2
        AND knowledge_release_id = $3 AND instruction_id = $4`,
    [
      input.tenantId,
      input.clinicId,
      input.knowledgeReleaseId,
      input.instructionId,
    ],
  );
  return rows[0] ? mapMappingRow(rows[0]) : null;
}

async function insertAudit(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
    action: string;
    fromStatus: string | null;
    toStatus: string | null;
    fromRevision: number | null;
    toRevision: number | null;
    decision: string | null;
    catalogKind: string | null;
    sourceId: string | null;
    versionId: string | null;
    contentSha256: string | null;
    practitionerReference: string | null;
    actorId: string;
    operationId: string | null;
    payloadHash: string | null;
    correlationId: string;
    result: string;
  },
): Promise<void> {
  await sql.query(
    `INSERT INTO clinic_instruction_origin_mapping_audit (
       id, tenant_id, clinic_id, knowledge_release_id, instruction_id, action,
       from_status, to_status, from_revision, to_revision, decision,
       catalog_kind, source_id, version_id, content_sha256,
       practitioner_reference, actor_id, operation_id, payload_hash,
       correlation_id, result
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
     )`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.knowledgeReleaseId,
      input.instructionId,
      input.action,
      input.fromStatus,
      input.toStatus,
      input.fromRevision,
      input.toRevision,
      input.decision,
      input.catalogKind,
      input.sourceId,
      input.versionId,
      input.contentSha256,
      input.practitionerReference,
      input.actorId,
      input.operationId,
      input.payloadHash,
      input.correlationId,
      input.result,
    ],
  );
}

async function insertReceipt(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    operationId: string;
    actorId: string;
    payloadHash: string;
    result: unknown;
  },
): Promise<void> {
  await sql.query(
    `INSERT INTO clinic_instruction_origin_mapping_operation_receipt (
       id, tenant_id, clinic_id, operation_id, action, actor_id, payload_hash, result_json
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.operationId,
      DECIDE_ACTION,
      input.actorId,
      input.payloadHash,
      JSON.stringify(input.result),
    ],
  );
}

async function writeMappingWithCas(
  sql: SqlExecutor,
  input: {
    previous: ClinicInstructionOriginMappingRecord | null;
    next: ClinicInstructionOriginMappingRecord;
  },
): Promise<true | { ok: false; code: string; message: string }> {
  if (!input.previous) {
    try {
      await sql.query(
        `INSERT INTO clinic_instruction_origin_mapping (
           tenant_id, clinic_id, knowledge_release_id, instruction_id, status,
           revision, catalog_kind, source_id, version_id, content_sha256,
           practitioner_reference, actor_id, decided_at, correlation_id
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::timestamptz,$14
         )`,
        [
          input.next.tenantId,
          input.next.clinicId,
          input.next.knowledgeReleaseId,
          input.next.instructionId,
          input.next.status,
          input.next.revision,
          input.next.catalogKind,
          input.next.sourceId,
          input.next.versionId,
          input.next.contentSha256,
          input.next.practitionerReference,
          input.next.actorId,
          input.next.decidedAt,
          input.next.correlationId,
        ],
      );
      return true;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        (error as { code?: string }).code === "23505"
      ) {
        return {
          ok: false,
          code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
          message: "映射并发写入冲突，请重新加载。",
        };
      }
      throw error;
    }
  }
  const updated = await sql.query<{ revision: number }>(
    `UPDATE clinic_instruction_origin_mapping
        SET status = $1, revision = $2, catalog_kind = $3, source_id = $4,
            version_id = $5, content_sha256 = $6, practitioner_reference = $7,
            actor_id = $8, decided_at = $9::timestamptz, correlation_id = $10,
            updated_at = now()
      WHERE tenant_id = $11 AND clinic_id = $12
        AND knowledge_release_id = $13 AND instruction_id = $14
        AND revision = $15
      RETURNING revision`,
    [
      input.next.status,
      input.next.revision,
      input.next.catalogKind,
      input.next.sourceId,
      input.next.versionId,
      input.next.contentSha256,
      input.next.practitionerReference,
      input.next.actorId,
      input.next.decidedAt,
      input.next.correlationId,
      input.next.tenantId,
      input.next.clinicId,
      input.next.knowledgeReleaseId,
      input.next.instructionId,
      input.previous.revision,
    ],
  );
  // SqlExecutor contract is rows-only; never rely on undeclared rowCount.
  if (updated.rows.length !== 1) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
      message: "expectedRevision 与当前映射修订不一致，请重新加载。",
    };
  }
  return true;
}

async function loadAuthoritativeClinicInstruction(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<
  | {
      ok: true;
      release: ReleaseRow;
      instruction: StructuredDrugInstruction;
      drugs: DrugRow[];
    }
  | { ok: false; code: string; message: string }
> {
  const releaseResult = await sql.query<ReleaseRow>(
    `SELECT id, tenant_id, clinic_id, source_kind, title, publisher, version_label,
            license_kind, content_sha256, status, review_status, imported_by,
            reviewed_by, reviewed_at, source_url, source_provenance
       FROM knowledge_ingestion_release
      WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3`,
    [input.knowledgeReleaseId, input.tenantId, input.clinicId],
  );
  const release = releaseResult.rows[0];
  if (!release) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_RELEASE_MISSING",
      message: "未找到本诊所知识 release。",
    };
  }
  const instructionResult = await sql.query<InstructionRow>(
    `SELECT id, release_id, tenant_id, clinic_id, drug_code, generic_name,
            approval_number, dosage_form, strength, manufacturer, indications,
            contraindications, adult_dosage, pediatric_dosage, precautions,
            interactions, adverse_reactions, source_name, source_url,
            version_label, published_date, review_status, source_file_sha256,
            imported_by, reviewed_by, reviewed_at
       FROM knowledge_reference_drug_instruction
      WHERE id = $1 AND release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
    [
      input.instructionId,
      input.knowledgeReleaseId,
      input.tenantId,
      input.clinicId,
    ],
  );
  const instructionRow = instructionResult.rows[0];
  if (!instructionRow) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_INSTRUCTION_MISSING",
      message: "未找到本诊所说明书行。",
    };
  }
  let instruction: StructuredDrugInstruction;
  try {
    instruction = mapInstruction(instructionRow);
  } catch {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_INSTRUCTION_CORRUPT",
      message: "说明书结构化数据损坏，不能确认映射。",
    };
  }
  const drugsResult = await sql.query<DrugRow>(
    `SELECT id, nedl_code, generic_name, approval_number, dosage_form, strength,
            manufacturer
       FROM knowledge_reference_drug
      WHERE release_id = $1 AND tenant_id = $2 AND clinic_id = $3`,
    [input.knowledgeReleaseId, input.tenantId, input.clinicId],
  );
  return {
    ok: true,
    release,
    instruction,
    drugs: drugsResult.rows,
  };
}

function releaseAsKnowledgeSource(release: ReleaseRow) {
  return {
    id: release.id,
    tenantId: release.tenant_id,
    clinicId: release.clinic_id,
    sourceKind: release.source_kind,
    title: release.title,
    publisher: release.publisher,
    versionLabel: release.version_label,
    licenseKind: release.license_kind,
    contentSha256: release.content_sha256,
    status: release.status,
    reviewStatus: release.review_status,
    importedBy: release.imported_by,
    reviewedBy: release.reviewed_by,
    reviewedAt: asIsoString(release.reviewed_at),
    sourceUrl: release.source_url ?? undefined,
    sourceProvenance: release.source_provenance,
  };
}

export class PostgresClinicInstructionOriginMappingStore implements ClinicInstructionOriginMappingStore {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async getMapping(
    input: ClinicInstructionOriginMappingGetInput,
  ): Promise<ClinicInstructionOriginMappingGetResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    try {
      return await this.database.transaction(async (sql) => {
        const record = await loadMappingRowShared(sql, input);
        let platformGate = null;
        if (record) {
          const load = await tryLoadProductInstructionSnapshot(sql, {
            versionId: record.versionId,
            nowIso,
          });
          platformGate = evaluateProductGateFromLoad({
            sourceId: record.sourceId,
            versionId: record.versionId,
            contentSha256: record.contentSha256,
            load,
            now,
          });
        }
        const mapping = projectPublicInstructionOriginMapping({
          record,
          knowledgeReleaseId: input.knowledgeReleaseId,
          instructionId: input.instructionId,
          platformGate,
        });
        await insertAudit(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          knowledgeReleaseId: input.knowledgeReleaseId,
          instructionId: input.instructionId,
          action: "READ",
          fromStatus: record?.status ?? null,
          toStatus: record?.status ?? null,
          fromRevision: record?.revision ?? null,
          toRevision: record?.revision ?? null,
          decision: null,
          catalogKind: record?.catalogKind ?? null,
          sourceId: record?.sourceId ?? null,
          versionId: record?.versionId ?? null,
          contentSha256: record?.contentSha256 ?? null,
          practitionerReference: null,
          actorId: input.actorId,
          operationId: null,
          payloadHash: null,
          correlationId: input.correlationId,
          result: record ? "OK" : "UNBOUND",
        });
        return { ok: true as const, mapping };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          code: "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN",
          message: "映射读取提交结果未知，请勿盲目重试写操作。",
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          code: "INSTRUCTION_ORIGIN_MAPPING_STORE_UNCONFIGURED",
          message: "说明书来源映射持久化尚未就绪。",
        };
      }
      throw error;
    }
  }

  async decide(
    input: ClinicInstructionOriginMappingDecideInput,
  ): Promise<ClinicInstructionOriginMappingDecideResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const payload = clinicInstructionOriginMappingOperationPayload({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
      decision: input.decision,
      expectedRevision: input.expectedRevision,
      sourceId: input.sourceId,
      versionId: input.versionId,
      contentSha256: input.contentSha256,
    });
    const payloadHash = hashClinicInstructionOriginMappingPayload(payload);

    try {
      return await this.database.transaction(async (sql) => {
        await lockOperation(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: DECIDE_ACTION,
        });

        const receipt = await loadReceipt(sql, input);
        if (receipt) {
          if (
            receipt.actor_id !== input.actorId ||
            receipt.payload_hash !== payloadHash
          ) {
            return {
              ok: false as const,
              code: "INSTRUCTION_ORIGIN_MAPPING_OPERATION_CONFLICT",
              message: "同一操作号已用于不同映射内容或操作者。",
            };
          }
          const stored = receipt.result_json as {
            decisionReceipt: ClinicInstructionOriginMappingDecisionReceipt;
          };
          await lockMappingKey(sql, input);
          const current = await loadMappingRow(sql, input);
          let platformGate = null;
          if (current) {
            const load = await tryLoadProductInstructionSnapshot(sql, {
              versionId: current.versionId,
              nowIso,
            });
            platformGate = evaluateProductGateFromLoad({
              sourceId: current.sourceId,
              versionId: current.versionId,
              contentSha256: current.contentSha256,
              load,
              now,
            });
          }
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            knowledgeReleaseId: input.knowledgeReleaseId,
            instructionId: input.instructionId,
            action: "DECIDE_REPLAYED",
            fromStatus: stored.decisionReceipt.fromStatus,
            toStatus: stored.decisionReceipt.toStatus,
            fromRevision: stored.decisionReceipt.fromRevision,
            toRevision: stored.decisionReceipt.toRevision,
            decision: stored.decisionReceipt.decision,
            catalogKind: stored.decisionReceipt.catalogKind,
            sourceId: stored.decisionReceipt.sourceId,
            versionId: stored.decisionReceipt.versionId,
            contentSha256: stored.decisionReceipt.contentSha256,
            practitionerReference: stored.decisionReceipt.practitionerReference,
            actorId: input.actorId,
            operationId: input.operationId,
            payloadHash,
            correlationId: input.correlationId,
            result: "REPLAYED",
          });
          return {
            ok: true as const,
            replayed: true,
            decisionReceipt: stored.decisionReceipt,
            currentMapping: projectPublicInstructionOriginMapping({
              record: current,
              knowledgeReleaseId: input.knowledgeReleaseId,
              instructionId: input.instructionId,
              platformGate,
            }),
          };
        }

        await lockMappingKey(sql, input);
        const existing = await loadMappingRow(sql, input);

        let platformGateForProjection = null;

        if (input.decision === "CONFIRM") {
          if (!input.sourceId || !input.versionId || !input.contentSha256) {
            return {
              ok: false as const,
              code: "INSTRUCTION_ORIGIN_MAPPING_VALIDATION_ERROR",
              message: "CONFIRM 缺少精确平台目标 tuple。",
            };
          }
          const clinic = await loadAuthoritativeClinicInstruction(sql, input);
          if (!clinic.ok) return clinic;
          const releaseSource = releaseAsKnowledgeSource(clinic.release);
          const clinicOk = assertClinicInstructionEligibleForPlatformMapping({
            release: releaseSource,
            instruction: clinic.instruction,
            drugs: clinic.drugs.map((drug) => ({
              id: drug.id,
              nedlCode: drug.nedl_code,
              genericName: drug.generic_name,
              approvalNumber: drug.approval_number,
              dosageForm: drug.dosage_form,
              strength: drug.strength,
              manufacturer: drug.manufacturer,
            })),
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            now,
          });
          if (clinicOk !== true) return clinicOk;

          const load = await tryLoadProductInstructionSnapshot(sql, {
            versionId: input.versionId,
            nowIso,
          });
          if (load.unavailable) {
            return {
              ok: false as const,
              code: "INSTRUCTION_ORIGIN_MAPPING_PLATFORM_UNAVAILABLE",
              message: "平台产品说明书不可用，无法核验 CONFIRM 映射。",
            };
          }
          if (!load.snapshot) {
            return {
              ok: false as const,
              code: "INSTRUCTION_ORIGIN_MAPPING_PLATFORM_VERSION_MISSING",
              message: "平台未登记所选产品说明书版本，不能 CONFIRM 映射。",
            };
          }
          const matched = assertPlatformTargetMatchesInstruction({
            instruction: clinic.instruction,
            release: releaseSource,
            snapshot: load.snapshot,
            sourceId: input.sourceId,
            versionId: input.versionId,
            contentSha256: input.contentSha256,
            now,
          });
          if (!matched.ok) return matched;
          // Explicit physician CONFIRM still required even when hashes match —
          // enforced by requiring this decide path (no auto-bind).
          platformGateForProjection = matched.platformGate;
        } else {
          // REVOKE: allow when platform/release unavailable; keep current tuple.
          if (existing) {
            const load = await tryLoadProductInstructionSnapshot(sql, {
              versionId: existing.versionId,
              nowIso,
            });
            platformGateForProjection = evaluateProductGateFromLoad({
              sourceId: existing.sourceId,
              versionId: existing.versionId,
              contentSha256: existing.contentSha256,
              load,
              now,
            });
          }
        }

        const applied = applyInstructionOriginMappingDecision({
          current: existing,
          decision: input.decision,
          expectedRevision: input.expectedRevision,
          sourceId:
            input.decision === "CONFIRM"
              ? input.sourceId
              : (existing?.sourceId ?? null),
          versionId:
            input.decision === "CONFIRM"
              ? input.versionId
              : (existing?.versionId ?? null),
          contentSha256:
            input.decision === "CONFIRM"
              ? input.contentSha256
              : (existing?.contentSha256 ?? null),
          practitionerReference: input.practitionerReference,
          actorId: input.actorId,
          decidedAt: nowIso,
          correlationId: input.correlationId,
          knowledgeReleaseId: input.knowledgeReleaseId,
          instructionId: input.instructionId,
          tenantId: input.tenantId,
          clinicId: input.clinicId,
        });
        if (!applied.ok) return applied;

        const write = await writeMappingWithCas(sql, {
          previous: existing,
          next: applied.next,
        });
        if (write !== true) return write;

        const decisionReceipt: ClinicInstructionOriginMappingDecisionReceipt = {
          operationId: input.operationId,
          ...applied.receipt,
        };

        await insertReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          actorId: input.actorId,
          payloadHash,
          result: { decisionReceipt },
        });

        await insertAudit(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          knowledgeReleaseId: input.knowledgeReleaseId,
          instructionId: input.instructionId,
          action: "DECIDE",
          fromStatus: applied.receipt.fromStatus,
          toStatus: applied.receipt.toStatus,
          fromRevision: applied.receipt.fromRevision,
          toRevision: applied.receipt.toRevision,
          decision: applied.receipt.decision,
          catalogKind: applied.receipt.catalogKind,
          sourceId: applied.receipt.sourceId,
          versionId: applied.receipt.versionId,
          contentSha256: applied.receipt.contentSha256,
          practitionerReference: applied.receipt.practitionerReference,
          actorId: input.actorId,
          operationId: input.operationId,
          payloadHash,
          correlationId: input.correlationId,
          result: "OK",
        });

        if (input.decision === "CONFIRM") {
          // keep gate from confirm path
        } else if (applied.next) {
          const load = await tryLoadProductInstructionSnapshot(sql, {
            versionId: applied.next.versionId,
            nowIso,
          });
          platformGateForProjection = evaluateProductGateFromLoad({
            sourceId: applied.next.sourceId,
            versionId: applied.next.versionId,
            contentSha256: applied.next.contentSha256,
            load,
            now,
          });
        }

        return {
          ok: true as const,
          replayed: false,
          decisionReceipt,
          currentMapping: projectPublicInstructionOriginMapping({
            record: applied.next,
            knowledgeReleaseId: input.knowledgeReleaseId,
            instructionId: input.instructionId,
            platformGate: platformGateForProjection,
          }),
        };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          code: "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN",
          message: "映射决策提交结果未知，请勿盲目重试写操作。",
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          code: "INSTRUCTION_ORIGIN_MAPPING_STORE_UNCONFIGURED",
          message: "说明书来源映射持久化尚未就绪。",
        };
      }
      throw error;
    }
  }
}
