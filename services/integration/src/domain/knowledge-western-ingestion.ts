import type { KnowledgeReleaseProvenance } from "./knowledge-provenance.js";
import { createHash } from "node:crypto";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import {
  evaluateKnowledgeChildScope,
  evaluateKnowledgeContentUniqueness,
  evaluateKnowledgeReleaseScope,
} from "./knowledge-reference-scope.js";

export class KnowledgeContentHashConflictError extends Error {
  readonly code = "KNOWLEDGE_CONTENT_HASH_CONFLICT" as const;

  constructor(message = "同一租户与诊所下内容哈希必须唯一。") {
    super(message);
    this.name = "KnowledgeContentHashConflictError";
  }
}

export class KnowledgeIdentityConflictError extends Error {
  readonly code = "KNOWLEDGE_ID_CONFLICT" as const;

  constructor(message = "发布批次、药品或审计标识必须唯一。") {
    super(message);
    this.name = "KnowledgeIdentityConflictError";
  }
}

export class KnowledgeImportPersistError extends Error {
  readonly code = "KNOWLEDGE_IMPORT_PERSIST_FAILED" as const;

  constructor(message: string) {
    super(message);
    this.name = "KnowledgeImportPersistError";
  }
}

export class KnowledgeWriteOutcomeUnknownError extends Error {
  readonly code = "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN" as const;

  constructor(
    message = "知识写入提交结果无法确认。请用同一 releaseId/auditId 只读核对，不要换新键盲重试。",
  ) {
    super(message);
    this.name = "KnowledgeWriteOutcomeUnknownError";
  }
}

export function isKnowledgeWriteOutcomeUnknownError(
  error: unknown,
): error is KnowledgeWriteOutcomeUnknownError {
  return (
    error instanceof KnowledgeWriteOutcomeUnknownError ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN")
  );
}

export const westernKnowledgeDrugIdNamespace =
  "3d1c6f2a-0b71-5e4a-9f33-7c8e2a91d014";
export const westernKnowledgeSyntheticDatasetId = "nedl-2026-synthetic";
export const westernKnowledgeOfficialDatasetId = "nedl-2026-identity";
export const westernKnowledgeFixtureImporterRole =
  "KNOWLEDGE_FIXTURE_IMPORTER" as const;
const catalogUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function uuidToBytes(value: string): Buffer {
  return Buffer.from(value.replaceAll("-", ""), "hex");
}

