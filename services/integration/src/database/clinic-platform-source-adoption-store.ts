import { randomUUID } from "node:crypto";
import {
  applyAdoptionDecision,
  clinicPlatformSourceAdoptionOperationPayload,
  defaultPendingAdoption,
  evaluateSelectedPlatformSourceForAdoption,
  hashClinicPlatformSourceAdoptionPayload,
  isClinicPlatformCatalogSourceAdoptionKind,
  isPlatformProductInstructionAdoptionKind,
  projectPublicAdoption,
  type ClinicPlatformSourceAdoptionCatalogKind,
  type ClinicPlatformSourceAdoptionDecisionReceipt,
  type ClinicPlatformSourceAdoptionPlatformGate,
  type ClinicPlatformSourceAdoptionRecord,
  type ClinicPlatformSourceAdoptionStatus,
  type PublicClinicPlatformSourceAdoption,
} from "../domain/clinic-platform-source-adoption.js";
import {
  applyPlatformSourceEligibility,
  type PlatformCatalogSourceKind,
  type PlatformKnowledgeSourceVersion,
} from "../domain/platform-knowledge-source.js";
import type {
  PlatformEligibilityEventKind,
  PlatformLicenseScope,
  PlatformLicenseStatus,
  PlatformPublicationStatus,
  PlatformReviewStatus,
} from "../domain/platform-knowledge-scope.js";
import type {
  ClinicPlatformProductInstructionVersionListInput,
  ClinicPlatformProductInstructionVersionListResult,
  ClinicPlatformSourceAdoptionDecideInput,
  ClinicPlatformSourceAdoptionDecideResult,
  ClinicPlatformSourceAdoptionListInput,
  ClinicPlatformSourceAdoptionListResult,
  ClinicPlatformSourceAdoptionStore,
} from "../ports/clinic-platform-source-adoption-store.js";
import {
  evaluateProductGateFromLoad,
  listProductInstructionVersionSnapshots,
  tryLoadProductInstructionSnapshot,
} from "./clinic-platform-product-instruction-adoption-loader.js";
import { PostgresClinicInstructionOriginMappingStore } from "./clinic-instruction-origin-mapping-store.js";
import { PostgresClinicProductInstructionClinicalScopeStore } from "./clinic-product-instruction-clinical-scope-store.js";
import type { ClinicInstructionOriginMappingStore } from "../ports/clinic-instruction-origin-mapping-store.js";
import type { ClinicProductInstructionClinicalScopeStore } from "../ports/clinic-product-instruction-clinical-scope-store.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

const DECIDE_ACTION = "DECIDE";

type AdoptionRow = {
  tenant_id: string;
  clinic_id: string;
  catalog_kind: ClinicPlatformSourceAdoptionCatalogKind;
  source_id: string;
  version_id: string;
  content_sha256: string;
  status: ClinicPlatformSourceAdoptionStatus;
  revision: number;
  applicability: string;
  decision_note: string | null;
  practitioner_reference: string | null;
  actor_id: string | null;
  decided_at: Date | string | null;
  correlation_id: string | null;
};

type VersionRow = {
  version_id: string;
  source_id: string;
  source_kind: PlatformCatalogSourceKind;
  title: string;
  publisher: string;
  version_label: string;
  effective_date: Date | string | null;
  valid_until: Date | string | null;
  applicability: string;
  content_sha256: string | null;
  chapter: string | null;
  page_or_paragraph: string | null;
  source_url: string | null;
  license_kind: string | null;
  license_scope: PlatformLicenseScope;
  license_reference: string | null;
  license_status: PlatformLicenseStatus;
  review_status: PlatformReviewStatus;
  publication_status: PlatformPublicationStatus;
  imported_by: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
  is_synthetic_test_only: boolean;
};

type InvalidationRow = {
  version_id: string;
  event_kind: PlatformEligibilityEventKind;
  effective_at: Date | string;
};

