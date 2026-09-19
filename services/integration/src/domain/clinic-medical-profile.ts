import { createHash } from "node:crypto";
import { AppError } from "../errors.js";
import {
  defaultClinicKnowledgeProfile,
  resolveKnowledgeProfile,
  type KnowledgeDomain,
  type KnowledgeProfile,
} from "./knowledge-profile.js";
import type { MedicationCandidateKind } from "./medication-candidates.js";

export const clinicMedicineTypes = ["WESTERN", "TCM", "INTEGRATED"] as const;

export type ClinicMedicineType = (typeof clinicMedicineTypes)[number];

export const clinicRxModes = [
  "WESTERN_RX",
  "TCM_PATENT_RX",
  "TCM_HERBAL_RX",
  "ACUPUNCTURE",
  "MOXIBUSTION",
] as const;

export type ClinicRxMode = (typeof clinicRxModes)[number];

export const FHIR_ICD10_SYSTEM = "http://hl7.org/fhir/sid/icd-10";
export const NHC_ICD10_CLINICAL_SYSTEM = "urn:ai-clinic:nhc-icd10-clinical:2.0";
export const TCM_GB_T_15657_SYSTEM = "urn:cn:gb-t-15657:2021";

export const WESTERN_KNOWLEDGE_PROFILE_ID = "clinic.p0.western-default.v1";
export const TCM_KNOWLEDGE_PROFILE_ID = "clinic.p0.tcm-default.v1";
export const INTEGRATED_KNOWLEDGE_PROFILE_ID =
  defaultClinicKnowledgeProfile.profileId;

export const SIGNED_WESTERN_SAFETY_PACK_ID = "clinic.p0.core";
export const UNSIGNED_TCM_SAFETY_PACK_ID = "clinic.p0.tcm-core";
export const UNAUTHORIZED_CROSS_CHECK_PACK_ID = "clinic.p0.cross-check";

export const unconfiguredClinicMedicalProfileBanner =
  "医学类型未配置。当前接诊仍按既有 ICD-10 诊断路径，不猜测中医病证系统。平台管理员配置后才会切换知识域、处方模式与诊断编码。";

export interface ClinicMedicalProfileScope {
  tenantId: string;
  clinicId: string;
}

export interface ClinicSafetyRulePackBinding {
  packId: string;
  signed: boolean;
  productionPinned: boolean;
}

export interface DerivedClinicMedicalProfile {
  medicineType: ClinicMedicineType;
  rxModes: readonly ClinicRxMode[];
  knowledgeDomains: readonly KnowledgeDomain[];
  safetyRulePacks: readonly ClinicSafetyRulePackBinding[];
  knowledgeProfileId: string;
  diagnosisSystems: readonly string[];
}

