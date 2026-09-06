import { createHash } from "node:crypto";
import { z } from "zod";

const scopedId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);

export const consentContentSha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

export const approvedConsentMaterialSchema = z.object({
  version: z.string().trim().min(1).max(64),
  displayText: z.string().trim().min(20).max(4_000),
  contentSha256: consentContentSha256Schema,
  approvedAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
  status: z.literal("APPROVED"),
  syntheticTestOnly: z.boolean().optional().default(false),
});

export const recordingConsentAttestationSchema = z.object({
  materialVersion: z.string().trim().min(1).max(64),
  materialContentSha256: consentContentSha256Schema,
  subject: z.enum(["PATIENT", "LEGAL_REPRESENTATIVE"]),
  method: z.enum(["VERBAL", "WRITTEN"]),
  confirmedAt: z.iso.datetime({ offset: true }),
  explicitlyConfirmed: z.literal(true),
});

export const recordingSessionIdSchema = scopedId;

export const recordingTransitionInputSchema = z.object({
  action: z.enum(["PAUSE", "RESUME", "STOP", "WITHDRAW_CONSENT"]),
  expectedVersion: z.number().int().positive(),
});

export type ApprovedConsentMaterial = z.infer<
  typeof approvedConsentMaterialSchema
>;
export type RecordingConsentAttestation = z.infer<
  typeof recordingConsentAttestationSchema
>;
export type RecordingTransitionAction = z.infer<
  typeof recordingTransitionInputSchema
>["action"];

export type RecordingSessionStatus =
  "RECORDING" | "PAUSED" | "STOPPED" | "CONSENT_WITHDRAWN";

export type RecordingStorageState = "READY" | "DELETION_PENDING" | "DELETED";

export interface ClinicalScribeSession {
  id: string;
  tenantId: string;
  clinicId: string;
  encounterId: string;
  patientId: string;
  actorId: string;
  actorRole: "DOCTOR";
  status: RecordingSessionStatus;
  storageState: RecordingStorageState;
  storageObjectRef: string;
  consent: RecordingConsentAttestation;
  version: number;
  startedAt: string;
  updatedAt: string;
  stoppedAt?: string;
  consentWithdrawnAt?: string;
  expiresAt: string;
}

export class ClinicalScribeDomainError extends Error {
  constructor(
    readonly code:
      | "CONSENT_MATERIAL_INVALID"
      | "CONSENT_MATERIAL_EXPIRED"
      | "CONSENT_ATTESTATION_MISMATCH"
      | "CONSENT_ATTESTATION_TIME_INVALID"
      | "RECORDING_TRANSITION_NOT_ALLOWED",
    message: string,
  ) {
    super(message);
    this.name = "ClinicalScribeDomainError";
  }
}

export function consentMaterialContentHash(displayText: string): string {
  return createHash("sha256").update(displayText, "utf8").digest("hex");
}

export function validateApprovedConsentMaterial(
  value: unknown,
  now: Date,
): ApprovedConsentMaterial {
  const parsed = approvedConsentMaterialSchema.safeParse(value);
  if (!parsed.success) {
    throw new ClinicalScribeDomainError(
      "CONSENT_MATERIAL_INVALID",
      "录音同意材料格式或批准状态无效。",
    );
  }
  if (
    consentMaterialContentHash(parsed.data.displayText) !==
    parsed.data.contentSha256
  ) {
    throw new ClinicalScribeDomainError(
      "CONSENT_MATERIAL_INVALID",
      "录音同意材料内容哈希不匹配。",
    );
  }
  if (parsed.data.expiresAt && new Date(parsed.data.expiresAt) <= now) {
    throw new ClinicalScribeDomainError(
      "CONSENT_MATERIAL_EXPIRED",
      "录音同意材料已过期。",
    );
  }
  return parsed.data;
}

export function validateConsentAttestation(
  value: unknown,
  material: ApprovedConsentMaterial,
  now: Date,
): RecordingConsentAttestation {
  const attestation = recordingConsentAttestationSchema.parse(value);
  if (
    attestation.materialVersion !== material.version ||
    attestation.materialContentSha256 !== material.contentSha256
  ) {
    throw new ClinicalScribeDomainError(
      "CONSENT_ATTESTATION_MISMATCH",
      "录音同意证明与当前批准材料不匹配。",
    );
  }
  const confirmedAt = new Date(attestation.confirmedAt);
  const earliestAllowed = new Date(now.getTime() - 60 * 60 * 1_000);
  const latestAllowed = new Date(now.getTime() + 5 * 60 * 1_000);
  if (confirmedAt < earliestAllowed || confirmedAt > latestAllowed) {
    throw new ClinicalScribeDomainError(
      "CONSENT_ATTESTATION_TIME_INVALID",
      "录音同意确认时间不在允许范围内。",
    );
  }
  return attestation;
}

export function nextRecordingStatus(
  current: RecordingSessionStatus,
  action: RecordingTransitionAction,
): RecordingSessionStatus {
  const transitions: Record<
    RecordingSessionStatus,
    Partial<Record<RecordingTransitionAction, RecordingSessionStatus>>
  > = {
    RECORDING: {
      PAUSE: "PAUSED",
      STOP: "STOPPED",
      WITHDRAW_CONSENT: "CONSENT_WITHDRAWN",
    },
    PAUSED: {
      RESUME: "RECORDING",
      STOP: "STOPPED",
      WITHDRAW_CONSENT: "CONSENT_WITHDRAWN",
    },
    STOPPED: { WITHDRAW_CONSENT: "CONSENT_WITHDRAWN" },
    CONSENT_WITHDRAWN: {},
  };
  const next = transitions[current][action];
  if (!next) {
    throw new ClinicalScribeDomainError(
      "RECORDING_TRANSITION_NOT_ALLOWED",
      `录音会话不能从 ${current} 执行 ${action}。`,
    );
  }
  return next;
}

export function recordingExpiry(startedAt: Date): string {
  return new Date(startedAt.getTime() + 24 * 60 * 60 * 1_000).toISOString();
}
