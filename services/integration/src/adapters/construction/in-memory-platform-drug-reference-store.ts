import { createHash, randomUUID } from "node:crypto";
import { platformDrugReferenceCatalog } from "../../domain/platform-drug-reference-catalog.js";
import {
  createClinicDrugRegimenOverlay,
  normalizePlatformDrugReference,
  platformCallOperationPayload,
  platformOverlayWriteOperationPayload,
  readClinicDrugRegimenOverlay,
  readPlatformDrugReference,
  type ClinicDrugRegimenOverlay,
  type PlatformDrugReference,
  type PlatformDrugReferenceRead,
} from "../../domain/platform-drug-reference.js";
import type {
  PlatformDrugReferenceCallInput,
  PlatformDrugReferenceCallResult,
  PlatformDrugReferenceOverlayReadInput,
  PlatformDrugReferenceOverlayReadResult,
  PlatformDrugReferenceOverlayWriteInput,
  PlatformDrugReferenceOverlayWriteResult,
  PlatformDrugReferenceStore,
} from "../../ports/platform-drug-reference-store.js";
import {
  isPlatformInstructionCurrentlyEligible,
  type PlatformEligibilityEventKind,
} from "../../domain/platform-knowledge-scope.js";

export interface StoredPlatformDrugReferenceRead extends PlatformDrugReferenceRead {
  id: string;
  operationId: string;
  payloadHash: string;
  actorId: string;
}

interface StoredOverlay extends ClinicDrugRegimenOverlay {
  operationId: string;
  payloadHash: string;
  actorId: string;
}

interface CallReceipt {
  payloadHash: string;
  actorId: string;
  result: Extract<PlatformDrugReferenceCallResult, { ok: true }>;
}

interface OverlayWriteReceipt {
  payloadHash: string;
  actorId: string;
  result: Extract<PlatformDrugReferenceOverlayWriteResult, { ok: true }>;
}

interface OverlayReadReceipt {
  payloadHash: string;
  actorId: string;
  result: Extract<PlatformDrugReferenceOverlayReadResult, { ok: true }>;
}

function payloadHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/**
 * 仅供测试/构造显式注入。不得作为生产默认装配。
 */
