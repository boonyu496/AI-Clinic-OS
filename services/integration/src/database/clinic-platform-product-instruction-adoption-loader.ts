/**
 * ACI-0484 slice B: in-transaction product instruction version load/map.
 * Optional platform_drug_* reads use SAVEPOINT so 42P01 does not abort 25P02.
 * Does not alter PlatformDrugReferenceStore contracts.
 */

import {
  evaluateSelectedPlatformProductInstructionForAdoption,
  PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT,
  productPlatformUnavailableGate,
  projectPublicProductInstructionVersion,
  type PlatformProductInstructionVersionSnapshot,
  type PublicPlatformProductInstructionVersion,
} from "../domain/clinic-platform-product-instruction-adoption.js";
import {
  isPlatformInstructionCurrentlyEligible,
  type PlatformEligibilityEventKind,
  type PlatformLicenseScope,
  type PlatformLicenseStatus,
  type PlatformPublicationStatus,
  type PlatformReviewStatus,
  type PlatformKnowledgeSourceKind,
} from "../domain/platform-knowledge-scope.js";
import type { ClinicPlatformSourceAdoptionPlatformGate } from "../domain/clinic-platform-source-adoption.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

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
  source_kind: PlatformKnowledgeSourceKind;
  instruction_text: string | null;
  content_sha256: string;
  source_uri: string | null;
  source_locator: string | null;
  license_kind: string;
  license_scope: PlatformLicenseScope | null;
  license_reference: string | null;
  license_status: PlatformLicenseStatus;
  valid_until: Date | string | null;
  review_status: PlatformReviewStatus;
  publication_status: PlatformPublicationStatus;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
  imported_by: string | null;
};

type EligibilityRow = {
  event_kind: PlatformEligibilityEventKind;
  effective_at: Date | string;
};

function asIsoString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.toISOString();
}

export function isMissingProductPlatformRelationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code =
    "code" in error ? String((error as { code?: unknown }).code) : "";
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return (
    code === "42P01" ||
    (/platform_drug_reference|platform_drug_instruction_/i.test(message) &&
      /does not exist|undefined_table/i.test(message))
  );
}

function mapSnapshot(
  identity: IdentityRow,
  version: VersionRow,
  currentlyEligible: boolean,
): PlatformProductInstructionVersionSnapshot {
  return {
    referenceId: identity.reference_id,
    versionId: version.version_id,
    // Version hash covers nullable identity hash.
    contentSha256: version.content_sha256,
    approvalNumber: identity.approval_number,
    genericName: identity.generic_name,
    dosageForm: identity.dosage_form,
    strength: identity.strength,
    manufacturer: identity.manufacturer,
    versionLabel: version.version_label,
    instructionText: version.instruction_text,
    sourceKind: version.source_kind,
    licenseKind: version.license_kind,
    licenseScope: version.license_scope,
    licenseReference: version.license_reference,
    licenseStatus: version.license_status,
    validUntil: asIsoString(version.valid_until),
    reviewStatus: version.review_status,
    publicationStatus: version.publication_status,
    sourceUri: version.source_uri,
    sourceLocator: version.source_locator,
    importedBy: version.imported_by,
    reviewedBy: version.reviewed_by,
    reviewedAt: asIsoString(version.reviewed_at),
    currentlyEligible,
    identityContentSha256: identity.content_sha256,
  };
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
      effectiveAt: asIsoString(row.effective_at) ?? "",
    })),
    nowIso,
  );
}