type ReceiptRow = {
  actor_id: string;
  payload_hash: string;
  result_json: unknown;
};

function asIsoString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.toISOString();
}

function asDateString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code =
    "code" in error ? String((error as { code?: unknown }).code) : "";
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return (
    code === "42P01" ||
    (/clinic_platform_source_adoption|platform_knowledge_source_/i.test(
      message,
    ) &&
      /does not exist|undefined_table/i.test(message))
  );
}

function mapAdoptionRow(row: AdoptionRow): ClinicPlatformSourceAdoptionRecord {
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    catalogKind: row.catalog_kind,
    sourceId: row.source_id,
    versionId: row.version_id,
    contentSha256: row.content_sha256,
    status: row.status,
    revision: row.revision,
    applicability: row.applicability,
    decisionNote: row.decision_note,
    practitionerReference: row.practitioner_reference,
    actorId: row.actor_id,
    decidedAt: asIsoString(row.decided_at),
    correlationId: row.correlation_id,
  };
}

function mapVersion(
  row: VersionRow,
  currentlyEligible: boolean,
): PlatformKnowledgeSourceVersion {
  return {
    sourceId: row.source_id,
    versionId: row.version_id,
    sourceKind: row.source_kind,
    title: row.title,
    publisher: row.publisher,
    versionLabel: row.version_label,
    effectiveDate: asDateString(row.effective_date),
    validUntil: asIsoString(row.valid_until),
    applicability: row.applicability,
    contentSha256: row.content_sha256,
    chapter: row.chapter,
    pageOrParagraph: row.page_or_paragraph,
    sourceUrl: row.source_url,
    licenseKind: row.license_kind,
    licenseScope: row.license_scope,
    licenseReference: row.license_reference,
    licenseStatus: row.license_status,
    reviewStatus: row.review_status,
    publicationStatus: row.publication_status,
    importedBy: row.imported_by,
    reviewedBy: row.reviewed_by,
    reviewedAt: asIsoString(row.reviewed_at),
    currentlyEligible,
    isSyntheticTestOnly: row.is_synthetic_test_only === true,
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

async function lockAdoptionKey(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    catalogKind: string;
    sourceId: string;
    versionId: string;
    contentSha256: string;
  },
): Promise<void> {
  await sql.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    JSON.stringify([
      "adoption-key",
      input.tenantId,
      input.clinicId,
      input.catalogKind,
      input.sourceId,
      input.versionId,
      input.contentSha256,
    ]),
  ]);
}

/**
 * Private adapter: read platform catalog rows in-transaction and map fields.
 * Reuses domain predicates; does not alter PlatformKnowledgeSourceCatalogRepository.
 */
async function loadPlatformCatalogRecords(
  sql: SqlExecutor,
  nowIso: string,
): Promise<PlatformKnowledgeSourceVersion[]> {
  const versions = await sql.query<VersionRow>(
    `SELECT version_id, source_id, source_kind, title, publisher, version_label,
            effective_date, valid_until, applicability, content_sha256, chapter,
            page_or_paragraph, source_url, license_kind, license_scope,
            license_reference, license_status, review_status, publication_status,
            imported_by, reviewed_by, reviewed_at, is_synthetic_test_only
       FROM platform_knowledge_source_version
      ORDER BY source_kind, source_id, created_at DESC`,
    [],
  );
  const invalidations = await sql.query<InvalidationRow>(
    `SELECT version_id, event_kind, effective_at
       FROM platform_knowledge_source_invalidation_event
      ORDER BY effective_at ASC, created_at ASC`,
    [],
  );
  const eventsByVersion = new Map<
    string,
    { eventKind: PlatformEligibilityEventKind; effectiveAt: string }[]
  >();
  for (const row of invalidations.rows) {
    const list = eventsByVersion.get(row.version_id) ?? [];
    list.push({
      eventKind: row.event_kind,
      effectiveAt: asIsoString(row.effective_at) ?? nowIso,
    });
    eventsByVersion.set(row.version_id, list);
  }
  return versions.rows.map((row) =>
    mapVersion(
      row,
      applyPlatformSourceEligibility(
        eventsByVersion.get(row.version_id) ?? [],
        nowIso,
      ),
    ),
  );
}