function uuidV5(namespace: string, name: string): string {
  const digest = createHash("sha1")
    .update(uuidToBytes(namespace))
    .update(name)
    .digest()
    .subarray(0, 16);
  digest[6] = (digest[6]! & 0x0f) | 0x50;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = digest.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function isKnowledgeCatalogUuid(value: string): boolean {
  return catalogUuidPattern.test(value);
}

export function stableWesternKnowledgeDrugId(nedlCode: string): string {
  return uuidV5(westernKnowledgeDrugIdNamespace, `nedl:${nedlCode}`);
}

export function westernKnowledgeDrugRowId(input: {
  tenantId: string;
  clinicId: string;
  releaseId: string;
  nedlCode: string;
}): string {
  return uuidV5(
    westernKnowledgeDrugIdNamespace,
    `row:${input.tenantId}:${input.clinicId}:${input.releaseId}:${input.nedlCode}`,
  );
}

export const westernKnowledgeGeneratedBy =
  "tools/knowledge-ingestion/scripts/import_western_reference.py";
export const westernKnowledgeOfficialGeneratedBy =
  "tools/knowledge-ingestion/scripts/parse_nedl_identity.py";

export const westernKnowledgeWp21Allowlist = {
  tenantIds: ["ten_a"],
  clinicIds: ["cli_a", "cli_b"],
  actorIds: ["importer@host"],
} as const;

export const westernKnowledgeWp21OfficialAllowlist = {
  tenantIds: ["ten_a"],
  clinicIds: ["cli_a", "cli_b"],
  actorIds: ["importer@host"],
} as const;

export const westernKnowledgeWp21OfficialProductLinks = [
  {
    nedlCode: "NEDL-W-001",
    genericName: "阿莫西林",
    nmpaApprovalNumber: "国药准字H00000001",
  },
] as const;

export const westernKnowledgeLicensedDatasetId = "clinic-licensed-western";
export const westernKnowledgeLicensedGeneratedBy =
  "tools/knowledge-ingestion/fixtures/wp21-licensed-import-allowlist.json";

export interface WesternLicensedProductLink {
  genericName: string;
  approvalNumber: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
}

export interface WesternLicensedAllowlist {
  tenantIds: readonly string[];
  clinicIds: readonly string[];
  actorIds: readonly string[];
  datasetId: string;
  licensePack: {
    sourceUrl: string;
    versionLabel: string;
    licenseKind: "FIRST_PARTY_LICENSED";
    allowedUse: string;
    contentSha256: string;
  } | null;
  productLinks: readonly WesternLicensedProductLink[];
}

export function parseWesternLicensedAllowlist(raw: unknown):
  | { ok: true; allowlist: WesternLicensedAllowlist }
  | {
      ok: false;
      code: KnowledgeWesternIngestionFailureCode;
      message: string;
    } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "许可允许名单必须是 JSON 对象。",
    };
  }
  const document = raw as Record<string, unknown>;
  const tenantIds = asStringList(document.allowedTenantIds);
  const clinicIds = asStringList(document.allowedClinicIds);
  const actorIds = asStringList(document.allowedActorIds);
  const datasetId =
    typeof document.allowedDatasetId === "string"
      ? document.allowedDatasetId.trim()
      : "";
  if (
    tenantIds.length === 0 ||
    clinicIds.length === 0 ||
    actorIds.length === 0 ||
    datasetId !== westernKnowledgeLicensedDatasetId
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "许可允许名单缺少已登记的租户、诊所、操作者或数据集。",
    };
  }
  let licensePack: WesternLicensedAllowlist["licensePack"] = null;
  if (document.licensePack !== null && document.licensePack !== undefined) {
    if (
      typeof document.licensePack !== "object" ||
      Array.isArray(document.licensePack)
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "许可包字段必须是对象或 null。",
      };
    }
    const pack = document.licensePack as Record<string, unknown>;
    const sourceUrl =
      typeof pack.sourceUrl === "string" ? pack.sourceUrl.trim() : "";
    const versionLabel =
      typeof pack.versionLabel === "string" ? pack.versionLabel.trim() : "";
    const allowedUse =
      typeof pack.allowedUse === "string" ? pack.allowedUse.trim() : "";
    const contentSha256 =
      typeof pack.contentSha256 === "string" ? pack.contentSha256.trim() : "";
    if (
      pack.licenseKind !== "FIRST_PARTY_LICENSED" ||
      !sourceUrl ||
      !versionLabel ||
      allowedUse !== "clinic-scoped-structured-fields" ||
      !/^[a-f0-9]{64}$/.test(contentSha256)
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
        message: "许可包来源、版本、用途或内容哈希无效。",
      };
    }
    licensePack = {
      sourceUrl,
      versionLabel,
      licenseKind: "FIRST_PARTY_LICENSED",
      allowedUse,
      contentSha256,
    };
  }
  const productLinks = Array.isArray(document.productLinks)
    ? document.productLinks
    : null;
  if (productLinks === null) {
    return {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "许可允许名单必须包含 productLinks 数组。",
    };
  }
  const parsedLinks: WesternLicensedProductLink[] = [];
  for (const row of productLinks) {
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "许可产品链接必须是对象。",
      };
    }
    const item = row as Record<string, unknown>;
    const genericName =
      typeof item.genericName === "string" ? item.genericName.trim() : "";
    const approvalNumber =
      typeof item.approvalNumber === "string" ? item.approvalNumber.trim() : "";
    const dosageForm =
      typeof item.dosageForm === "string" ? item.dosageForm.trim() : "";
    const strength =
      typeof item.strength === "string" ? item.strength.trim() : "";
    const manufacturer =
      typeof item.manufacturer === "string" ? item.manufacturer.trim() : "";
    if (
      !genericName ||
      !approvalNumber ||
      !dosageForm ||
      !strength ||
      !manufacturer
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "许可产品链接必须含通用名、批准文号、剂型、规格与厂家。",
      };
    }
    parsedLinks.push({
      genericName,
      approvalNumber,
      dosageForm,
      strength,
      manufacturer,
    });
  }
  return {
    ok: true,
    allowlist: {
      tenantIds,
      clinicIds,
      actorIds,
      datasetId,
      licensePack,
      productLinks: parsedLinks,
    },
  };
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function evaluateWesternLicensedImportGate(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  payload: {
    datasetId: string;
    sourceKind: string;
    licenseKind: string;
    generatedBy?: string;
    sourceUrl?: string;
    versionLabel?: string;
    extractSha256?: string;
    allowedUse?: string;
    isPatientRecord?: boolean;
    items: Array<Record<string, unknown>>;
  };
  allowlist: WesternLicensedAllowlist;
}):
  | { ok: true }
  | { ok: false; code: KnowledgeWesternIngestionFailureCode; message: string } {
  const allowlist = input.allowlist;
  if (
    !(allowlist.tenantIds as readonly string[]).includes(input.tenantId) ||
    !(allowlist.clinicIds as readonly string[]).includes(input.clinicId) ||
    !(allowlist.actorIds as readonly string[]).includes(input.actorId)
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "许可知识导入只接受已登记的租户/诊所/操作者，不得自填任意身份。",
    };
  }
  if (input.payload.isPatientRecord) {
    return {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "知识参考导入不得声明为患者病历。",
    };
  }
  if (
    input.payload.sourceKind !== "INTERNAL" ||
    input.payload.licenseKind !== "FIRST_PARTY_LICENSED" ||
    input.payload.datasetId !== allowlist.datasetId ||
    input.payload.generatedBy !== westernKnowledgeLicensedGeneratedBy
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message:
        "许可西药入口只接受 INTERNAL + FIRST_PARTY_LICENSED，不得用合成夹具或官方身份冒充。",
    };
  }
  const pack = allowlist.licensePack;
  if (
    pack === null ||
    allowlist.productLinks.length === 0 ||
    !pack.sourceUrl.trim() ||
    !pack.versionLabel.trim() ||
    !/^[a-f0-9]{64}$/.test(pack.contentSha256) ||
    pack.allowedUse !== "clinic-scoped-structured-fields"
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
      message:
        "缺少所有者许可包或选定药品清单，不得导入可发布正文，也不得编造药品。",
    };
  }
  if (
    input.payload.sourceUrl !== pack.sourceUrl ||
    input.payload.versionLabel !== pack.versionLabel ||
    input.payload.extractSha256 !== pack.contentSha256 ||
    input.payload.allowedUse !== pack.allowedUse
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
      message: "许可包来源、版本、用途或内容哈希与已登记许可不一致。",
    };
  }
  if (input.payload.items.length === 0) {
    return {
      ok: false,
      code: "KNOWLEDGE_EMPTY_RELEASE",
      message: "许可西药导入批次不得为空。",
    };
  }
  for (const item of input.payload.items) {
    const genericName =
      typeof item.genericName === "string" ? item.genericName.trim() : "";
    const approvalNumber =
      typeof item.approvalNumber === "string" ? item.approvalNumber.trim() : "";
    const linked = allowlist.productLinks.find(
      (row) =>
        row.genericName === genericName &&
        row.approvalNumber === approvalNumber,
    );
    if (!linked) {
      return {
        ok: false,
        code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        message: "许可入口只接受许可包内已登记产品身份，不得编造药品。",
      };
    }
    if (
      (typeof item.indications === "string" && item.indications.trim()) ||
      (typeof item.labelProse === "string" && item.labelProse.trim()) ||
      item.adultDosage !== undefined
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
        message:
          "许可入口只保存必要结构化身份字段，不得写入无授权说明书正文或剂量。",
      };
    }
  }
  return { ok: true };
}

