/**
 * ACI-0488 C2 SQL store: clinic physician-confirmed structured ICD clinical scope.
 * Same-transaction identity validation + CAS RETURNING + audit + receipt.
 * Does not instantiate parent adoption store.
 */

import { randomUUID } from "node:crypto";
import {
  CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND,
  assertClinicInstructionEligibleForPlatformMapping,
  assertPlatformTargetMatchesInstruction,
  type ClinicInstructionOriginMappingRecord,
  type ClinicInstructionOriginMappingStatus,
} from "../domain/clinic-instruction-origin-mapping.js";
import {
  applyClinicalScopeDecision,
  assertInstructionReviewSnapshotMatches,
  assertSelectedCodesSupportedByInstruction,
  clinicProductInstructionClinicalScopeOperationPayload,
  clinicalScopeInstructionStructuredContentSha256,
  hashClinicProductInstructionClinicalScopePayload,
  projectPublicClinicalScope,
  supportedIndicationCodesFromInstruction,
  type ClinicProductInstructionClinicalScopeAuthoritySnapshot,
  type ClinicProductInstructionClinicalScopeDecisionReceipt,
  type ClinicProductInstructionClinicalScopeRecord,
  type ClinicProductInstructionClinicalScopeStatus,
} from "../domain/clinic-product-instruction-clinical-scope.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import type { KnowledgeReleaseProvenance } from "../domain/knowledge-provenance.js";
import type {
  ClinicProductInstructionClinicalScopeDecideInput,
  ClinicProductInstructionClinicalScopeDecideResult,
  ClinicProductInstructionClinicalScopeGetInput,
  ClinicProductInstructionClinicalScopeGetResult,
  ClinicProductInstructionClinicalScopeStore,
} from "../ports/clinic-product-instruction-clinical-scope-store.js";
import {
  evaluateProductGateFromLoad,
  tryLoadProductInstructionSnapshot,
} from "./clinic-platform-product-instruction-adoption-loader.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

const DECIDE_ACTION = "DECIDE_CLINICAL_SCOPE";

type ScopeRow = {
  tenant_id: string;
  clinic_id: string;
  knowledge_release_id: string;
  instruction_id: string;
  status: ClinicProductInstructionClinicalScopeStatus;
  revision: number;
  catalog_kind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
  source_id: string;
  version_id: string;
  content_sha256: string;
  mapping_revision: number;
  instruction_structured_content_sha256: string;
  reviewed_by: string;
  reviewed_at: Date | string;
  indication_icd10_codes: unknown;
  scope_payload_sha256: string;
  practitioner_reference: string;
  actor_id: string;
  decided_at: Date | string;
  correlation_id: string;
};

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

