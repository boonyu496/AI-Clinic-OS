import { z } from "zod";
import { AppError } from "../errors.js";

export const displayPreferencesContractVersion = "aci0110-font-scale-v1";

export const fontScaleIds = ["standard", "large", "extra-large"] as const;
export type FontScaleId = (typeof fontScaleIds)[number];

export const fontScaleIdSchema = z.enum(fontScaleIds);

export const FONT_SCALE_TABLE = {
  standard: {
    id: "standard",
    label: "标准",
    baseFontSizePx: 16,
    factor: "1",
  },
  large: {
    id: "large",
    label: "大号",
    baseFontSizePx: 19,
    factor: "1.1875",
  },
  "extra-large": {
    id: "extra-large",
    label: "特大号",
    baseFontSizePx: 22,
    factor: "1.375",
  },
} as const satisfies Record<
  FontScaleId,
  {
    id: FontScaleId;
    label: string;
    baseFontSizePx: number;
    factor: string;
  }
>;

export const updateDisplayPreferencesInputSchema = z.object({
  fontScale: fontScaleIdSchema,
  expectedVersion: z.number().int().min(0),
});

export type DisplayPreferenceSource = "default" | "stored";

export interface DisplayPreferencesView {
  fontScale: FontScaleId;
  label: string;
  baseFontSizePx: number;
  factor: string;
  version: number;
  updatedAt: string | null;
  source: DisplayPreferenceSource;
  contractVersion: typeof displayPreferencesContractVersion;
}

export interface DisplayPreferenceRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  principalId: string;
  fontScale: FontScaleId;
  version: number;
  lastIdempotencyKey: string;
  lastCorrelationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DisplayPreferenceAuditInput {
  tenantId: string;
  clinicId: string;
  principalId: string;
  actorId: string;
  actorRole: string;
  eventType: "DISPLAY_PREFERENCE_UPDATED";
  fontScale: FontScaleId;
  version: number;
  correlationId: string;
  resourceHash: string;
}

export interface DisplayPreferencesScope {
  tenantId: string;
  clinicId: string;
  principalId: string;
}

export interface DisplayPreferencesRepository {
  findByPrincipal(
    scope: DisplayPreferencesScope,
  ): Promise<DisplayPreferenceRecord | null>;
  saveWithAudit(input: {
    record: DisplayPreferenceRecord;
    audit: DisplayPreferenceAuditInput;
  }): Promise<void>;
}

export function toDisplayPreferencesView(
  record: DisplayPreferenceRecord | null,
): DisplayPreferencesView {
  const fontScale = record?.fontScale ?? "standard";
  const token = FONT_SCALE_TABLE[fontScale];
  return {
    fontScale: token.id,
    label: token.label,
    baseFontSizePx: token.baseFontSizePx,
    factor: token.factor,
    version: record?.version ?? 0,
    updatedAt: record?.updatedAt ?? null,
    source: record ? "stored" : "default",
    contractVersion: displayPreferencesContractVersion,
  };
}

export function getDisplayPreferences(
  record: DisplayPreferenceRecord | null,
): DisplayPreferencesView {
  return toDisplayPreferencesView(record);
}

export function evaluateDisplayPreferenceUpdate(input: {
  existing: DisplayPreferenceRecord | null;
  scope: DisplayPreferencesScope;
  fontScale: FontScaleId;
  expectedVersion: number;
  idempotencyKey: string;
  correlationId: string;
  actorId: string;
  actorRole: string;
  now: Date;
  newId: string;
  resourceHash: string;
}):
  | { replay: true; view: DisplayPreferencesView }
  | {
      replay: false;
      record: DisplayPreferenceRecord;
      audit: DisplayPreferenceAuditInput;
      view: DisplayPreferencesView;
    } {
  const existing = input.existing;
  if (existing) {
    if (
      existing.lastIdempotencyKey === input.idempotencyKey &&
      existing.fontScale === input.fontScale
    ) {
      return { replay: true, view: toDisplayPreferencesView(existing) };
    }
    if (
      existing.lastIdempotencyKey === input.idempotencyKey &&
      existing.fontScale !== input.fontScale
    ) {
      throw new AppError(
        409,
        "DISPLAY_PREFERENCE_IDEMPOTENCY_CONFLICT",
        "同一请求标识不能用于不同的字体档位。",
        false,
      );
    }
    if (input.expectedVersion !== existing.version) {
      throw new AppError(
        409,
        "DISPLAY_PREFERENCE_VERSION_CONFLICT",
        "显示偏好已被其他会话更新，请刷新后重试。",
        false,
      );
    }
  } else if (input.expectedVersion !== 0) {
    throw new AppError(
      409,
      "DISPLAY_PREFERENCE_VERSION_CONFLICT",
      "显示偏好已被其他会话更新，请刷新后重试。",
      false,
    );
  }

  const updatedAt = input.now.toISOString();
  const record: DisplayPreferenceRecord = existing
    ? {
        ...existing,
        fontScale: input.fontScale,
        version: existing.version + 1,
        lastIdempotencyKey: input.idempotencyKey,
        lastCorrelationId: input.correlationId,
        updatedAt,
      }
    : {
        id: input.newId,
        tenantId: input.scope.tenantId,
        clinicId: input.scope.clinicId,
        principalId: input.scope.principalId,
        fontScale: input.fontScale,
        version: 1,
        lastIdempotencyKey: input.idempotencyKey,
        lastCorrelationId: input.correlationId,
        createdAt: updatedAt,
        updatedAt,
      };

  return {
    replay: false,
    record,
    audit: {
      tenantId: input.scope.tenantId,
      clinicId: input.scope.clinicId,
      principalId: input.scope.principalId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      eventType: "DISPLAY_PREFERENCE_UPDATED",
      fontScale: record.fontScale,
      version: record.version,
      correlationId: input.correlationId,
      resourceHash: input.resourceHash,
    },
    view: toDisplayPreferencesView(record),
  };
}

export async function updateDisplayPreferences(input: {
  repository: DisplayPreferencesRepository;
  scope: DisplayPreferencesScope;
  fontScale: FontScaleId;
  expectedVersion: number;
  idempotencyKey: string;
  correlationId: string;
  actorId: string;
  actorRole: string;
  now: Date;
  newId: string;
  resourceHash: string;
}): Promise<DisplayPreferencesView> {
  const existing = await input.repository.findByPrincipal(input.scope);
  const decision = evaluateDisplayPreferenceUpdate({
    existing,
    scope: input.scope,
    fontScale: input.fontScale,
    expectedVersion: input.expectedVersion,
    idempotencyKey: input.idempotencyKey,
    correlationId: input.correlationId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    now: input.now,
    newId: input.newId,
    resourceHash: input.resourceHash,
  });
  if (decision.replay) {
    return decision.view;
  }
  try {
    await input.repository.saveWithAudit({
      record: decision.record,
      audit: decision.audit,
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      503,
      "DISPLAY_PREFERENCE_AUDIT_FAILED",
      "显示偏好审计写入失败，系统未保存本次更改。",
      true,
      { cause: error },
    );
  }
  return decision.view;
}
