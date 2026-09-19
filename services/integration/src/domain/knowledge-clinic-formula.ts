import { hashCanonicalJson } from "./canonical-json-hash.js";
import { parsePositiveDecimalAmount } from "./drug-dose.js";
import {
  parseTcmProcessingCode,
  type TcmProcessingCode,
} from "./tcm-processing.js";
import type { ClinicMedicineType } from "./clinic-medical-profile.js";
import {
  evaluateKnowledgeChildScope,
  evaluateKnowledgeReleaseScope,
} from "./knowledge-reference-scope.js";
import {
  tcmKnowledgeRowId,
  type KnowledgeTcmFormulaRecord,
} from "./knowledge-tcm-ingestion.js";
import {
  isKnowledgeCatalogUuid,
  type KnowledgeIngestionAuditRecord,
  type KnowledgeReferenceReleaseRecord,
  type KnowledgeWesternIngestionFailureCode,
} from "./knowledge-western-ingestion.js";

export const clinicAuthoredFormulaRoles = [
  "JUN",
  "CHEN",
  "ZUO",
  "SHI",
] as const;

export type ClinicAuthoredFormulaRole =
  (typeof clinicAuthoredFormulaRoles)[number];

export const clinicAuthoredFormulaCodePattern = /^[A-Z][A-Z0-9-]{2,31}$/;
export const clinicAuthoredFormulaDatasetPrefix = "clinic.formula.";
export const clinicAuthoredFormulaPublisher = "本诊所";
export const clinicAuthoredFormulaVersionLabel = "clinic-authored-v1";

export type ClinicFormulaAuthorFailureCode =
  KnowledgeWesternIngestionFailureCode;

export interface ClinicAuthoredFormulaCompositionItem {
  herbCode: string;
  role: ClinicAuthoredFormulaRole;
  sourceReleaseId: string;
  sourceRowId: string;
  sourceVersionLabel: string;
  amountG?: string;
  processing?: TcmProcessingCode;
}

export interface ClinicAuthoredHerbIdentity {
  code: string;
  displayName: string;
  sourceReleaseId: string;
  sourceRowId: string;
  sourceVersionLabel: string;
}

export interface ClinicFormulaOperationReceipt {
  tenantId: string;
  clinicId: string;
  actorId: string;
  auditId: string;
  releaseId: string;
  payloadHash: string;
  status: "SUCCEEDED" | "OUTCOME_UNKNOWN" | "CONFIRMED_ABSENT";
  formulaCode: string;
  formulaName: string;
  correlationId: string;
  createdAt: string;
}

export interface ClinicFormulaWriteIntent {
  tenantId: string;
  clinicId: string;
  actorId: string;
  auditId: string;
  releaseId: string;
  payloadHash: string;
  status: "IN_PROGRESS" | "OUTCOME_UNKNOWN" | "SUCCEEDED";
  formulaCode: string;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
}

export function clinicFormulaReceiptAsPendingWrite(
  receipt: ClinicFormulaOperationReceipt,
): ClinicFormulaWriteIntent {
  return {
    tenantId: receipt.tenantId,
    clinicId: receipt.clinicId,
    actorId: receipt.actorId,
    auditId: receipt.auditId,
    releaseId: receipt.releaseId,
    payloadHash: receipt.payloadHash,
    status: "OUTCOME_UNKNOWN",
    formulaCode: receipt.formulaCode,
    correlationId: receipt.correlationId,
    createdAt: receipt.createdAt,
    updatedAt: receipt.createdAt,
  };
}