export const westernKnowledgeOfficialTestSourceUrl =
  "repo://tools/knowledge-ingestion/fixtures/nedl-official-identity-sample.json";
export const westernKnowledgeOfficialUnverifiedSourceUrl =
  "unverified://operator-extract";
export const westernKnowledgeOfficialUnverifiedVersionLabel =
  "unverified-extract";
export const westernKnowledgeOfficialProvenanceStatuses = [
  "TEST_EXTRACT_UNVERIFIED",
  "OPERATOR_NOTICE_UNVERIFIED",
] as const;
export const westernKnowledgeImportUnknownMessage =
  "知识写入提交结果无法确认。请用同一 releaseId/auditId 只读核对，不要换新键盲重试。";

export const westernKnowledgeNedlAnchoredDataSources = [
  "NEDL_SYNTHETIC",
  "NEDL_NMPA_MERGED_FIXTURE",
] as const;

export interface WesternKnowledgeWp21CatalogRow {
  nedlCode: string;
  genericName: string;
  drugType: string;
  sourceIdentityId: string;
  dataSource: (typeof westernKnowledgeNedlAnchoredDataSources)[number];
  approvalNumber: string | null;
  dosageForm: string | null;
  strength: string | null;
  manufacturer: string | null;
  pinyin: string | null;
}