/**
 * Optional catalog read inside the adoption transaction.
 * A missing platform catalog relation must not abort state/audit/receipt writes:
 * recover via SAVEPOINT so REJECT/REVOKE can still proceed; ADOPT stays fail-closed.
 */
async function tryLoadPlatformCatalogRecords(
  sql: SqlExecutor,
  nowIso: string,
): Promise<{
  records: PlatformKnowledgeSourceVersion[];
  unavailable: boolean;
}> {
  const savepoint = "clinic_adoption_catalog_read";
  await sql.query(`SAVEPOINT ${savepoint}`, []);
  try {
    const records = await loadPlatformCatalogRecords(sql, nowIso);
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`, []);
    return { records, unavailable: false };
  } catch (error) {
    await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
    if (isMissingRelationError(error)) {
      return { records: [], unavailable: true };
    }
    throw error;
  }
}

async function loadAdoptionRow(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
    sourceId: string;
    versionId: string;
    contentSha256: string;
  },
): Promise<ClinicPlatformSourceAdoptionRecord | null> {
  const { rows } = await sql.query<AdoptionRow>(
    `SELECT tenant_id, clinic_id, catalog_kind, source_id, version_id, content_sha256,
            status, revision, applicability, decision_note, practitioner_reference,
            actor_id, decided_at, correlation_id
       FROM clinic_platform_source_adoption
      WHERE tenant_id = $1 AND clinic_id = $2 AND catalog_kind = $3
        AND source_id = $4 AND version_id = $5 AND content_sha256 = $6
      FOR UPDATE`,
    [
      input.tenantId,
      input.clinicId,
      input.catalogKind,
      input.sourceId,
      input.versionId,
      input.contentSha256,
    ],
  );
  return rows[0] ? mapAdoptionRow(rows[0]) : null;
}

async function insertAudit(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    catalogKind: string;
    sourceId: string;
    versionId: string;
    contentSha256: string;
    action: string;
    fromStatus: string | null;
    toStatus: string | null;
    fromRevision: number | null;
    toRevision: number | null;
    decision: string | null;
    applicability: string | null;
    decisionNote: string | null;
    practitionerReference: string | null;
    actorId: string;
    operationId: string | null;
    payloadHash: string | null;
    correlationId: string;
    result: string;
  },
): Promise<void> {
  await sql.query(
    `INSERT INTO clinic_platform_source_adoption_audit (
       id, tenant_id, clinic_id, catalog_kind, source_id, version_id, content_sha256,
       action, from_status, to_status, from_revision, to_revision, decision,
       applicability, decision_note, practitioner_reference, actor_id, operation_id,
       payload_hash, correlation_id, result
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
     )`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.catalogKind,
      input.sourceId,
      input.versionId,
      input.contentSha256,
      input.action,
      input.fromStatus,
      input.toStatus,
      input.fromRevision,
      input.toRevision,
      input.decision,
      input.applicability,
      input.decisionNote,
      input.practitionerReference,
      input.actorId,
      input.operationId,
      input.payloadHash,
      input.correlationId,
      input.result,
    ],
  );
}

async function loadReceipt(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    operationId: string;
  },
): Promise<ReceiptRow | undefined> {
  const { rows } = await sql.query<ReceiptRow>(
    `SELECT actor_id, payload_hash, result_json
       FROM clinic_platform_source_adoption_operation_receipt
      WHERE tenant_id = $1 AND clinic_id = $2 AND operation_id = $3 AND action = $4`,
    [input.tenantId, input.clinicId, input.operationId, DECIDE_ACTION],
  );
  return rows[0];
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
    `INSERT INTO clinic_platform_source_adoption_operation_receipt (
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

/**
 * CAS write: concurrent first create uses unique PK; updates use status+revision.
 */
async function writeAdoptionWithCas(
  sql: SqlExecutor,
  input: {
    previous: ClinicPlatformSourceAdoptionRecord | null;
    next: ClinicPlatformSourceAdoptionRecord;
  },
): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  if (!input.previous) {
    try {
      await sql.query(
        `INSERT INTO clinic_platform_source_adoption (
           tenant_id, clinic_id, catalog_kind, source_id, version_id, content_sha256,
           status, revision, applicability, decision_note, practitioner_reference,
           actor_id, decided_at, correlation_id, updated_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now()
         )`,
        [
          input.next.tenantId,
          input.next.clinicId,
          input.next.catalogKind,
          input.next.sourceId,
          input.next.versionId,
          input.next.contentSha256,
          input.next.status,
          input.next.revision,
          input.next.applicability,
          input.next.decisionNote,
          input.next.practitionerReference,
          input.next.actorId,
          input.next.decidedAt,
          input.next.correlationId,
        ],
      );
      return { ok: true };
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String((error as { code?: unknown }).code)
          : "";
      if (code === "23505") {
        return {
          ok: false,
          code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
          message: "并发首次纳入冲突，请重新加载当前决策后重试。",
        };
      }
      throw error;
    }
  }

  const updated = await sql.query<{ revision: number }>(
    `UPDATE clinic_platform_source_adoption
        SET status = $1,
            revision = $2,
            applicability = $3,
            decision_note = $4,
            practitioner_reference = $5,
            actor_id = $6,
            decided_at = $7,
            correlation_id = $8,
            updated_at = now()
      WHERE tenant_id = $9 AND clinic_id = $10 AND catalog_kind = $11
        AND source_id = $12 AND version_id = $13 AND content_sha256 = $14
        AND status = $15 AND revision = $16
      RETURNING revision`,
    [
      input.next.status,
      input.next.revision,
      input.next.applicability,
      input.next.decisionNote,
      input.next.practitionerReference,
      input.next.actorId,
      input.next.decidedAt,
      input.next.correlationId,
      input.next.tenantId,
      input.next.clinicId,
      input.next.catalogKind,
      input.next.sourceId,
      input.next.versionId,
      input.next.contentSha256,
      input.previous.status,
      input.previous.revision,
    ],
  );
  if (updated.rows.length !== 1) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
      message: "expectedStatus/expectedRevision 与当前决策不一致，请重新加载。",
    };
  }
  return { ok: true };
}