export function resolveClinicFormulaIntentRegistration(input: {
  auditId: string;
  releaseId: string;
  payloadHash: string;
  formulaName: string;
  pending: ClinicFormulaWriteIntent | ClinicFormulaOperationReceipt | null;
  receipt: ClinicFormulaOperationReceipt | null;
}):
  | { kind: "proceed" }
  | { kind: "replay"; receipt: ClinicFormulaOperationReceipt }
  | { kind: "unknown"; receipt: ClinicFormulaOperationReceipt } {
  const requested = {
    auditId: input.auditId,
    releaseId: input.releaseId,
    payloadHash: input.payloadHash,
  };
  if (input.receipt) {
    if (!clinicFormulaOperationKeyEquals(input.receipt, requested)) {
      throw new KnowledgeClinicFormulaIdempotencyConflictError();
    }
    if (input.receipt.status === "CONFIRMED_ABSENT") {
      throw new KnowledgeClinicFormulaIdempotencyConflictError(
        "原操作键已对账为未见提交，不能再用于新写入。",
      );
    }
    if (input.receipt.status === "OUTCOME_UNKNOWN") {
      return { kind: "unknown", receipt: input.receipt };
    }
    return { kind: "replay", receipt: input.receipt };
  }
  if (input.pending) {
    if (input.pending.auditId !== input.auditId) {
      throw new KnowledgeClinicFormulaWritePendingError(
        "本诊所尚有未核实的自有方剂写入，不能换新操作键。",
        "status" in input.pending && "updatedAt" in input.pending
          ? (input.pending as ClinicFormulaWriteIntent)
          : clinicFormulaReceiptAsPendingWrite(
              input.pending as ClinicFormulaOperationReceipt,
            ),
      );
    }
    if (
      input.pending.releaseId !== input.releaseId ||
      input.pending.payloadHash !== input.payloadHash
    ) {
      throw new KnowledgeClinicFormulaIdempotencyConflictError();
    }
    return {
      kind: "unknown",
      receipt: {
        tenantId: input.pending.tenantId,
        clinicId: input.pending.clinicId,
        actorId: input.pending.actorId,
        auditId: input.pending.auditId,
        releaseId: input.pending.releaseId,
        payloadHash: input.pending.payloadHash,
        status: "OUTCOME_UNKNOWN",
        formulaCode: input.pending.formulaCode,
        formulaName: input.formulaName,
        correlationId: input.pending.correlationId,
        createdAt: input.pending.createdAt,
      },
    };
  }
  return { kind: "proceed" };
}

export class KnowledgeClinicFormulaIdempotencyConflictError extends Error {
  readonly code = "KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT" as const;

  constructor(message = "同一操作键不能绑定不同方剂载荷。") {
    super(message);
    this.name = "KnowledgeClinicFormulaIdempotencyConflictError";
  }
}

export class KnowledgeClinicFormulaWritePendingError extends Error {
  readonly code = "KNOWLEDGE_CLINIC_FORMULA_WRITE_PENDING" as const;

  constructor(
    message = "本诊所尚有未核实的自有方剂写入，不能换新操作键。",
    readonly intent?: ClinicFormulaWriteIntent,
  ) {
    super(message);
    this.name = "KnowledgeClinicFormulaWritePendingError";
  }
}

export class KnowledgeClinicFormulaGuardError extends Error {
  constructor(
    readonly code: ClinicFormulaAuthorFailureCode,
    message: string,
  ) {
    super(message);
    this.name = "KnowledgeClinicFormulaGuardError";
  }
}

export interface StageClinicAuthoredFormulaCommand {
  releaseId: string;
  auditId: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  authoredAt: string;
  formulaCode: string;
  formulaName: string;
  composition: ClinicAuthoredFormulaCompositionItem[];
  medicineType: ClinicMedicineType | null;
  clinicConfigured: boolean;
  approvedHerbIdentities: ClinicAuthoredHerbIdentity[];
  existingReleases: Array<{
    id: string;
    tenantId: string;
    clinicId: string;
    datasetId: string;
    status: string;
    contentSha256: string;
  }>;
}

export type StageClinicAuthoredFormulaResult =
  | {
      ok: true;
      release: KnowledgeReferenceReleaseRecord;
      formula: KnowledgeTcmFormulaRecord;
      audit: KnowledgeIngestionAuditRecord;
      payloadHash: string;
      replayed?: boolean;
    }
  | {
      ok: false;
      code: ClinicFormulaAuthorFailureCode;
      message: string;
      audit: KnowledgeIngestionAuditRecord;
    };

export function officialHerbIdentityCode(
  value: string | null | undefined,
): string | null {
  const code = value?.trim() ?? "";
  return code.length > 0 ? code : null;
}