export const westernKnowledgeWp21Catalog: readonly WesternKnowledgeWp21CatalogRow[] =
  [
    {
      nedlCode: "SYN-001",
      genericName: "合成示范西药",
      drugType: "WESTERN",
      sourceIdentityId: "14a21d91-485b-531e-9988-5c37a0faa41b",
      dataSource: "NEDL_NMPA_MERGED_FIXTURE",
      approvalNumber: "国药准字H00000000",
      dosageForm: "片剂",
      strength: "0.25g",
      manufacturer: "SYNTHETIC_TEST_ONLY",
      pinyin: "hechengshifanxiyao",
    },
    {
      nedlCode: "SYN-002",
      genericName: "合成示范中成药",
      drugType: "TCM_PATENT",
      sourceIdentityId: "9b87ad87-27fd-50e4-870a-657146702897",
      dataSource: "NEDL_SYNTHETIC",
      approvalNumber: null,
      dosageForm: "颗粒剂",
      strength: null,
      manufacturer: null,
      pinyin: null,
    },
  ];

export const westernKnowledgeWp21ProductLinks = [
  {
    nedlCode: "SYN-001",
    genericName: "合成示范西药",
    nmpaApprovalNumber: "国药准字H00000000",
    yuanyanyaoApprovalNumber: "国药准字H00000000",
  },
] as const;