export interface ClinicMedicalProfileRecord {
  tenantId: string;
  clinicId: string;
  medicineType: ClinicMedicineType;
  version: number;
  lastIdempotencyKey: string;
  lastCorrelationId: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ClinicMedicalProfileView {
  configured: boolean;
  medicineType: ClinicMedicineType | null;
  rxModes: readonly ClinicRxMode[];
  knowledgeDomains: readonly KnowledgeDomain[];
  safetyRulePacks: readonly ClinicSafetyRulePackBinding[];
  knowledgeProfileId: string | null;
  diagnosisSystems: readonly string[];
  unconfiguredBanner: string | null;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface ClinicMedicalProfileAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: "PLATFORM_ADMIN";
  eventType: "CLINIC_MEDICAL_PROFILE_UPDATED";
  medicineType: ClinicMedicineType;
  version: number;
  correlationId: string;
  resourceHash: string;
}

const WESTERN_PRESET: DerivedClinicMedicalProfile = {
  medicineType: "WESTERN",
  rxModes: ["WESTERN_RX", "TCM_PATENT_RX"],
  knowledgeDomains: [
    "KB-DRUG-OFFICIAL",
    "KB-OFFICIAL-CLINICAL",
    "KB-PHARMACOPOEIA-CN",
    "KB-CLINIC-INTERNAL",
    "KB-SYNTHETIC-TEST",
  ],
  safetyRulePacks: [
    {
      packId: SIGNED_WESTERN_SAFETY_PACK_ID,
      signed: true,
      productionPinned: true,
    },
  ],
  knowledgeProfileId: WESTERN_KNOWLEDGE_PROFILE_ID,
  diagnosisSystems: [FHIR_ICD10_SYSTEM, NHC_ICD10_CLINICAL_SYSTEM],
};

const TCM_PRESET: DerivedClinicMedicalProfile = {
  medicineType: "TCM",
  rxModes: ["TCM_HERBAL_RX", "TCM_PATENT_RX", "ACUPUNCTURE", "MOXIBUSTION"],
  knowledgeDomains: [
    "KB-TCM-OFFICIAL",
    "KB-TCM-CLASSICS",
    "KB-PHARMACOPOEIA-CN",
    "KB-CLINIC-INTERNAL",
    "KB-SYNTHETIC-TEST",
  ],
  safetyRulePacks: [
    {
      packId: UNSIGNED_TCM_SAFETY_PACK_ID,
      signed: false,
      productionPinned: false,
    },
  ],
  knowledgeProfileId: TCM_KNOWLEDGE_PROFILE_ID,
  diagnosisSystems: [TCM_GB_T_15657_SYSTEM],
};

const INTEGRATED_PRESET: DerivedClinicMedicalProfile = {
  medicineType: "INTEGRATED",
  rxModes: [
    "WESTERN_RX",
    "TCM_PATENT_RX",
    "TCM_HERBAL_RX",
    "ACUPUNCTURE",
    "MOXIBUSTION",
  ],
  knowledgeDomains: [
    "KB-DRUG-OFFICIAL",
    "KB-OFFICIAL-CLINICAL",
    "KB-PHARMACOPOEIA-CN",
    "KB-TCM-OFFICIAL",
    "KB-TCM-CLASSICS",
    "KB-TCM-SCHOOL",
    "KB-CLINIC-INTERNAL",
    "KB-SYNTHETIC-TEST",
  ],
  safetyRulePacks: [
    {
      packId: SIGNED_WESTERN_SAFETY_PACK_ID,
      signed: true,
      productionPinned: true,
    },
    {
      packId: UNSIGNED_TCM_SAFETY_PACK_ID,
      signed: false,
      productionPinned: false,
    },
    {
      packId: UNAUTHORIZED_CROSS_CHECK_PACK_ID,
      signed: false,
      productionPinned: false,
    },
  ],
  knowledgeProfileId: INTEGRATED_KNOWLEDGE_PROFILE_ID,
  diagnosisSystems: [
    FHIR_ICD10_SYSTEM,
    NHC_ICD10_CLINICAL_SYSTEM,
    TCM_GB_T_15657_SYSTEM,
  ],
};

const PRESETS: Record<ClinicMedicineType, DerivedClinicMedicalProfile> = {
  WESTERN: WESTERN_PRESET,
  TCM: TCM_PRESET,
  INTEGRATED: INTEGRATED_PRESET,
};

export const unconfiguredClinicMedicalProfileView: ClinicMedicalProfileView = {
  configured: false,
  medicineType: null,
  rxModes: [],
  knowledgeDomains: [],
  safetyRulePacks: [],
  knowledgeProfileId: null,
  diagnosisSystems: [FHIR_ICD10_SYSTEM],
  unconfiguredBanner: unconfiguredClinicMedicalProfileBanner,
  version: 0,
  updatedAt: null,
  updatedBy: null,
};

export function isClinicMedicineType(
  value: string,
): value is ClinicMedicineType {
  return (clinicMedicineTypes as readonly string[]).includes(value);
}

export function deriveClinicMedicalProfile(
  medicineType: ClinicMedicineType,
): DerivedClinicMedicalProfile {
  return PRESETS[medicineType];
}

export function toClinicMedicalProfileView(
  record: ClinicMedicalProfileRecord | null,
): ClinicMedicalProfileView {
  if (!record) {
    return unconfiguredClinicMedicalProfileView;
  }
  const derived = deriveClinicMedicalProfile(record.medicineType);
  return {
    configured: true,
    medicineType: derived.medicineType,
    rxModes: derived.rxModes,
    knowledgeDomains: derived.knowledgeDomains,
    safetyRulePacks: derived.safetyRulePacks,
    knowledgeProfileId: derived.knowledgeProfileId,
    diagnosisSystems: derived.diagnosisSystems,
    unconfiguredBanner: null,
    version: record.version,
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
  };
}

export function enabledDiagnosisSystems(
  view: ClinicMedicalProfileView,
): readonly string[] {
  return view.diagnosisSystems;
}

export function assertDiagnosisSystemAllowed(input: {
  view: ClinicMedicalProfileView;
  system: string;
}): void {
  if (enabledDiagnosisSystems(input.view).includes(input.system)) {
    return;
  }
  throw new AppError(
    409,
    "DIAGNOSIS_SYSTEM_NOT_ENABLED",
    input.view.configured
      ? "当前诊所未启用该诊断编码系统，未写入临床诊断。"
      : "医学类型未配置。当前仅允许既有 ICD-10 诊断路径，未猜测中医病证系统。",
    false,
  );
}

export function rxModeAllowsCandidateKind(
  view: ClinicMedicalProfileView,
  kind: MedicationCandidateKind,
): boolean {
  if (!view.configured) {
    return true;
  }
  if (kind === "WESTERN_DRUG") {
    return view.rxModes.includes("WESTERN_RX");
  }
  return view.rxModes.includes("TCM_HERBAL_RX");
}

export function assertCandidateKindAllowed(input: {
  view: ClinicMedicalProfileView;
  kind: MedicationCandidateKind;
}): void {
  if (rxModeAllowsCandidateKind(input.view, input.kind)) {
    return;
  }
  throw new AppError(
    409,
    "RX_MODE_NOT_ENABLED",
    "当前诊所医学类型未启用该处方模式，不能把该候选写入处方草稿。",
    false,
  );
}

export function acupunctureUiEnabled(view: ClinicMedicalProfileView): boolean {
  if (!view.configured) {
    return true;
  }
  return (
    view.rxModes.includes("ACUPUNCTURE") || view.rxModes.includes("MOXIBUSTION")
  );
}

export function resolveClinicKnowledgeProfile(input: {
  view: ClinicMedicalProfileView;
  requestedProfileId?: string;
}): KnowledgeProfile {
  if (!input.view.configured) {
    const profile = resolveKnowledgeProfile(input.requestedProfileId);
    if (!profile) {
      throw new AppError(
        409,
        "KNOWLEDGE_PROFILE_NOT_ENABLED",
        "未知知识权重配置。系统不会编造检索结果。",
        false,
      );
    }
    return profile;
  }
  if (
    input.requestedProfileId &&
    input.requestedProfileId !== input.view.knowledgeProfileId
  ) {
    throw new AppError(
      409,
      "KNOWLEDGE_PROFILE_NOT_ENABLED",
      "请求的知识权重配置不属于当前诊所医学类型，系统不会改用其他知识域。",
      false,
    );
  }
  const profile = resolveKnowledgeProfile(
    input.view.knowledgeProfileId ?? undefined,
  );
  if (!profile) {
    throw new AppError(
      409,
      "KNOWLEDGE_PROFILE_NOT_ENABLED",
      "诊所医学类型对应的知识权重配置不可用。",
      false,
    );
  }
  return profile;
}

export function assertKnowledgeDomainAllowed(input: {
  view: ClinicMedicalProfileView;
  domain?: string;
}): void {
  if (!input.domain || !input.view.configured) {
    return;
  }
  if (input.view.knowledgeDomains.includes(input.domain as KnowledgeDomain)) {
    return;
  }
  throw new AppError(
    409,
    "KNOWLEDGE_DOMAIN_NOT_ENABLED",
    "当前诊所医学类型未启用该知识域。",
    false,
  );
}

export function clinicMedicalProfileContainsUnauthorizedCrossCheck(
  packs: readonly ClinicSafetyRulePackBinding[],
): boolean {
  return packs.some(
    (pack) =>
      pack.packId === UNAUTHORIZED_CROSS_CHECK_PACK_ID &&
      (pack.signed || pack.productionPinned),
  );
}

export function clinicMedicalProfilePayloadHash(
  medicineType: ClinicMedicineType,
): string {
  return createHash("sha256")
    .update(JSON.stringify({ medicineType }))
    .digest("hex");
}

export function clinicMedicalProfileResourceHash(
  record: Pick<
    ClinicMedicalProfileRecord,
    "tenantId" | "clinicId" | "medicineType" | "version"
  >,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        tenantId: record.tenantId,
        clinicId: record.clinicId,
        medicineType: record.medicineType,
        version: record.version,
      }),
    )
    .digest("hex");
}