export function clinicAuthoredFormulaDatasetId(formulaCode: string): string {
  return `${clinicAuthoredFormulaDatasetPrefix}${formulaCode}`;
}

export function clinicAllowsAuthoredFormula(input: {
  configured: boolean;
  medicineType: ClinicMedicineType | null;
}): boolean {
  return (
    input.configured &&
    (input.medicineType === "TCM" || input.medicineType === "INTEGRATED")
  );
}

export function clinicAuthoredFormulaPayloadHash(input: {
  tenantId: string;
  clinicId: string;
  formulaCode: string;
  formulaName: string;
  composition: ClinicAuthoredFormulaCompositionItem[];
}): string {
  return hashCanonicalJson({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    formulaCode: input.formulaCode.trim(),
    formulaName: input.formulaName.trim(),
    composition: input.composition.map((part) => ({
      herbCode: part.herbCode.trim(),
      role: part.role,
      sourceReleaseId: part.sourceReleaseId,
      sourceRowId: part.sourceRowId,
      sourceVersionLabel: part.sourceVersionLabel,
      ...(part.amountG ? { amountG: part.amountG.trim() } : {}),
      ...(part.processing ? { processing: part.processing.trim() } : {}),
    })),
  });
}

export function clinicFormulaOperationKeyEquals(
  left: { auditId: string; releaseId: string; payloadHash: string },
  right: { auditId: string; releaseId: string; payloadHash: string },
): boolean {
  return (
    left.auditId === right.auditId &&
    left.releaseId === right.releaseId &&
    left.payloadHash === right.payloadHash
  );
}

export function herbIdentityKey(identity: {
  sourceReleaseId: string;
  sourceRowId: string;
}): string {
  return `${identity.sourceReleaseId}:${identity.sourceRowId}`;
}

export function equivalentHerbIdentities(
  left: Pick<ClinicAuthoredHerbIdentity, "code" | "displayName">,
  right: Pick<ClinicAuthoredHerbIdentity, "code" | "displayName">,
): boolean {
  return left.code === right.code && left.displayName === right.displayName;
}

export function ambiguousHerbCodes(
  identities: ClinicAuthoredHerbIdentity[],
): Set<string> {
  const grouped = new Map<string, ClinicAuthoredHerbIdentity[]>();
  for (const identity of identities) {
    const current = grouped.get(identity.code) ?? [];
    current.push(identity);
    grouped.set(identity.code, current);
  }
  const ambiguous = new Set<string>();
  for (const [code, rows] of grouped) {
    const unique = rows.filter(
      (row, index) =>
        rows.findIndex(
          (candidate) =>
            candidate.sourceRowId === row.sourceRowId &&
            candidate.sourceReleaseId === row.sourceReleaseId,
        ) === index,
    );
    if (
      unique.length > 1 &&
      unique.some((row) =>
        unique.some((other) => !equivalentHerbIdentities(row, other)),
      )
    ) {
      ambiguous.add(code);
    }
  }
  return ambiguous;
}

function failed(
  command: StageClinicAuthoredFormulaCommand,
  code: ClinicFormulaAuthorFailureCode,
  message: string,
): Extract<StageClinicAuthoredFormulaResult, { ok: false }> {
  return {
    ok: false,
    code,
    message,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
      releaseId: command.releaseId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: clinicAuthoredFormulaDatasetId(command.formulaCode),
      contentSha256: null,
      rowCount: 0,
      failureCode: code,
      recordedAt: command.authoredAt,
    },
  };
}