function catalogField(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

export function findWesternKnowledgeWp21CatalogRow(input: {
  nedlCode: string;
  genericName: string;
  drugType: string;
  sourceIdentityId: string;
  dataSource: string;
  approvalNumber?: string | null;
  dosageForm?: string | null;
  strength?: string | null;
  manufacturer?: string | null;
  pinyin?: string | null;
}): WesternKnowledgeWp21CatalogRow | undefined {
  return westernKnowledgeWp21Catalog.find(
    (row) =>
      row.nedlCode === input.nedlCode &&
      row.genericName === input.genericName &&
      row.drugType === input.drugType &&
      row.sourceIdentityId === input.sourceIdentityId &&
      row.dataSource === input.dataSource &&
      catalogField(row.approvalNumber) === catalogField(input.approvalNumber) &&
      catalogField(row.dosageForm) === catalogField(input.dosageForm) &&
      catalogField(row.strength) === catalogField(input.strength) &&
      catalogField(row.manufacturer) === catalogField(input.manufacturer) &&
      catalogField(row.pinyin) === catalogField(input.pinyin),
  );
}

export const westernKnowledgeIngestionCopy = {
  notPatientRecord: "知识参考行不是患者病历，也不是 ERP 库存或正式处方。",
  draftOnly:
    "导入批次保持 DRAFT 且 STAGED。须诊所医生审核后才能 APPROVED 或 ACTIVE。",
  liveRefused: "本切片拒绝 live NMPA、NEDL PDF 与 GitHub clone 入库。",
  ambiguousIdentity: "同一通用名对应多个身份时必须失败关闭，不得静默覆盖。",
} as const;

export const westernKnowledgeDrugTypes = ["WESTERN", "TCM_PATENT"] as const;
export type WesternKnowledgeDrugType =
  (typeof westernKnowledgeDrugTypes)[number];

export const officialWesternIdentityDataSources = [
  "NEDL_2026",
  "NEDL_NMPA_PUBLIC",
] as const;

export const westernKnowledgeDataSources = [
  "NEDL_SYNTHETIC",
  "NMPA_PUBLIC_QUERY_FIXTURE",
  "YUANYANYAO_FIXTURE",
  "NEDL_NMPA_MERGED_FIXTURE",
  "NEDL_2026",
  "NEDL_NMPA_PUBLIC",
  "LICENSED_STRUCTURED_FIELDS",
] as const;
export type WesternKnowledgeDataSource =
  (typeof westernKnowledgeDataSources)[number];

export const westernKnowledgeLicenseKinds = [
  "SYNTHETIC_TEST_ONLY",
  "FIRST_PARTY_CLINIC_AUTHORED",
  "FIRST_PARTY_LICENSED",
  "OPEN_SOURCE",
  "NMPA_PUBLIC_QUERY",
  "PUBLIC_DOMAIN",
  "OFFICIAL_PUBLIC_NOTICE",
] as const;
export type WesternKnowledgeLicenseKind =
  (typeof westernKnowledgeLicenseKinds)[number];

export type KnowledgeWesternIngestionFailureCode =
  | "KNOWLEDGE_SCOPE_REQUIRED"
  | "KNOWLEDGE_PUBLIC_MODEL_NOT_AUTHORIZED"
  | "KNOWLEDGE_CHILD_SCOPE_REQUIRED"
  | "KNOWLEDGE_CROSS_SCOPE_REFERENCE"
  | "KNOWLEDGE_CONTENT_HASH_CONFLICT"
  | "KNOWLEDGE_EMPTY_RELEASE"
  | "KNOWLEDGE_REVIEW_NOT_AUTHORIZED"
  | "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED"
  | "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED"
  | "KNOWLEDGE_LICENSE_PACK_REQUIRED"
  | "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN"
  | "KNOWLEDGE_TCM_HERB_NOT_IN_WP21"
  | "KNOWLEDGE_AMBIGUOUS_IDENTITY"
  | "KNOWLEDGE_ID_CONFLICT"
  | "KNOWLEDGE_ACTOR_NOT_AUTHORIZED"
  | "KNOWLEDGE_ROW_INVALID"
  | "KNOWLEDGE_ACTIVE_DATASET_CONFLICT"
  | "KNOWLEDGE_SOURCE_PROVENANCE_INVALID"
  | "KNOWLEDGE_REVIEW_STATE_INVALID"
  | "KNOWLEDGE_REVIEW_AUDIT_FAILED"
  | "KNOWLEDGE_PUBLISH_AUDIT_FAILED"
  | "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN"
  | "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN"
  | "KNOWLEDGE_REVOKE_AUDIT_FAILED"
  | "KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN"
  | "KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED"
  | "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED"
  | "KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED"
  | "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN"
  | "KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT"
  | "KNOWLEDGE_CLINIC_FORMULA_WRITE_PENDING"
  | "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN";

export interface WesternKnowledgeDrugInput {
  id: string;
  drugType: string;
  genericName: string;
  pinyin?: string | null;
  aliases?: string[] | null;
  approvalNumber?: string | null;
  atcCode?: string | null;
  nedlCode?: string | null;
  dosageForm?: string | null;
  strength?: string | null;
  manufacturer?: string | null;
  dataSource: string;
  indications?: string | null;
  labelProse?: string | null;
}

export interface KnowledgeIngestionAuditRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  eventType:
    | "KNOWLEDGE_RELEASE_IMPORTED"
    | "KNOWLEDGE_RELEASE_IMPORT_FAILED"
    | "KNOWLEDGE_RELEASE_REVIEWED"
    | "KNOWLEDGE_RELEASE_APPROVED"
    | "KNOWLEDGE_RELEASE_REJECTED"
    | "KNOWLEDGE_RELEASE_REVIEW_FAILED"
    | "KNOWLEDGE_RELEASE_ACTIVATED"
    | "KNOWLEDGE_RELEASE_ACTIVATE_FAILED"
    | "KNOWLEDGE_RELEASE_REVOKED"
    | "KNOWLEDGE_RELEASE_REVOKE_FAILED"
    | "KNOWLEDGE_CLINIC_FORMULA_AUTHORED"
    | "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED"
    | "KNOWLEDGE_CLINIC_FORMULA_RECONCILED";
  releaseId: string | null;
  actorId: string;
  actorRole: string;
  correlationId: string;
  datasetId: string;
  contentSha256: string | null;
  rowCount: number;
  failureCode: KnowledgeWesternIngestionFailureCode | null;
  resourceId?: string | null;
  recordedAt: string;
}

export interface KnowledgeReferenceReleaseRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  datasetId: string;
  sourceKind: string;
  title: string;
  publisher: string;
  versionLabel: string;
  licenseKind: WesternKnowledgeLicenseKind;
  sourceUrl: string | null;
  sourceRevision: string | null;
  sourceProvenance?: KnowledgeReleaseProvenance | null;
  contentSha256: string;
  rowCount: number;
  status: "STAGED" | "ACTIVE" | "SUPERSEDED" | "REVOKED";
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
  importedBy: string;
  importedAt: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  isPatientRecord: false;
}

export interface KnowledgeReferenceDrugRecord {
  id: string;
  releaseId: string;
  tenantId: string;
  clinicId: string;
  drugType: WesternKnowledgeDrugType;
  genericName: string;
  pinyin: string | null;
  aliases: string[] | null;
  approvalNumber: string | null;
  atcCode: string | null;
  nedlCode: string | null;
  dosageForm: string | null;
  strength: string | null;
  manufacturer: string | null;
  dataSource: WesternKnowledgeDataSource;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
  isPatientRecord: false;
}

export interface StageWesternKnowledgeCommand {
  releaseId: string;
  auditId: string;
  tenantId?: string;
  clinicId?: string;
  visibility?: string;
  datasetId: string;
  sourceKind: string;
  title: string;
  publisher: string;
  versionLabel: string;
  licenseKind: WesternKnowledgeLicenseKind;
  sourceUrl?: string | null;
  sourceRevision?: string | null;
  actorId: string;
  actorRole: string;
  correlationId: string;
  importedAt: string;
  requestedReviewStatus?: string;
  requestedReleaseStatus?: string;
  liveNmpa?: boolean;
  liveNedlPdf?: boolean;
  githubClone?: boolean;
  drugs: WesternKnowledgeDrugInput[];
  existingContent: Array<{
    tenantId: string;
    clinicId: string;
    contentSha256: string;
  }>;
}

export type StageWesternKnowledgeResult =
  | {
      ok: true;
      release: KnowledgeReferenceReleaseRecord;
      drugs: KnowledgeReferenceDrugRecord[];
      audit: KnowledgeIngestionAuditRecord;
    }
  | {
      ok: false;
      code: KnowledgeWesternIngestionFailureCode;
      message: string;
      audit: KnowledgeIngestionAuditRecord;
    };

function failed(
  command: StageWesternKnowledgeCommand,
  code: KnowledgeWesternIngestionFailureCode,
  message: string,
  extras?: { contentSha256?: string; rowCount?: number },
): StageWesternKnowledgeResult {
  return {
    ok: false,
    code,
    message,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId ?? "",
      clinicId: command.clinicId ?? "",
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      releaseId: null,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: command.datasetId,
      contentSha256: extras?.contentSha256 ?? null,
      rowCount: extras?.rowCount ?? 0,
      failureCode: code,
      recordedAt: command.importedAt,
    },
  };
}

function identityFields(drug: WesternKnowledgeDrugInput) {
  return {
    drugType: drug.drugType,
    genericName: drug.genericName.trim(),
    pinyin: drug.pinyin ?? null,
    aliases: drug.aliases ?? null,
    approvalNumber: drug.approvalNumber ?? null,
    atcCode: drug.atcCode ?? null,
    nedlCode: drug.nedlCode ?? null,
    dosageForm: drug.dosageForm ?? null,
    strength: drug.strength ?? null,
    manufacturer: drug.manufacturer ?? null,
    dataSource: drug.dataSource,
  };
}

export function hashWesternKnowledgeContent(input: {
  datasetId: string;
  sourceKind: string;
  licenseKind: string;
  drugs: WesternKnowledgeDrugInput[];
}): string {
  return hashCanonicalJson({
    datasetId: input.datasetId,
    sourceKind: input.sourceKind,
    licenseKind: input.licenseKind,
    drugs: input.drugs
      .map(identityFields)
      .sort((left, right) =>
        left.genericName.localeCompare(right.genericName, "zh"),
      ),
  });
}