type AdoptionStatusRow = {
  status: string;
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
    (/clinic_product_instruction_clinical_scope|clinic_instruction_origin_mapping|clinic_platform_source_adoption|knowledge_ingestion_release|knowledge_reference_drug|platform_drug_/i.test(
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

function mapScopeRow(
  row: ScopeRow,
): ClinicProductInstructionClinicalScopeRecord {
  const codes = parseJsonIfNeeded<string[]>(row.indication_icd10_codes, []);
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
    mappingRevision: row.mapping_revision,
    instructionStructuredContentSha256:
      row.instruction_structured_content_sha256,
    reviewedBy: row.reviewed_by,
    reviewedAt: asIsoString(row.reviewed_at) ?? "",
    indicationIcd10Codes: Array.isArray(codes) ? codes : [],
    scopePayloadSha256: row.scope_payload_sha256,
    practitionerReference: row.practitioner_reference,
    actorId: row.actor_id,
    decidedAt: asIsoString(row.decided_at) ?? "",
    correlationId: row.correlation_id,
  };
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
    throw new Error("CLINICAL_SCOPE_INSTRUCTION_CORRUPT");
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

async function lockScopeKey(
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
      "clinical-scope-key",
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
       FROM clinic_product_instruction_clinical_scope_operation_receipt
      WHERE tenant_id = $1 AND clinic_id = $2 AND operation_id = $3 AND action = $4`,
    [input.tenantId, input.clinicId, input.operationId, DECIDE_ACTION],
  );
  return rows[0] ?? null;
}

async function loadScopeRow(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<ClinicProductInstructionClinicalScopeRecord | null> {
  const { rows } = await sql.query<ScopeRow>(
    `SELECT tenant_id, clinic_id, knowledge_release_id, instruction_id, status,
            revision, catalog_kind, source_id, version_id, content_sha256,
            mapping_revision, instruction_structured_content_sha256,
            reviewed_by, reviewed_at, indication_icd10_codes, scope_payload_sha256,
            practitioner_reference, actor_id, decided_at, correlation_id
       FROM clinic_product_instruction_clinical_scope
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
  return rows[0] ? mapScopeRow(rows[0]) : null;
}

async function loadScopeRowShared(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<ClinicProductInstructionClinicalScopeRecord | null> {
  const { rows } = await sql.query<ScopeRow>(
    `SELECT tenant_id, clinic_id, knowledge_release_id, instruction_id, status,
            revision, catalog_kind, source_id, version_id, content_sha256,
            mapping_revision, instruction_structured_content_sha256,
            reviewed_by, reviewed_at, indication_icd10_codes, scope_payload_sha256,
            practitioner_reference, actor_id, decided_at, correlation_id
       FROM clinic_product_instruction_clinical_scope
      WHERE tenant_id = $1 AND clinic_id = $2
        AND knowledge_release_id = $3 AND instruction_id = $4`,
    [
      input.tenantId,
      input.clinicId,
      input.knowledgeReleaseId,
      input.instructionId,
    ],
  );
  return rows[0] ? mapScopeRow(rows[0]) : null;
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

/** SAVEPOINT-guarded optional mapping read (REVOKE / projection). */
async function tryLoadMappingRowShared(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<ClinicInstructionOriginMappingRecord | null> {
  const savepoint = "clinical_scope_mapping_read";
  await sql.query(`SAVEPOINT ${savepoint}`, []);
  try {
    const mapping = await loadMappingRowShared(sql, input);
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`, []);
    return mapping;
  } catch (error) {
    await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
    if (isMissingRelationError(error)) return null;
    throw error;
  }
}

async function loadAdoptionStatus(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    sourceId: string;
    versionId: string;
    contentSha256: string;
  },
): Promise<string | null> {
  const { rows } = await sql.query<AdoptionStatusRow>(
    `SELECT status
       FROM clinic_platform_source_adoption
      WHERE tenant_id = $1 AND clinic_id = $2
        AND catalog_kind = $3
        AND source_id = $4 AND version_id = $5 AND content_sha256 = $6`,
    [
      input.tenantId,
      input.clinicId,
      CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND,
      input.sourceId,
      input.versionId,
      input.contentSha256,
    ],
  );
  return rows[0]?.status ?? null;
}

async function tryLoadAdoptionStatus(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    sourceId: string;
    versionId: string;
    contentSha256: string;
  },
): Promise<string | null> {
  const savepoint = "clinical_scope_adoption_read";
  await sql.query(`SAVEPOINT ${savepoint}`, []);
  try {
    const status = await loadAdoptionStatus(sql, input);
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`, []);
    return status;
  } catch (error) {
    await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
    if (isMissingRelationError(error)) return null;
    throw error;
  }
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
      code: "CLINICAL_SCOPE_RELEASE_MISSING",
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
      code: "CLINICAL_SCOPE_INSTRUCTION_MISSING",
      message: "未找到本诊所说明书行。",
    };
  }
  let instruction: StructuredDrugInstruction;
  try {
    instruction = mapInstruction(instructionRow);
  } catch {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_INSTRUCTION_CORRUPT",
      message: "说明书结构化数据损坏，不能确认适用范围。",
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

async function tryLoadAuthoritativeClinicInstruction(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    knowledgeReleaseId: string;
    instructionId: string;
  },
): Promise<{
  instruction: StructuredDrugInstruction | null;
  release: ReleaseRow | null;
  drugs: DrugRow[];
}> {
  const savepoint = "clinical_scope_instruction_read";
  await sql.query(`SAVEPOINT ${savepoint}`, []);
  try {
    const loaded = await loadAuthoritativeClinicInstruction(sql, input);
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`, []);
    if (!loaded.ok) {
      return { instruction: null, release: null, drugs: [] };
    }
    return {
      instruction: loaded.instruction,
      release: loaded.release,
      drugs: loaded.drugs,
    };
  } catch (error) {
    await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
    if (isMissingRelationError(error)) {
      return { instruction: null, release: null, drugs: [] };
    }
    throw error;
  }
}

async function resolveAdoptionEffective(input: {
  sql: SqlExecutor;
  tenantId: string;
  clinicId: string;
  mapping: ClinicInstructionOriginMappingRecord | null;
  now: Date;
  nowIso: string;
  optional: boolean;
}): Promise<boolean> {
  if (!input.mapping || input.mapping.status !== "BOUND") return false;
  const status = input.optional
    ? await tryLoadAdoptionStatus(input.sql, {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        sourceId: input.mapping.sourceId,
        versionId: input.mapping.versionId,
        contentSha256: input.mapping.contentSha256,
      })
    : await loadAdoptionStatus(input.sql, {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        sourceId: input.mapping.sourceId,
        versionId: input.mapping.versionId,
        contentSha256: input.mapping.contentSha256,
      });
  if (status !== "ADOPTED") return false;
  const load = await tryLoadProductInstructionSnapshot(input.sql, {
    versionId: input.mapping.versionId,
    nowIso: input.nowIso,
  });
  const gate = evaluateProductGateFromLoad({
    sourceId: input.mapping.sourceId,
    versionId: input.mapping.versionId,
    contentSha256: input.mapping.contentSha256,
    load,
    now: input.now,
  });
  return gate.currentlyEligible === true;
}

function computeBindingStillEffective(input: {
  record: ClinicProductInstructionClinicalScopeRecord | null;
  mapping: ClinicInstructionOriginMappingRecord | null;
  instruction: StructuredDrugInstruction | null;
  release: ReleaseRow | null;
  drugs: readonly DrugRow[];
  adoptionEffectiveForClinic: boolean;
  platformTargetMatches: boolean;
  tenantId: string;
  clinicId: string;
  now: Date;
}): boolean {
  if (!input.record || input.record.status !== "CONFIRMED") return false;
  if (!input.mapping || input.mapping.status !== "BOUND") return false;
  if (
    input.mapping.revision !== input.record.mappingRevision ||
    input.mapping.catalogKind !== input.record.catalogKind ||
    input.mapping.sourceId !== input.record.sourceId ||
    input.mapping.versionId !== input.record.versionId ||
    input.mapping.contentSha256 !== input.record.contentSha256
  ) {
    return false;
  }
  if (
    !input.instruction ||
    !input.release ||
    input.instruction.reviewStatus !== "APPROVED"
  ) {
    return false;
  }
  const liveDigest = clinicalScopeInstructionStructuredContentSha256(
    input.instruction,
  );
  if (
    liveDigest !== input.record.instructionStructuredContentSha256 ||
    !input.instruction.reviewedBy ||
    !input.instruction.reviewedAt ||
    input.instruction.reviewedBy !== input.record.reviewedBy ||
    input.instruction.reviewedAt !== input.record.reviewedAt
  ) {
    return false;
  }
  // Same C1 clinic source/release/provenance/review predicates as CONFIRM.
  const clinicOk = assertClinicInstructionEligibleForPlatformMapping({
    release: releaseAsKnowledgeSource(input.release),
    instruction: input.instruction,
    drugs: input.drugs.map((drug) => ({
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
    now: input.now,
  });
  if (clinicOk !== true) return false;
  if (!input.platformTargetMatches) return false;
  return input.adoptionEffectiveForClinic;
}

function buildAuthoritySnapshot(input: {
  knowledgeReleaseId: string;
  instructionId: string;
  instruction: StructuredDrugInstruction | null;
  mapping: ClinicInstructionOriginMappingRecord | null;
  adoptionEffectiveForClinic: boolean;
}): ClinicProductInstructionClinicalScopeAuthoritySnapshot | null {
  if (!input.instruction) return null;
  return {
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    reviewStatus: input.instruction.reviewStatus,
    reviewedBy: input.instruction.reviewedBy ?? null,
    reviewedAt: input.instruction.reviewedAt ?? null,
    instructionStructuredContentSha256:
      clinicalScopeInstructionStructuredContentSha256(input.instruction),
    supportedIndicationIcd10Codes: supportedIndicationCodesFromInstruction(
      input.instruction,
    ),
    genericName: input.instruction.genericName,
    manufacturer: input.instruction.manufacturer ?? null,
    strength: input.instruction.strength ?? null,
    dosageForm: input.instruction.dosageForm ?? null,
    versionLabel: input.instruction.versionLabel,
    sourceFileSha256: input.instruction.sourceFileSha256 ?? null,
    mappingStatus: input.mapping?.status ?? null,
    mappingRevision: input.mapping?.revision ?? null,
    catalogKind: input.mapping?.catalogKind ?? null,
    sourceId: input.mapping?.sourceId ?? null,
    versionId: input.mapping?.versionId ?? null,
    contentSha256: input.mapping?.contentSha256 ?? null,
    adoptionEffectiveForClinic: input.adoptionEffectiveForClinic,
  };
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
    mappingRevision: number | null;
    instructionStructuredContentSha256: string | null;
    reviewedBy: string | null;
    reviewedAt: string | null;
    indicationIcd10Codes: readonly string[] | null;
    scopePayloadSha256: string | null;
    practitionerReference: string | null;
    actorId: string;
    operationId: string | null;
    payloadHash: string | null;
    correlationId: string;
    result: string;
  },
): Promise<void> {
  await sql.query(
    `INSERT INTO clinic_product_instruction_clinical_scope_audit (
       id, tenant_id, clinic_id, knowledge_release_id, instruction_id, action,
       from_status, to_status, from_revision, to_revision, decision,
       catalog_kind, source_id, version_id, content_sha256, mapping_revision,
       instruction_structured_content_sha256, reviewed_by, reviewed_at,
       indication_icd10_codes, scope_payload_sha256, practitioner_reference,
       actor_id, operation_id, payload_hash, correlation_id, result
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
       $20::jsonb,$21,$22,$23,$24,$25,$26,$27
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
      input.mappingRevision,
      input.instructionStructuredContentSha256,
      input.reviewedBy,
      input.reviewedAt,
      JSON.stringify(input.indicationIcd10Codes ?? null),
      input.scopePayloadSha256,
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
    `INSERT INTO clinic_product_instruction_clinical_scope_operation_receipt (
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

async function writeScopeWithCas(
  sql: SqlExecutor,
  input: {
    previous: ClinicProductInstructionClinicalScopeRecord | null;
    next: ClinicProductInstructionClinicalScopeRecord;
  },
): Promise<true | { ok: false; code: string; message: string }> {
  if (!input.previous) {
    try {
      await sql.query(
        `INSERT INTO clinic_product_instruction_clinical_scope (
           tenant_id, clinic_id, knowledge_release_id, instruction_id, status,
           revision, catalog_kind, source_id, version_id, content_sha256,
           mapping_revision, instruction_structured_content_sha256,
           reviewed_by, reviewed_at, indication_icd10_codes, scope_payload_sha256,
           practitioner_reference, actor_id, decided_at, correlation_id
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::timestamptz,
           $15::jsonb,$16,$17,$18,$19::timestamptz,$20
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
          input.next.mappingRevision,
          input.next.instructionStructuredContentSha256,
          input.next.reviewedBy,
          input.next.reviewedAt,
          JSON.stringify(input.next.indicationIcd10Codes),
          input.next.scopePayloadSha256,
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
          code: "CLINICAL_SCOPE_CAS_CONFLICT",
          message: "适用范围并发写入冲突，请重新加载。",
        };
      }
      throw error;
    }
  }
  const updated = await sql.query<{ revision: number }>(
    `UPDATE clinic_product_instruction_clinical_scope
        SET status = $1, revision = $2, catalog_kind = $3, source_id = $4,
            version_id = $5, content_sha256 = $6, mapping_revision = $7,
            instruction_structured_content_sha256 = $8, reviewed_by = $9,
            reviewed_at = $10::timestamptz, indication_icd10_codes = $11::jsonb,
            scope_payload_sha256 = $12, practitioner_reference = $13,
            actor_id = $14, decided_at = $15::timestamptz, correlation_id = $16,
            updated_at = now()
      WHERE tenant_id = $17 AND clinic_id = $18
        AND knowledge_release_id = $19 AND instruction_id = $20
        AND revision = $21
      RETURNING revision`,
    [
      input.next.status,
      input.next.revision,
      input.next.catalogKind,
      input.next.sourceId,
      input.next.versionId,
      input.next.contentSha256,
      input.next.mappingRevision,
      input.next.instructionStructuredContentSha256,
      input.next.reviewedBy,
      input.next.reviewedAt,
      JSON.stringify(input.next.indicationIcd10Codes),
      input.next.scopePayloadSha256,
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
      code: "CLINICAL_SCOPE_CAS_CONFLICT",
      message: "expectedRevision 与当前适用范围修订不一致，请重新加载。",
    };
  }
  return true;
}

async function projectCurrentScope(input: {
  sql: SqlExecutor;
  tenantId: string;
  clinicId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  record: ClinicProductInstructionClinicalScopeRecord | null;
  now: Date;
  nowIso: string;
  optionalReads: boolean;
}): Promise<{
  scope: ReturnType<typeof projectPublicClinicalScope>;
  authoritySnapshot: ClinicProductInstructionClinicalScopeAuthoritySnapshot | null;
}> {
  const mapping = input.optionalReads
    ? await tryLoadMappingRowShared(input.sql, input)
    : await loadMappingRowShared(input.sql, input);
  const clinic = input.optionalReads
    ? await tryLoadAuthoritativeClinicInstruction(input.sql, input)
    : await (async () => {
        const loaded = await loadAuthoritativeClinicInstruction(
          input.sql,
          input,
        );
        if (!loaded.ok) {
          return { instruction: null, release: null, drugs: [] as DrugRow[] };
        }
        return {
          instruction: loaded.instruction,
          release: loaded.release,
          drugs: loaded.drugs,
        };
      })();
  const adoptionEffectiveForClinic = await resolveAdoptionEffective({
    sql: input.sql,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    mapping,
    now: input.now,
    nowIso: input.nowIso,
    optional: input.optionalReads,
  });
  let platformTargetMatches = false;
  if (mapping && clinic.instruction && clinic.release) {
    const load = await tryLoadProductInstructionSnapshot(input.sql, {
      versionId: mapping.versionId,
      nowIso: input.nowIso,
    });
    if (load.snapshot) {
      const matched = assertPlatformTargetMatchesInstruction({
        instruction: clinic.instruction,
        release: releaseAsKnowledgeSource(clinic.release),
        snapshot: load.snapshot,
        sourceId: mapping.sourceId,
        versionId: mapping.versionId,
        contentSha256: mapping.contentSha256,
        now: input.now,
      });
      platformTargetMatches = matched.ok === true;
    }
  }
  const bindingStillEffective = computeBindingStillEffective({
    record: input.record,
    mapping,
    instruction: clinic.instruction,
    release: clinic.release,
    drugs: clinic.drugs,
    adoptionEffectiveForClinic,
    platformTargetMatches,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    now: input.now,
  });
  return {
    scope: projectPublicClinicalScope({
      record: input.record,
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
      bindingStillEffective,
    }),
    authoritySnapshot: buildAuthoritySnapshot({
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
      instruction: clinic.instruction,
      mapping,
      adoptionEffectiveForClinic,
    }),
  };
}

export class PostgresClinicProductInstructionClinicalScopeStore implements ClinicProductInstructionClinicalScopeStore {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async getScope(
    input: ClinicProductInstructionClinicalScopeGetInput,
  ): Promise<ClinicProductInstructionClinicalScopeGetResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    try {
      return await this.database.transaction(async (sql) => {
        const record = await loadScopeRowShared(sql, input);
        const projected = await projectCurrentScope({
          sql,
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          knowledgeReleaseId: input.knowledgeReleaseId,
          instructionId: input.instructionId,
          record,
          now,
          nowIso,
          optionalReads: false,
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
          mappingRevision: record?.mappingRevision ?? null,
          instructionStructuredContentSha256:
            record?.instructionStructuredContentSha256 ?? null,
          reviewedBy: record?.reviewedBy ?? null,
          reviewedAt: record?.reviewedAt ?? null,
          indicationIcd10Codes: record?.indicationIcd10Codes ?? null,
          scopePayloadSha256: record?.scopePayloadSha256 ?? null,
          practitionerReference: null,
          actorId: input.actorId,
          operationId: null,
          payloadHash: null,
          correlationId: input.correlationId,
          result: record ? "OK" : "UNBOUND",
        });
        return {
          ok: true as const,
          scope: projected.scope,
          authoritySnapshot: projected.authoritySnapshot,
        };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          code: "CLINICAL_SCOPE_OUTCOME_UNKNOWN",
          message: "适用范围读取提交结果未知，请勿盲目重试写操作。",
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          code: "CLINICAL_SCOPE_STORE_UNCONFIGURED",
          message: "说明书临床适用范围持久化尚未就绪。",
        };
      }
      throw error;
    }
  }

  async decide(
    input: ClinicProductInstructionClinicalScopeDecideInput,
  ): Promise<ClinicProductInstructionClinicalScopeDecideResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const payload = clinicProductInstructionClinicalScopeOperationPayload({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
      decision: input.decision,
      expectedRevision: input.expectedRevision,
      expectedMappingRevision: input.expectedMappingRevision,
      expectedInstructionStructuredContentSha256:
        input.expectedInstructionStructuredContentSha256,
      expectedReviewedBy: input.expectedReviewedBy,
      expectedReviewedAt: input.expectedReviewedAt,
      indicationIcd10Codes: input.indicationIcd10Codes,
    });
    const payloadHash =
      hashClinicProductInstructionClinicalScopePayload(payload);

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
              code: "CLINICAL_SCOPE_OPERATION_CONFLICT",
              message: "同一操作号已用于不同适用范围内容或操作者。",
            };
          }
          const stored = receipt.result_json as {
            decisionReceipt: ClinicProductInstructionClinicalScopeDecisionReceipt;
          };
          await lockScopeKey(sql, input);
          const current = await loadScopeRow(sql, input);
          const projected = await projectCurrentScope({
            sql,
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            knowledgeReleaseId: input.knowledgeReleaseId,
            instructionId: input.instructionId,
            record: current,
            now,
            nowIso,
            optionalReads: true,
          });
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
            mappingRevision: stored.decisionReceipt.mappingRevision,
            instructionStructuredContentSha256:
              stored.decisionReceipt.instructionStructuredContentSha256,
            reviewedBy: stored.decisionReceipt.reviewedBy,
            reviewedAt: stored.decisionReceipt.reviewedAt,
            indicationIcd10Codes: stored.decisionReceipt.indicationIcd10Codes,
            scopePayloadSha256: stored.decisionReceipt.scopePayloadSha256,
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
            currentScope: projected.scope,
          };
        }

        await lockScopeKey(sql, input);
        const existing = await loadScopeRow(sql, input);

        let binding: {
          catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
          sourceId: string;
          versionId: string;
          contentSha256: string;
          mappingRevision: number;
          instructionStructuredContentSha256: string;
          reviewedBy: string;
          reviewedAt: string;
          indicationIcd10Codes: readonly string[];
        } | null = null;

        if (input.decision === "CONFIRM") {
          if (
            input.expectedMappingRevision == null ||
            !input.expectedInstructionStructuredContentSha256 ||
            !input.expectedReviewedBy ||
            !input.expectedReviewedAt ||
            !input.indicationIcd10Codes
          ) {
            return {
              ok: false as const,
              code: "CLINICAL_SCOPE_VALIDATION_ERROR",
              message: "CONFIRM 缺少映射修订、审查快照或适应证编码。",
            };
          }

          const mapping = await loadMappingRowShared(sql, input);
          if (!mapping || mapping.status !== "BOUND") {
            return {
              ok: false as const,
              code: "CLINICAL_SCOPE_MAPPING_NOT_BOUND",
              message:
                "缺少本诊所 BOUND 的说明书平台来源映射，不能确认适用范围。",
            };
          }
          if (mapping.revision !== input.expectedMappingRevision) {
            return {
              ok: false as const,
              code: "CLINICAL_SCOPE_MAPPING_REVISION_MISMATCH",
              message: "expectedMappingRevision 与当前 BOUND 映射修订不一致。",
            };
          }

          const adoptionStatus = await loadAdoptionStatus(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            sourceId: mapping.sourceId,
            versionId: mapping.versionId,
            contentSha256: mapping.contentSha256,
          });
          if (adoptionStatus !== "ADOPTED") {
            return {
              ok: false as const,
              code: "CLINICAL_SCOPE_ADOPTION_NOT_EFFECTIVE",
              message: "映射目标平台版本未 ADOPTED，不能确认适用范围。",
            };
          }
          const load = await tryLoadProductInstructionSnapshot(sql, {
            versionId: mapping.versionId,
            nowIso,
          });
          const gate = evaluateProductGateFromLoad({
            sourceId: mapping.sourceId,
            versionId: mapping.versionId,
            contentSha256: mapping.contentSha256,
            load,
            now,
          });
          if (!gate.currentlyEligible) {
            return {
              ok: false as const,
              code: "CLINICAL_SCOPE_ADOPTION_NOT_EFFECTIVE",
              message: "映射目标平台版本当前不可用，不能确认适用范围。",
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

          const reviewOk = assertInstructionReviewSnapshotMatches({
            instruction: clinic.instruction,
            expectedInstructionStructuredContentSha256:
              input.expectedInstructionStructuredContentSha256,
            expectedReviewedBy: input.expectedReviewedBy,
            expectedReviewedAt: input.expectedReviewedAt,
          });
          if (reviewOk !== true) return reviewOk;

          const codesOk = assertSelectedCodesSupportedByInstruction({
            instruction: clinic.instruction,
            indicationIcd10Codes: input.indicationIcd10Codes,
          });
          if (codesOk !== true) return codesOk;

          binding = {
            catalogKind: mapping.catalogKind,
            sourceId: mapping.sourceId,
            versionId: mapping.versionId,
            contentSha256: mapping.contentSha256,
            mappingRevision: mapping.revision,
            instructionStructuredContentSha256:
              input.expectedInstructionStructuredContentSha256,
            reviewedBy: input.expectedReviewedBy,
            reviewedAt: input.expectedReviewedAt,
            indicationIcd10Codes: input.indicationIcd10Codes,
          };
        }

        const applied = applyClinicalScopeDecision({
          current: existing,
          decision: input.decision,
          expectedRevision: input.expectedRevision,
          binding,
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

        const write = await writeScopeWithCas(sql, {
          previous: existing,
          next: applied.next,
        });
        if (write !== true) return write;

        const decisionReceipt: ClinicProductInstructionClinicalScopeDecisionReceipt =
          {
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
          mappingRevision: applied.receipt.mappingRevision,
          instructionStructuredContentSha256:
            applied.receipt.instructionStructuredContentSha256,
          reviewedBy: applied.receipt.reviewedBy,
          reviewedAt: applied.receipt.reviewedAt,
          indicationIcd10Codes: applied.receipt.indicationIcd10Codes,
          scopePayloadSha256: applied.receipt.scopePayloadSha256,
          practitionerReference: applied.receipt.practitionerReference,
          actorId: input.actorId,
          operationId: input.operationId,
          payloadHash,
          correlationId: input.correlationId,
          result: "OK",
        });

        const projected = await projectCurrentScope({
          sql,
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          knowledgeReleaseId: input.knowledgeReleaseId,
          instructionId: input.instructionId,
          record: applied.next,
          now,
          nowIso,
          optionalReads: input.decision === "REVOKE",
        });

        return {
          ok: true as const,
          replayed: false,
          decisionReceipt,
          currentScope: projected.scope,
        };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          code: "CLINICAL_SCOPE_OUTCOME_UNKNOWN",
          message: "适用范围决策提交结果未知，请勿盲目重试写操作。",
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          code: "CLINICAL_SCOPE_STORE_UNCONFIGURED",
          message: "说明书临床适用范围持久化尚未就绪。",
        };
      }
      throw error;
    }
  }
}
