import { randomUUID } from "node:crypto";
import {
  applyPlatformSourceEligibility,
  evaluatePlatformKnowledgeSourceCatalog,
  unavailablePlatformKnowledgeSourceCatalog,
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
  PlatformKnowledgeSourceCatalogReadInput,
  PlatformKnowledgeSourceCatalogReadResult,
  PlatformKnowledgeSourceCatalogRepository,
} from "../ports/platform-knowledge-source-catalog-repository.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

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

function asDateString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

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
    (/platform_knowledge_source_/i.test(message) &&
      /does not exist|undefined_table/i.test(message))
  );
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

async function insertAccessAudit(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    correlationId: string;
    result: string;
    sourceId: string | null;
    versionId: string | null;
  },
): Promise<void> {
  await sql.query(
    `INSERT INTO platform_knowledge_source_access_audit (
       id, tenant_id, clinic_id, actor_id, source_id, version_id, result, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.actorId,
      input.sourceId,
      input.versionId,
      input.result,
      input.correlationId,
    ],
  );
}

export class PostgresPlatformKnowledgeSourceCatalogRepository implements PlatformKnowledgeSourceCatalogRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async listCatalog(
    input: PlatformKnowledgeSourceCatalogReadInput,
  ): Promise<PlatformKnowledgeSourceCatalogReadResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();

    try {
      return await this.database.transaction(async (sql) => {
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

        const records = versions.rows.map((row) =>
          mapVersion(
            row,
            applyPlatformSourceEligibility(
              eventsByVersion.get(row.version_id) ?? [],
              nowIso,
            ),
          ),
        );
        const view = evaluatePlatformKnowledgeSourceCatalog(records, now);

        if (view.sources.length === 0) {
          await insertAccessAudit(sql, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            actorId: input.actorId,
            correlationId: input.correlationId,
            result: view.state.toUpperCase(),
            sourceId: null,
            versionId: null,
          });
        } else {
          for (const source of view.sources) {
            await insertAccessAudit(sql, {
              tenantId: input.tenantId,
              clinicId: input.clinicId,
              actorId: input.actorId,
              correlationId: input.correlationId,
              result: view.state.toUpperCase(),
              sourceId: source.sourceId,
              versionId: source.versionId,
            });
          }
        }

        return { ok: true as const, view };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        return {
          ok: false,
          reason: "unavailable",
          view: unavailablePlatformKnowledgeSourceCatalog(),
        };
      }
      if (isMissingRelationError(error)) {
        return {
          ok: false,
          reason: "unavailable",
          view: unavailablePlatformKnowledgeSourceCatalog(),
        };
      }
      return {
        ok: false,
        reason: "unavailable",
        view: unavailablePlatformKnowledgeSourceCatalog(),
      };
    }
  }
}