export function stageClinicAuthoredFormula(
  command: StageClinicAuthoredFormulaCommand,
): StageClinicAuthoredFormulaResult {
  if (
    !isKnowledgeCatalogUuid(command.releaseId) ||
    !isKnowledgeCatalogUuid(command.auditId)
  ) {
    return failed(
      command,
      "KNOWLEDGE_ROW_INVALID",
      "releaseId 与 auditId 必须是 UUID。",
    );
  }
  if (command.actorRole !== "DOCTOR") {
    return failed(
      command,
      "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      "只有本诊所医生可以录入自有方剂。",
    );
  }
  if (
    !clinicAllowsAuthoredFormula({
      configured: command.clinicConfigured,
      medicineType: command.medicineType,
    })
  ) {
    return failed(
      command,
      "KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED",
      "仅已配置中医或中西医结合的诊所可以录入自有方剂，未配置或西医诊所不得猜测中医。",
    );
  }
  const scope = evaluateKnowledgeReleaseScope({
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    visibility: "CLINIC_SCOPED",
    sourceKind: "INTERNAL",
  });
  if (!scope.ok) {
    return failed(
      command,
      scope.code as ClinicFormulaAuthorFailureCode,
      scope.message,
    );
  }
  const formulaCode = command.formulaCode.trim();
  const formulaName = command.formulaName.trim();
  if (!clinicAuthoredFormulaCodePattern.test(formulaCode)) {
    return failed(
      command,
      "KNOWLEDGE_ROW_INVALID",
      "方剂编码必须是 3 到 32 位大写字母、数字或连字符，并以字母开头。",
    );
  }
  if (!formulaName || formulaName.length > 64) {
    return failed(
      command,
      "KNOWLEDGE_ROW_INVALID",
      "方剂名称必须是 1 到 64 个字符。",
    );
  }
  if (command.composition.length < 1 || command.composition.length > 12) {
    return failed(
      command,
      "KNOWLEDGE_EMPTY_RELEASE",
      "自有方剂组成必须有 1 到 12 味已发布饮片。",
    );
  }
  const approvedBySource = new Map(
    command.approvedHerbIdentities.map((identity) => [
      herbIdentityKey(identity),
      identity,
    ]),
  );
  const ambiguous = ambiguousHerbCodes(command.approvedHerbIdentities);
  const seenHerbCodes = new Set<string>();
  const seenSources = new Set<string>();
  const composition: ClinicAuthoredFormulaCompositionItem[] = [];
  for (const part of command.composition) {
    const herbCode = officialHerbIdentityCode(part.herbCode);
    if (!herbCode || herbCode.length > 32) {
      return failed(
        command,
        "KNOWLEDGE_ROW_INVALID",
        "组成必须引用非空的正式饮片编码，不得用名称代替。",
      );
    }
    if (
      !isKnowledgeCatalogUuid(part.sourceReleaseId) ||
      !isKnowledgeCatalogUuid(part.sourceRowId)
    ) {
      return failed(
        command,
        "KNOWLEDGE_ROW_INVALID",
        "组成必须引用精确的已发布饮片来源 release 与行。",
      );
    }
    if (
      !clinicAuthoredFormulaRoles.includes(
        part.role as ClinicAuthoredFormulaRole,
      )
    ) {
      return failed(
        command,
        "KNOWLEDGE_ROW_INVALID",
        "组成角色只允许 JUN、CHEN、ZUO 或 SHI。",
      );
    }
    if (ambiguous.has(herbCode)) {
      return failed(
        command,
        "KNOWLEDGE_AMBIGUOUS_IDENTITY",
        `饮片编码 ${herbCode} 指向多条不等价已发布身份，必须先消除编码歧义。`,
      );
    }
    if (seenHerbCodes.has(herbCode) || seenSources.has(herbIdentityKey(part))) {
      return failed(
        command,
        "KNOWLEDGE_AMBIGUOUS_IDENTITY",
        `组成重复引用饮片 ${herbCode}。`,
      );
    }
    const approved = approvedBySource.get(herbIdentityKey(part));
    if (
      !approved ||
      approved.code !== herbCode ||
      approved.sourceVersionLabel !== part.sourceVersionLabel
    ) {
      return failed(
        command,
        "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED",
        `组成引用了本诊所未发布、未审核或空正式编码的饮片 ${herbCode}。`,
      );
    }
    seenHerbCodes.add(herbCode);
    seenSources.add(herbIdentityKey(part));
    let amountG: string | undefined;
    if (part.amountG !== undefined && part.amountG.trim().length > 0) {
      const parsedAmount = parsePositiveDecimalAmount(part.amountG);
      if (!parsedAmount) {
        return failed(
          command,
          "KNOWLEDGE_ROW_INVALID",
          `组成饮片 ${herbCode} 的用量必须是大于 0 的十进制克数，不得编造默认剂量。`,
        );
      }
      amountG = parsedAmount;
    }
    let processing: TcmProcessingCode | undefined;
    if (part.processing !== undefined && String(part.processing).trim()) {
      const parsedProcessing = parseTcmProcessingCode(part.processing);
      if (!parsedProcessing) {
        return failed(
          command,
          "KNOWLEDGE_ROW_INVALID",
          `组成饮片 ${herbCode} 的炮制必须是受控身份 RAW 或 PREPARED。`,
        );
      }
      processing = parsedProcessing;
    }
    composition.push({
      herbCode,
      role: part.role,
      sourceReleaseId: part.sourceReleaseId,
      sourceRowId: part.sourceRowId,
      sourceVersionLabel: part.sourceVersionLabel,
      ...(amountG ? { amountG } : {}),
      ...(processing ? { processing } : {}),
    });
  }

  const datasetId = clinicAuthoredFormulaDatasetId(formulaCode);
  const payloadHash = clinicAuthoredFormulaPayloadHash({
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    formulaCode,
    formulaName,
    composition,
  });
  const duplicateDataset = command.existingReleases.find(
    (release) =>
      release.id !== command.releaseId &&
      release.tenantId === command.tenantId &&
      release.clinicId === command.clinicId &&
      release.datasetId === datasetId &&
      (release.status === "STAGED" || release.status === "ACTIVE"),
  );
  if (duplicateDataset) {
    return failed(
      command,
      "KNOWLEDGE_ACTIVE_DATASET_CONFLICT",
      "同一诊所已有相同编码的自有方剂草稿或现行批次。",
    );
  }
  const duplicateHash = command.existingReleases.find(
    (release) =>
      release.id !== command.releaseId &&
      release.tenantId === command.tenantId &&
      release.clinicId === command.clinicId &&
      release.contentSha256 === payloadHash,
  );
  if (duplicateHash) {
    return failed(
      command,
      "KNOWLEDGE_CONTENT_HASH_CONFLICT",
      "同一诊所已有相同内容的知识批次。",
    );
  }

  const formula: KnowledgeTcmFormulaRecord = {
    id: tcmKnowledgeRowId({
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      releaseId: command.releaseId,
      kind: "clinic-formula",
      code: formulaCode,
    }),
    releaseId: command.releaseId,
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    formulaCode,
    formulaName,
    formulaPinyin: null,
    aliases: [formulaCode],
    sourceType: "CLINIC",
    sourceBook: null,
    sourceChapter: null,
    composition,
    functions: null,
    indications: null,
    tcmPattern: null,
    copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
    reviewStatus: "DRAFT",
  };
  const child = evaluateKnowledgeChildScope({
    release: { tenantId: command.tenantId, clinicId: command.clinicId },
    tenantId: formula.tenantId,
    clinicId: formula.clinicId,
  });
  if (!child.ok) {
    return failed(
      command,
      child.code as ClinicFormulaAuthorFailureCode,
      child.message,
    );
  }

  const release: KnowledgeReferenceReleaseRecord = {
    id: command.releaseId,
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    datasetId,
    sourceKind: "INTERNAL",
    title: `本诊所经验方 ${formulaName}`,
    publisher: clinicAuthoredFormulaPublisher,
    versionLabel: clinicAuthoredFormulaVersionLabel,
    licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
    sourceUrl: null,
    sourceRevision: null,
    contentSha256: payloadHash,
    rowCount: 1,
    status: "STAGED",
    reviewStatus: "DRAFT",
    importedBy: command.actorId,
    importedAt: command.authoredAt,
    isPatientRecord: false,
  };
  return {
    ok: true,
    release,
    formula,
    payloadHash,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
      releaseId: command.releaseId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId,
      contentSha256: payloadHash,
      rowCount: 1,
      failureCode: null,
      recordedAt: command.authoredAt,
    },
  };
}