export class InMemoryPlatformDrugReferenceStore
  implements PlatformDrugReferenceStore
{
  private readonly identities = new Map<string, PlatformDrugReference>();
  private readonly versions = new Map<string, PlatformDrugReference[]>();
  private readonly reads: StoredPlatformDrugReferenceRead[] = [];
  private readonly overlays = new Map<string, StoredOverlay>();
  private readonly callReceipts = new Map<string, CallReceipt>();
  private readonly overlayWriteReceipts = new Map<string, OverlayWriteReceipt>();
  private readonly overlayReadReceipts = new Map<string, OverlayReadReceipt>();
  private readonly eligibility = new Map<
    string,
    { eventKind: PlatformEligibilityEventKind; effectiveAt: string }[]
  >();
  private readonly opChains = new Map<string, Promise<unknown>>();
  private auditFail = false;
  /** 测试钩子：同键交叠时挂起首个临界区。 */
  holdFirstCriticalSection: Promise<void> | null = null;

  constructor(
    catalog: readonly PlatformDrugReference[] = platformDrugReferenceCatalog,
  ) {
    for (const reference of catalog) {
      const normalized = normalizePlatformDrugReference(reference);
      this.identities.set(normalized.referenceId, normalized);
    }
  }

  setAuditFailure(fail: boolean): void {
    this.auditFail = fail;
  }

  /** 测试夹具：追加不可变版本行（不改身份行）。 */
  registerVersion(
    referenceId: string,
    version: PlatformDrugReference & {
      versionLabel: string;
      contentSha256: string;
    },
  ): string {
    const identity = this.identities.get(referenceId);
    if (!identity) throw new Error("PLATFORM_REFERENCE_NOT_FOUND");
    const versionId = `${referenceId}|${version.versionLabel}|${version.contentSha256}`;
    const list = this.versions.get(referenceId) ?? [];
    list.push(
      normalizePlatformDrugReference({
        ...identity,
        ...version,
        referenceId,
      }),
    );
    this.versions.set(referenceId, list);
    return versionId;
  }

  appendEligibilityEvent(
    versionId: string,
    eventKind: PlatformEligibilityEventKind,
    effectiveAt: string,
  ): void {
    const list = this.eligibility.get(versionId) ?? [];
    list.push({ eventKind, effectiveAt });
    this.eligibility.set(versionId, list);
  }

  private withEligibility(
    reference: PlatformDrugReference,
    versionId: string | null,
    nowIso: string,
  ): PlatformDrugReference {
    if (!versionId) return reference;
    const eligible = isPlatformInstructionCurrentlyEligible(
      this.eligibility.get(versionId) ?? [],
      nowIso,
    );
    return normalizePlatformDrugReference({
      ...reference,
      currentlyEligible: eligible,
    });
  }

  private latest(referenceId: string): PlatformDrugReference | undefined {
    const identity = this.identities.get(referenceId);
    if (!identity) return undefined;
    const list = this.versions.get(referenceId);
    if (!list || list.length === 0) return identity;
    return list[list.length - 1];
  }

  private versionIdOf(reference: PlatformDrugReference): string | null {
    if (!reference.versionLabel || !reference.contentSha256) return null;
    return `${reference.referenceId}|${reference.versionLabel}|${reference.contentSha256}`;
  }

  private byPinned(
    referenceId: string,
    versionLabel: string | null,
    contentSha256: string | null,
  ): PlatformDrugReference | undefined {
    const identity = this.identities.get(referenceId);
    if (!identity) return undefined;
    const list = this.versions.get(referenceId) ?? [];
    const pinned = list.find(
      (item) =>
        item.versionLabel === versionLabel &&
        item.contentSha256 === contentSha256,
    );
    return pinned ?? identity;
  }

  async list(): Promise<readonly PlatformDrugReference[]> {
    const nowIso = new Date().toISOString();
    return [...this.identities.keys()].map((id) => {
      const latest = this.latest(id) as PlatformDrugReference;
      return this.withEligibility(latest, this.versionIdOf(latest), nowIso);
    });
  }

  private opKey(
    tenantId: string,
    clinicId: string,
    operationId: string,
    action: string,
  ): string {
    return `${tenantId}|${clinicId}|${operationId}|${action}`;
  }

  private async serialize<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.opChains.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.catch(() => undefined).then(() => gate);
    this.opChains.set(key, chained);
    await previous.catch(() => undefined);
    if (this.holdFirstCriticalSection) {
      const hold = this.holdFirstCriticalSection;
      this.holdFirstCriticalSection = null;
      await hold;
    }
    try {
      return await work();
    } finally {
      release();
    }
  }

  private assertAudit(): void {
    if (this.auditFail) throw new Error("AUDIT_UNAVAILABLE");
  }

  async recordCall(
    input: PlatformDrugReferenceCallInput,
  ): Promise<PlatformDrugReferenceCallResult> {
    const key = this.opKey(
      input.tenantId,
      input.clinicId,
      input.operationId,
      "CALL",
    );
    return this.serialize(key, async () => {
    const hash = payloadHash(
      platformCallOperationPayload({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        actorId: input.actorId,
        referenceId: input.referenceId,
        practitionerId: input.practitionerId,
        practitionerReference: input.practitionerReference,
        encounterId: input.encounterId,
      }),
    );
    const receipt = this.callReceipts.get(key);
    if (receipt) {
      if (receipt.payloadHash !== hash || receipt.actorId !== input.actorId) {
        return {
          ok: false,
          code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
          message: "同一操作号已用于不同调用内容或操作者。",
        };
      }
      const pinned = this.byPinned(
        receipt.result.read.referenceId,
        receipt.result.read.versionLabel,
        receipt.result.read.pinnedContentSha256,
      );
      if (!pinned) {
        return {
          ok: false,
          code: "PLATFORM_REFERENCE_NOT_FOUND",
          message: "平台药品参考不存在。",
        };
      }
      const domain = readPlatformDrugReference({
        reference: this.withEligibility(
          pinned,
          receipt.result.read.versionId,
          input.readAt,
        ),
        tenantId: receipt.result.read.tenantId,
        clinicId: receipt.result.read.clinicId,
        practitionerId: receipt.result.read.practitionerId,
        practitionerReference: receipt.result.read.practitionerReference,
        encounterId: receipt.result.read.encounterId,
        readAt: input.readAt,
        versionId: receipt.result.read.versionId,
        pinnedContentSha256: receipt.result.read.pinnedContentSha256,
      });
      if (!domain.ok) return domain;
      return {
        ok: true,
        reference: domain.reference,
        read: {
          ...receipt.result.read,
          clinicallyUsable: domain.read.clinicallyUsable,
        },
        replayed: true,
        clinicallyUsable: domain.read.clinicallyUsable,
      };
    }

    const latest = this.latest(input.referenceId);
    if (!latest) {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_NOT_FOUND",
        message: "平台药品参考不存在。",
      };
    }
    const versionId = this.versionIdOf(latest);
    const reference = this.withEligibility(latest, versionId, input.readAt);
    const result = readPlatformDrugReference({
      reference,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      practitionerId: input.practitionerId,
      practitionerReference: input.practitionerReference,
      encounterId: input.encounterId,
      readAt: input.readAt,
      versionId,
      pinnedContentSha256: reference.contentSha256,
    });
    if (!result.ok) return result;
    try {
      this.assertAudit();
    } catch {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_AUDIT_UNAVAILABLE",
        message: "平台药品参考调用审计暂不可用。",
      };
    }
    const read = {
      id: randomUUID(),
      ...result.read,
      operationId: input.operationId,
      payloadHash: hash,
      actorId: input.actorId,
    };
    this.reads.push(read);
    const okResult: Extract<PlatformDrugReferenceCallResult, { ok: true }> = {
      ok: true,
      reference: result.reference,
      read,
      replayed: false,
      clinicallyUsable: result.read.clinicallyUsable,
    };
    this.callReceipts.set(key, {
      payloadHash: hash,
      actorId: input.actorId,
      result: okResult,
    });
    return okResult;
    });
  }

  async saveOverlay(
    input: PlatformDrugReferenceOverlayWriteInput,
  ): Promise<PlatformDrugReferenceOverlayWriteResult> {
    const key = this.opKey(
      input.tenantId,
      input.clinicId,
      input.operationId,
      "OVERLAY_SAVE",
    );
    return this.serialize(key, async () => {
    const hash = payloadHash(
      platformOverlayWriteOperationPayload({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        actorId: input.actorId,
        referenceId: input.referenceId,
        indication: input.indication,
        dose: input.dose,
        route: input.route,
      }),
    );
    const receipt = this.overlayWriteReceipts.get(key);
    if (receipt) {
      if (receipt.payloadHash !== hash || receipt.actorId !== input.actorId) {
        return {
          ok: false,
          code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
          message: "同一操作号已用于不同诊所用法或操作者。",
        };
      }
      return { ...receipt.result, replayed: true };
    }

    const reference = this.latest(input.referenceId);
    if (!reference) {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_NOT_FOUND",
        message: "平台药品参考不存在。",
      };
    }
    const beforeId = reference.referenceId;
    const beforeStatus = reference.publicationStatus;
    const beforeText = reference.instructionText;
    const result = createClinicDrugRegimenOverlay({
      overlayId: input.overlayId,
      reference,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      indication: input.indication,
      dose: input.dose,
      route: input.route,
    });
    if (!result.ok) return result;
    if (
      result.reference.referenceId !== beforeId ||
      result.reference.publicationStatus !== beforeStatus ||
      result.reference.instructionText !== beforeText
    ) {
      return {
        ok: false,
        code: "CLINIC_OVERLAY_WRITEBACK_FORBIDDEN",
        message: "诊所用法不能改平台药品参考。",
      };
    }
    try {
      this.assertAudit();
    } catch {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_AUDIT_UNAVAILABLE",
        message: "诊所用法保存审计暂不可用。",
      };
    }
    const overlay: StoredOverlay = {
      ...result.overlay,
      operationId: input.operationId,
      payloadHash: hash,
      actorId: input.actorId,
    };
    this.overlays.set(
      `${overlay.tenantId}|${overlay.clinicId}|${overlay.platformReferenceId}`,
      overlay,
    );
    const okResult: Extract<PlatformDrugReferenceOverlayWriteResult, { ok: true }> =
      {
        ok: true,
        reference: result.reference,
        overlay,
        replayed: false,
      };
    this.overlayWriteReceipts.set(key, {
      payloadHash: hash,
      actorId: input.actorId,
      result: okResult,
    });
    return okResult;
    });
  }

  async readOverlay(
    input: PlatformDrugReferenceOverlayReadInput,
  ): Promise<PlatformDrugReferenceOverlayReadResult> {
    const key = this.opKey(
      input.tenantId,
      input.clinicId,
      input.operationId,
      "OVERLAY_READ",
    );
    return this.serialize(key, async () => {
    const hash = payloadHash({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      actorId: input.actorId,
      referenceId: input.referenceId,
    });
    const receipt = this.overlayReadReceipts.get(key);
    if (receipt) {
      if (receipt.payloadHash !== hash || receipt.actorId !== input.actorId) {
        return {
          ok: false,
          code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
          message: "同一操作号已用于不同诊所用法读取或操作者。",
        };
      }
      return { ...receipt.result, replayed: true };
    }
    const overlay = this.overlays.get(
      `${input.tenantId}|${input.clinicId}|${input.referenceId}`,
    );
    if (!overlay) {
      return {
        ok: false,
        code: "CLINIC_OVERLAY_NOT_FOUND",
        message: "本诊所没有这条用法。",
      };
    }
    const result = readClinicDrugRegimenOverlay({
      overlay,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
    });
    if (!result.ok) return result;
    try {
      this.assertAudit();
    } catch {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_AUDIT_UNAVAILABLE",
        message: "诊所用法读取审计暂不可用。",
      };
    }
    const okResult: Extract<PlatformDrugReferenceOverlayReadResult, { ok: true }> =
      {
        ok: true,
        overlay: result.overlay,
        replayed: false,
      };
    this.overlayReadReceipts.set(key, {
      payloadHash: hash,
      actorId: input.actorId,
      result: okResult,
    });
    return okResult;
    });
  }

  readCount(): number {
    return this.reads.length;
  }

  currentOverlay(
    tenantId: string,
    clinicId: string,
    referenceId: string,
  ): ClinicDrugRegimenOverlay | undefined {
    return this.overlays.get(`${tenantId}|${clinicId}|${referenceId}`);
  }
}
