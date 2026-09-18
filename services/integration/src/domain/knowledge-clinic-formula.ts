import { hashCanonicalJson } from "./canonical-json-hash.js";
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
  approvedHerbCodes: string[];
  existingReleases: Array<{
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
    }
  | {
      ok: false;
      code: ClinicFormulaAuthorFailureCode;
      message: string;
      audit: KnowledgeIngestionAuditRecord;
    };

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
  const seenHerbCodes = new Set<string>();
  for (const part of command.composition) {
    const herbCode = part.herbCode.trim();
    if (!herbCode || herbCode.length > 32) {
      return failed(command, "KNOWLEDGE_ROW_INVALID", "组成饮片编码非法。");
    }
    if (seenHerbCodes.has(herbCode)) {
      return failed(
        command,
        "KNOWLEDGE_AMBIGUOUS_IDENTITY",
        `组成重复引用饮片 ${herbCode}。`,
      );
    }
    seenHerbCodes.add(herbCode);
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
    if (!command.approvedHerbCodes.includes(herbCode)) {
      return failed(
        command,
        "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED",
        `组成引用了本诊所未发布或未审核通过的饮片 ${herbCode}。`,
      );
    }
  }

  const datasetId = clinicAuthoredFormulaDatasetId(formulaCode);
  const composition = command.composition.map((part) => ({
    herbCode: part.herbCode.trim(),
    role: part.role,
  }));
  const contentSha256 = hashCanonicalJson({
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    formulaCode,
    formulaName,
    composition,
  });
  const duplicateDataset = command.existingReleases.find(
    (release) =>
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
      release.tenantId === command.tenantId &&
      release.clinicId === command.clinicId &&
      release.contentSha256 === contentSha256,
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
    contentSha256,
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
      contentSha256,
      rowCount: 1,
      failureCode: null,
      recordedAt: command.authoredAt,
    },
  };
}