async function loadIdentity(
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

async function loadVersionById(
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

/**
 * Load one version by version_id and verify identity; returns null if absent.
 */
export async function loadProductInstructionSnapshot(
  sql: SqlExecutor,
  input: { versionId: string; nowIso: string },
): Promise<PlatformProductInstructionVersionSnapshot | null> {
  const version = await loadVersionById(sql, input.versionId);
  if (!version) return null;
  const identity = await loadIdentity(sql, version.reference_id);
  if (!identity) return null;
  const currentlyEligible = await loadEligibility(
    sql,
    version.version_id,
    input.nowIso,
  );
  return mapSnapshot(identity, version, currentlyEligible);
}

export type ProductInstructionLoadResult =
  | {
      unavailable: false;
      snapshot: PlatformProductInstructionVersionSnapshot | null;
    }
  | { unavailable: true; snapshot: null };

/**
 * SAVEPOINT-guarded optional product platform read for ADOPT/REJECT/REVOKE gate.
 */
export async function tryLoadProductInstructionSnapshot(
  sql: SqlExecutor,
  input: { versionId: string; nowIso: string },
): Promise<ProductInstructionLoadResult> {
  const savepoint = "clinic_adoption_product_read";
  await sql.query(`SAVEPOINT ${savepoint}`, []);
  try {
    const snapshot = await loadProductInstructionSnapshot(sql, input);
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`, []);
    return { unavailable: false, snapshot };
  } catch (error) {
    await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
    if (isMissingProductPlatformRelationError(error)) {
      return { unavailable: true, snapshot: null };
    }
    throw error;
  }
}

export function evaluateProductGateFromLoad(input: {
  sourceId: string;
  versionId: string;
  contentSha256: string;
  load: ProductInstructionLoadResult;
  now?: Date;
}): ClinicPlatformSourceAdoptionPlatformGate {
  if (input.load.unavailable) {
    return productPlatformUnavailableGate();
  }
  return evaluateSelectedPlatformProductInstructionForAdoption({
    sourceId: input.sourceId,
    versionId: input.versionId,
    contentSha256: input.contentSha256,
    snapshot: input.load.snapshot,
    ...(input.now !== undefined ? { now: input.now } : {}),
  });
}

export type ProductInstructionVersionListLoadResult =
  | {
      ok: true;
      unavailable: false;
      versions: readonly PublicPlatformProductInstructionVersion[];
    }
  | {
      ok: false;
      unavailable: true;
      code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE";
      message: string;
    }
  | {
      ok: false;
      unavailable: false;
      code: "PLATFORM_PRODUCT_INSTRUCTION_CATALOG_UNAVAILABLE";
      message: string;
    };

/**
 * List canonical product versions (stable reference_id, version_id order).
 * Hard cap 100; over-limit returns typed 503-class failure (no silent truncate).
 */
export async function listProductInstructionVersionSnapshots(
  sql: SqlExecutor,
  input: {
    nowIso: string;
    referenceId?: string;
    now?: Date;
  },
): Promise<ProductInstructionVersionListLoadResult> {
  const savepoint = "clinic_adoption_product_list";
  await sql.query(`SAVEPOINT ${savepoint}`, []);
  try {
    const params: unknown[] = [];
    let filter = "";
    if (input.referenceId) {
      params.push(input.referenceId);
      filter = ` WHERE v.reference_id = $1`;
    }
    const limitPlusOne = PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT + 1;
    params.push(limitPlusOne);
    const limitParam = `$${params.length}`;
    type JoinedRow = VersionRow & {
      approval_number: string;
      generic_name: string;
      dosage_form: string;
      strength: string;
      manufacturer: string;
      identity_content_sha256: string | null;
    };
    const { rows } = await sql.query<JoinedRow>(
      `SELECT v.version_id, v.reference_id, v.version_label, v.source_kind,
              v.instruction_text, v.content_sha256, v.source_uri, v.source_locator,
              v.license_kind, v.license_scope, v.license_reference, v.license_status,
              v.valid_until, v.review_status, v.publication_status, v.reviewed_by,
              v.reviewed_at, v.imported_by,
              i.approval_number, i.generic_name, i.dosage_form, i.strength,
              i.manufacturer, i.content_sha256 AS identity_content_sha256
         FROM platform_drug_instruction_version v
         INNER JOIN platform_drug_reference i ON i.reference_id = v.reference_id
         ${filter}
        ORDER BY v.reference_id ASC, v.version_id ASC
        LIMIT ${limitParam}`,
      params,
    );

    if (rows.length > PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT) {
      await sql.query(`RELEASE SAVEPOINT ${savepoint}`, []);
      return {
        ok: false,
        unavailable: false,
        code: "PLATFORM_PRODUCT_INSTRUCTION_CATALOG_UNAVAILABLE",
        message:
          "产品说明书版本目录范围过大，请按 referenceId 缩小查询；系统不会静默截断。",
      };
    }

    const now = input.now ?? new Date(input.nowIso);
    const versions: PublicPlatformProductInstructionVersion[] = [];
    for (const row of rows) {
      const identity: IdentityRow = {
        reference_id: row.reference_id,
        approval_number: row.approval_number,
        generic_name: row.generic_name,
        dosage_form: row.dosage_form,
        strength: row.strength,
        manufacturer: row.manufacturer,
        content_sha256: row.identity_content_sha256,
      };
      const version: VersionRow = {
        version_id: row.version_id,
        reference_id: row.reference_id,
        version_label: row.version_label,
        source_kind: row.source_kind,
        instruction_text: row.instruction_text,
        content_sha256: row.content_sha256,
        source_uri: row.source_uri,
        source_locator: row.source_locator,
        license_kind: row.license_kind,
        license_scope: row.license_scope,
        license_reference: row.license_reference,
        license_status: row.license_status,
        valid_until: row.valid_until,
        review_status: row.review_status,
        publication_status: row.publication_status,
        reviewed_by: row.reviewed_by,
        reviewed_at: row.reviewed_at,
        imported_by: row.imported_by,
      };
      const currentlyEligible = await loadEligibility(
        sql,
        version.version_id,
        input.nowIso,
      );
      const snapshot = mapSnapshot(identity, version, currentlyEligible);
      const gate = evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: snapshot.referenceId,
        versionId: snapshot.versionId,
        contentSha256: snapshot.contentSha256,
        snapshot,
        now,
      });
      versions.push(
        projectPublicProductInstructionVersion({
          snapshot,
          platformGate: gate,
        }),
      );
    }
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`, []);
    return { ok: true, unavailable: false, versions };
  } catch (error) {
    await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
    if (isMissingProductPlatformRelationError(error)) {
      return {
        ok: false,
        unavailable: true,
        code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
        message: "平台产品说明书闸门暂不可用。",
      };
    }
    throw error;
  }
}