export function stageWesternKnowledgeRelease(
  command: StageWesternKnowledgeCommand,
): StageWesternKnowledgeResult {
  if (command.liveNmpa || command.liveNedlPdf || command.githubClone) {
    return failed(
      command,
      "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      westernKnowledgeIngestionCopy.liveRefused,
    );
  }

  if (
    command.requestedReviewStatus &&
    command.requestedReviewStatus !== "DRAFT"
  ) {
    return failed(
      command,
      "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
      westernKnowledgeIngestionCopy.draftOnly,
    );
  }

  if (
    command.requestedReleaseStatus &&
    command.requestedReleaseStatus !== "STAGED"
  ) {
    return failed(
      command,
      "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      westernKnowledgeIngestionCopy.draftOnly,
    );
  }

  const scope = evaluateKnowledgeReleaseScope({
    ...(command.tenantId ? { tenantId: command.tenantId } : {}),
    ...(command.clinicId ? { clinicId: command.clinicId } : {}),
    visibility: command.visibility ?? "CLINIC_SCOPED",
    sourceKind: command.sourceKind,
  });
  if (!scope.ok) {
    return failed(
      command,
      scope.code as KnowledgeWesternIngestionFailureCode,
      scope.message,
    );
  }

  const tenantId = command.tenantId;
  const clinicId = command.clinicId;
  if (!tenantId || !clinicId) {
    return failed(
      command,
      "KNOWLEDGE_SCOPE_REQUIRED",
      "知识发布批次必须绑定 tenant_id 与 clinic_id，不得使用空隔离。",
    );
  }

  if (command.drugs.length === 0) {
    return failed(command, "KNOWLEDGE_EMPTY_RELEASE", "西药导入批次不得为空。");
  }

  const officialRelease =
    command.sourceKind === "OFFICIAL" ||
    command.licenseKind === "OFFICIAL_PUBLIC_NOTICE" ||
    command.datasetId === westernKnowledgeOfficialDatasetId;
  if (
    officialRelease &&
    (command.sourceKind !== "OFFICIAL" ||
      command.licenseKind !== "OFFICIAL_PUBLIC_NOTICE" ||
      command.datasetId !== westernKnowledgeOfficialDatasetId)
  ) {
    return failed(
      command,
      "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      "官方身份入库必须使用 OFFICIAL + OFFICIAL_PUBLIC_NOTICE + nedl-2026-identity。",
    );
  }
  const licensedRelease =
    command.licenseKind === "FIRST_PARTY_LICENSED" ||
    command.datasetId === westernKnowledgeLicensedDatasetId;
  if (
    licensedRelease &&
    (command.sourceKind !== "INTERNAL" ||
      command.licenseKind !== "FIRST_PARTY_LICENSED" ||
      command.datasetId !== westernKnowledgeLicensedDatasetId)
  ) {
    return failed(
      command,
      "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      "许可西药入库必须使用 INTERNAL + FIRST_PARTY_LICENSED + clinic-licensed-western。",
    );
  }

  const seenGenericNames = new Set<string>();
  const seenNedlCodes = new Set<string>();
  for (const drug of command.drugs) {
    const child = evaluateKnowledgeChildScope({
      release: { tenantId, clinicId },
      tenantId,
      clinicId,
    });
    if (!child.ok) {
      return failed(
        command,
        child.code as KnowledgeWesternIngestionFailureCode,
        child.message,
      );
    }
    if (!drug.genericName?.trim()) {
      return failed(command, "KNOWLEDGE_ROW_INVALID", "药品通用名不得为空。");
    }
    const genericName = drug.genericName.trim();
    if (seenGenericNames.has(genericName)) {
      return failed(
        command,
        "KNOWLEDGE_AMBIGUOUS_IDENTITY",
        westernKnowledgeIngestionCopy.ambiguousIdentity,
      );
    }
    seenGenericNames.add(genericName);
    if (drug.drugType === "TCM_HERB") {
      return failed(
        command,
        "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
        "中药饮片导入属于工作包 2.2，本切片不得写入。",
      );
    }
    if (
      !westernKnowledgeDrugTypes.includes(
        drug.drugType as WesternKnowledgeDrugType,
      )
    ) {
      return failed(
        command,
        "KNOWLEDGE_ROW_INVALID",
        "本切片只接受 WESTERN 或 TCM_PATENT 身份行。",
      );
    }
    const officialDataSource = (
      officialWesternIdentityDataSources as readonly string[]
    ).includes(drug.dataSource);
    if (officialRelease !== officialDataSource) {
      return failed(
        command,
        "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        "合成夹具与官方身份数据源不得混进同一批次。",
      );
    }
    if (
      licensedRelease !==
      (drug.dataSource === "LICENSED_STRUCTURED_FIELDS")
    ) {
      return failed(
        command,
        "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        "许可西药与合成/官方数据源不得混进同一批次。",
      );
    }
    if (
      !westernKnowledgeDataSources.includes(
        drug.dataSource as WesternKnowledgeDataSource,
      )
    ) {
      return failed(
        command,
        "KNOWLEDGE_ROW_INVALID",
        "本切片只接受已登记的合成夹具或官方身份数据源，不得把 live 采集标成已导入。",
      );
    }
    const nedlCode = drug.nedlCode?.trim() ?? "";
    if (officialRelease) {
      if (!nedlCode) {
        return failed(
          command,
          "KNOWLEDGE_ROW_INVALID",
          "官方身份行必须有 NEDL 编码，拒绝自由文本药名。",
        );
      }
      if (nedlCode.startsWith("SYN-")) {
        return failed(
          command,
          "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
          "官方身份编码不得使用 SYN- 前缀。",
        );
      }
      if (seenNedlCodes.has(nedlCode)) {
        return failed(
          command,
          "KNOWLEDGE_AMBIGUOUS_IDENTITY",
          westernKnowledgeIngestionCopy.ambiguousIdentity,
        );
      }
      seenNedlCodes.add(nedlCode);
    }
    if (drug.indications?.trim() || drug.labelProse?.trim()) {
      return failed(
        command,
        "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
        "本切片只导入身份字段，不得写入说明书或版权正文。",
      );
    }
  }

  const contentSha256 = hashWesternKnowledgeContent({
    datasetId: command.datasetId,
    sourceKind: command.sourceKind,
    licenseKind: command.licenseKind,
    drugs: command.drugs,
  });
  const uniqueness = evaluateKnowledgeContentUniqueness({
    existing: command.existingContent,
    next: {
      tenantId,
      clinicId,
      contentSha256,
    },
  });
  if (!uniqueness.ok) {
    return failed(
      command,
      uniqueness.code as KnowledgeWesternIngestionFailureCode,
      uniqueness.message,
      { contentSha256, rowCount: command.drugs.length },
    );
  }

  const release: KnowledgeReferenceReleaseRecord = {
    id: command.releaseId,
    tenantId,
    clinicId,
    datasetId: command.datasetId,
    sourceKind: command.sourceKind,
    title: command.title,
    publisher: command.publisher,
    versionLabel: command.versionLabel,
    licenseKind: command.licenseKind,
    sourceUrl: command.sourceUrl ?? null,
    sourceRevision: command.sourceRevision ?? null,
    contentSha256,
    rowCount: command.drugs.length,
    status: "STAGED",
    reviewStatus: "DRAFT",
    importedBy: command.actorId,
    importedAt: command.importedAt,
    isPatientRecord: false,
  };
  const drugs: KnowledgeReferenceDrugRecord[] = command.drugs.map((drug) => ({
    id: drug.id,
    releaseId: command.releaseId,
    tenantId,
    clinicId,
    drugType: drug.drugType as WesternKnowledgeDrugType,
    genericName: drug.genericName.trim(),
    pinyin: drug.pinyin ?? null,
    aliases: drug.aliases ?? null,
    approvalNumber: drug.approvalNumber ?? null,
    atcCode: drug.atcCode ?? null,
    nedlCode: drug.nedlCode ?? null,
    dosageForm: drug.dosageForm ?? null,
    strength: drug.strength ?? null,
    manufacturer: drug.manufacturer ?? null,
    dataSource: drug.dataSource as WesternKnowledgeDataSource,
    reviewStatus: "DRAFT",
    isPatientRecord: false,
  }));

  return {
    ok: true,
    release,
    drugs,
    audit: {
      id: command.auditId,
      tenantId,
      clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORTED",
      releaseId: command.releaseId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: command.datasetId,
      contentSha256,
      rowCount: drugs.length,
      failureCode: null,
      recordedAt: command.importedAt,
    },
  };
}