function unavailableGate(): ClinicPlatformSourceAdoptionPlatformGate {
  return {
    currentlyEligible: false,
    ready: false,
    catalogState: "unavailable",
    abstentionCode: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
    abstentionMessage: "平台来源闸门暂不可用。",
    reason: "unavailable",
  };
}

async function resolvePlatformGate(
  sql: SqlExecutor,
  input: {
    catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
    sourceId: string;
    versionId: string;
    contentSha256: string;
    catalogRecords: PlatformKnowledgeSourceVersion[];
    catalogUnavailable: boolean;
    now: Date;
    nowIso: string;
    forList?: boolean;
  },
): Promise<{
  gate: ClinicPlatformSourceAdoptionPlatformGate;
  productPlatformUnavailable: boolean;
}> {
  if (isPlatformProductInstructionAdoptionKind(input.catalogKind)) {
    const load = await tryLoadProductInstructionSnapshot(sql, {
      versionId: input.versionId,
      nowIso: input.nowIso,
    });
    return {
      gate: evaluateProductGateFromLoad({
        sourceId: input.sourceId,
        versionId: input.versionId,
        contentSha256: input.contentSha256,
        load,
        now: input.now,
      }),
      productPlatformUnavailable: load.unavailable,
    };
  }
  if (!isClinicPlatformCatalogSourceAdoptionKind(input.catalogKind)) {
    return {
      gate: unavailableGate(),
      productPlatformUnavailable: false,
    };
  }
  // List projection treats empty catalog as unavailable; decide evaluates missing.
  const gate = input.catalogUnavailable
    ? unavailableGate()
    : input.catalogRecords.length === 0 && input.forList
      ? unavailableGate()
      : evaluateSelectedPlatformSourceForAdoption({
          catalogKind: input.catalogKind,
          sourceId: input.sourceId,
          versionId: input.versionId,
          contentSha256: input.contentSha256,
          records: input.catalogRecords,
          now: input.now,
        });
  return { gate, productPlatformUnavailable: false };
}