export const clinicMedicalProfileOperationStatuses = [
  "SUCCEEDED",
  "OUTCOME_UNKNOWN",
] as const;

export type ClinicMedicalProfileOperationStatus =
  (typeof clinicMedicalProfileOperationStatuses)[number];

export interface ClinicMedicalProfileOperationReceipt {
  tenantId: string;
  clinicId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  status: ClinicMedicalProfileOperationStatus;
  medicineType: ClinicMedicineType;
  version: number;
  correlationId: string;
  resourceHash: string;
  createdAt: string;
}

export const clinicMedicalProfileWriteIntentStatuses = [
  "IN_PROGRESS",
  "OUTCOME_UNKNOWN",
] as const;

export type ClinicMedicalProfileWriteIntentStatus =
  (typeof clinicMedicalProfileWriteIntentStatuses)[number];

export interface ClinicMedicalProfileWriteIntent {
  tenantId: string;
  clinicId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  status: ClinicMedicalProfileWriteIntentStatus;
  medicineType: ClinicMedicineType;
  expectedVersion: number;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
}

export function publicClinicMedicalProfilePendingWrite(
  intent: ClinicMedicalProfileWriteIntent | null,
): {
  status: ClinicMedicalProfileWriteIntentStatus;
  idempotencyKey: string;
  actorId: string;
  medicineType: ClinicMedicineType;
  createdAt: string;
} | null {
  if (!intent) {
    return null;
  }
  return {
    status: intent.status,
    idempotencyKey: intent.idempotencyKey,
    actorId: intent.actorId,
    medicineType: intent.medicineType,
    createdAt: intent.createdAt,
  };
}