export class PostgresClinicPlatformSourceAdoptionStore implements ClinicPlatformSourceAdoptionStore {
  readonly instructionOriginMappings: ClinicInstructionOriginMappingStore;
  readonly clinicalScopes: ClinicProductInstructionClinicalScopeStore;

  constructor(private readonly database: TransactionalSqlExecutor) {
    this.instructionOriginMappings =
      new PostgresClinicInstructionOriginMappingStore(database);
    this.clinicalScopes =
      new PostgresClinicProductInstructionClinicalScopeStore(database);
  }

  async listAdoptions(
    input: ClinicPlatformSourceAdoptionListInput,
  ): Promise<ClinicPlatformSourceAdoptionListResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    try {
      return await this.database.transaction(async (sql) => {
        const params: unknown[] = [input.tenantId, input.clinicId];
        let filter = "";
        if (input.catalogKind) {
          params.push(input.catalogKind);
          filter = ` AND catalog_kind = $3`;
        }
        const { rows } = await sql.query<AdoptionRow>(
          `SELECT tenant_id, clinic_id, catalog_kind, source_id, version_id, content_sha256,
                  status, revision, applicability, decision_note, practitioner_reference,
                  actor_id, decided_at, correlation_id
             FROM clinic_platform_source_adoption
            WHERE tenant_id = $1 AND clinic_id = $2${filter}
            ORDER BY catalog_kind, source_id, version_id`,
          params,
        );

        const catalog = await tryLoadPlatformCatalogRecords(sql, nowIso);
        const platformRecords = catalog.records;

        const adoptions: PublicClinicPlatformSourceAdoption[] = [];
        for (const row of rows) {
          const record = mapAdoptionRow(row);
          const { gate } = await resolvePlatformGate(sql, {
            catalogKind: record.catalogKind,
            sourceId: record.sourceId,
            versionId: record.versionId,
            contentSha256: record.contentSha256,
            catalogRecords: platformRecords,
            catalogUnavailable: catalog.unavailable,
            now,
            nowIso,
            forList: true,
          });
          adoptions.push(projectPublicAdoption({ record, platformGate: gate }));
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            catalogKind: record.catalogKind,
            sourceId: record.sourceId,
            versionId: record.versionId,
            contentSha256: record.contentSha256,
            action: "READ",
            fromStatus: record.status,
            toStatus: record.status,
            fromRevision: record.revision,
            toRevision: record.revision,
            decision: null,
            applicability: record.applicability,
            decisionNote: null,
            practitionerReference: record.practitionerReference,
            actorId: input.actorId,
            operationId: null,
            payloadHash: null,
            correlationId: input.correlationId,
            result: "OK",
          });
        }

        if (rows.length === 0) {
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            catalogKind: input.catalogKind ?? "PLATFORM_PHARMACOPOEIA",
            sourceId: "",
            versionId: "",
            contentSha256: "0".repeat(64),
            action: "READ_LIST",
            fromStatus: null,
            toStatus: null,
            fromRevision: null,
            toRevision: null,
            decision: null,
            applicability: null,
            decisionNote: null,
            practitionerReference: null,
            actorId: input.actorId,
            operationId: null,
            payloadHash: null,
            correlationId: input.correlationId,
            result: "EMPTY",
          });
        }

        return { ok: true as const, adoptions };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
          message: "纳入状态读取提交结果未知，请勿盲目重试写操作。",
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          code: "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
          message: "诊所平台来源纳入持久化尚未就绪。",
        };
      }
      return {
        ok: false,
        code: "PLATFORM_SOURCE_ADOPTION_UNAVAILABLE",
        message: "诊所平台来源纳入暂不可用。",
      };
    }
  }

  async decide(
    input: ClinicPlatformSourceAdoptionDecideInput,
  ): Promise<ClinicPlatformSourceAdoptionDecideResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const payload = clinicPlatformSourceAdoptionOperationPayload({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      catalogKind: input.catalogKind,
      sourceId: input.sourceId,
      versionId: input.versionId,
      contentSha256: input.contentSha256,
      decision: input.decision,
      expectedStatus: input.expectedStatus,
      expectedRevision: input.expectedRevision,
      applicability: input.applicability,
      decisionNote: input.decisionNote,
    });
    const payloadHash = hashClinicPlatformSourceAdoptionPayload(payload);

    try {
      return await this.database.transaction(async (sql) => {
        await lockOperation(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
          action: DECIDE_ACTION,
        });

        const receipt = await loadReceipt(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          operationId: input.operationId,
        });
        if (receipt) {
          if (
            receipt.actor_id !== input.actorId ||
            receipt.payload_hash !== payloadHash
          ) {
            return {
              ok: false as const,
              code: "PLATFORM_SOURCE_ADOPTION_OPERATION_CONFLICT",
              message: "同一操作号已用于不同决策内容或操作者。",
            };
          }
          const stored = receipt.result_json as {
            decisionReceipt: ClinicPlatformSourceAdoptionDecisionReceipt;
          };
          await lockAdoptionKey(sql, input);
          const currentRow = await loadAdoptionRow(sql, input);
          const current =
            currentRow ??
            defaultPendingAdoption({
              tenantId: input.tenantId,
              clinicId: input.clinicId,
              catalogKind: input.catalogKind,
              sourceId: input.sourceId,
              versionId: input.versionId,
              contentSha256: input.contentSha256,
            });
          const catalog = await tryLoadPlatformCatalogRecords(sql, nowIso);
          const resolved = await resolvePlatformGate(sql, {
            catalogKind: input.catalogKind,
            sourceId: input.sourceId,
            versionId: input.versionId,
            contentSha256: input.contentSha256,
            catalogRecords: catalog.records,
            catalogUnavailable: catalog.unavailable,
            now,
            nowIso,
          });
          const currentDecision = projectPublicAdoption({
            record: current,
            platformGate: resolved.gate,
          });
          await insertAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            catalogKind: input.catalogKind,
            sourceId: input.sourceId,
            versionId: input.versionId,
            contentSha256: input.contentSha256,
            action: "DECIDE_REPLAYED",
            fromStatus: stored.decisionReceipt.fromStatus,
            toStatus: stored.decisionReceipt.toStatus,
            fromRevision: stored.decisionReceipt.fromRevision,
            toRevision: stored.decisionReceipt.toRevision,
            decision: stored.decisionReceipt.decision,
            applicability: stored.decisionReceipt.applicability,
            decisionNote: stored.decisionReceipt.decisionNote,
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
            currentDecision,
          };
        }

        await lockAdoptionKey(sql, input);
        const existing = await loadAdoptionRow(sql, input);
        const current =
          existing ??
          defaultPendingAdoption({
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            catalogKind: input.catalogKind,
            sourceId: input.sourceId,
            versionId: input.versionId,
            contentSha256: input.contentSha256,
          });

        // Optional source-read: SAVEPOINT recovers 42P01 without aborting the
        // outer state+audit+receipt transaction. ADOPT remains fail-closed.
        const catalog = await tryLoadPlatformCatalogRecords(sql, nowIso);
        const resolved = await resolvePlatformGate(sql, {
          catalogKind: input.catalogKind,
          sourceId: input.sourceId,
          versionId: input.versionId,
          contentSha256: input.contentSha256,
          catalogRecords: catalog.records,
          catalogUnavailable: catalog.unavailable,
          now,
          nowIso,
        });
        const gate = resolved.gate;
        const platformCatalogUnavailable =
          isPlatformProductInstructionAdoptionKind(input.catalogKind)
            ? resolved.productPlatformUnavailable
            : catalog.unavailable;

        if (input.decision === "ADOPT" && platformCatalogUnavailable) {
          return {
            ok: false as const,
            code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
            message: isPlatformProductInstructionAdoptionKind(input.catalogKind)
              ? "平台产品说明书不可用，无法核验 ADOPT。"
              : "平台来源目录不可用，无法核验 ADOPT。",
          };
        }

        const applied = applyAdoptionDecision({
          current,
          decision: input.decision,
          expectedStatus: input.expectedStatus,
          expectedRevision: input.expectedRevision,
          applicability: input.applicability,
          decisionNote: input.decisionNote,
          platformGate: gate,
          practitionerReference: input.practitionerReference,
          actorId: input.actorId,
          decidedAt: nowIso,
          correlationId: input.correlationId,
        });
        if (!applied.ok) return applied;

        const write = await writeAdoptionWithCas(sql, {
          previous: existing,
          next: applied.next,
        });
        if (!write.ok) return write;

        const decisionReceipt: ClinicPlatformSourceAdoptionDecisionReceipt = {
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
          catalogKind: input.catalogKind,
          sourceId: input.sourceId,
          versionId: input.versionId,
          contentSha256: input.contentSha256,
          action: "DECIDE",
          fromStatus: applied.receipt.fromStatus,
          toStatus: applied.receipt.toStatus,
          fromRevision: applied.receipt.fromRevision,
          toRevision: applied.receipt.toRevision,
          decision: applied.receipt.decision,
          applicability: applied.receipt.applicability,
          decisionNote: applied.receipt.decisionNote,
          practitionerReference: applied.receipt.practitionerReference,
          actorId: input.actorId,
          operationId: input.operationId,
          payloadHash,
          correlationId: input.correlationId,
          result: "OK",
        });

        const currentDecision = projectPublicAdoption({
          record: applied.next,
          platformGate: gate,
        });

        return {
          ok: true as const,
          replayed: false,
          decisionReceipt,
          currentDecision,
        };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
          message: "纳入决策提交结果未知，请勿盲目重试写操作。",
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          code: "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
          message: "诊所平台来源纳入持久化尚未就绪。",
        };
      }
      throw error;
    }
  }

  async listProductInstructionVersions(
    input: ClinicPlatformProductInstructionVersionListInput,
  ): Promise<ClinicPlatformProductInstructionVersionListResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    try {
      return await this.database.transaction(async (sql) => {
        const listed = await listProductInstructionVersionSnapshots(sql, {
          nowIso,
          now,
          ...(input.referenceId !== undefined
            ? { referenceId: input.referenceId }
            : {}),
        });
        if (!listed.ok) {
          return {
            ok: false as const,
            code: listed.code,
            message: listed.message,
          };
        }

        await insertAudit(sql, {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
          sourceId: input.referenceId ?? "",
          versionId: "",
          contentSha256: "0".repeat(64),
          action: "READ_PRODUCT_VERSIONS",
          fromStatus: null,
          toStatus: null,
          fromRevision: null,
          toRevision: null,
          decision: null,
          applicability: null,
          decisionNote: null,
          practitionerReference: null,
          actorId: input.actorId,
          operationId: null,
          payloadHash: null,
          correlationId: input.correlationId,
          result: listed.versions.length === 0 ? "EMPTY" : "OK",
        });

        return { ok: true as const, versions: listed.versions };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
          message: "产品说明书版本元数据读取提交结果未知，请勿盲目重试写操作。",
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          code: "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
          message: "诊所平台来源纳入持久化尚未就绪。",
        };
      }
      // Audit write failure must fail closed — not degraded as missing platform tables.
      throw error;
    }
  }
}
