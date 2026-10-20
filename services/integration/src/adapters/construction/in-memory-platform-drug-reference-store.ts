import { createHash, randomUUID } from "node:crypto";
import { platformDrugReferenceCatalog } from "../../domain/platform-drug-reference-catalog.js";
import {
  createClinicDrugRegimenOverlay,
  normalizePlatformDrugReference,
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

export interface StoredPlatformDrugReferenceRead extends PlatformDrugReferenceRead {
  id: string;
  operationId: string;
  payloadHash: string;
}

interface StoredOverlay extends ClinicDrugRegimenOverlay {
  operationId: string;
  payloadHash: string;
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
  private readonly references = new Map<string, PlatformDrugReference>();
  private readonly reads: StoredPlatformDrugReferenceRead[] = [];
  private readonly overlays = new Map<string, StoredOverlay>();
  private readonly callOps = new Map<string, PlatformDrugReferenceCallResult>();
  private readonly overlayWriteOps = new Map<
    string,
    PlatformDrugReferenceOverlayWriteResult
  >();
  private readonly overlayReadOps = new Map<
    string,
    PlatformDrugReferenceOverlayReadResult
  >();
  private auditFail = false;

  constructor(
    catalog: readonly PlatformDrugReference[] = platformDrugReferenceCatalog,
  ) {
    for (const reference of catalog) {
      const normalized = normalizePlatformDrugReference(reference);
      this.references.set(normalized.referenceId, normalized);
    }
  }

  /** 测试钩子：模拟审计写失败。 */
  setAuditFailure(fail: boolean): void {
    this.auditFail = fail;
  }

  async list(): Promise<readonly PlatformDrugReference[]> {
    return [...this.references.values()];
  }

  private opKey(tenantId: string, clinicId: string, operationId: string): string {
    return `${tenantId}|${clinicId}|${operationId}`;
  }

  private assertAudit(): void {
    if (this.auditFail) {
      throw new Error("AUDIT_UNAVAILABLE");
    }
  }

  async recordCall(
    input: PlatformDrugReferenceCallInput,
  ): Promise<PlatformDrugReferenceCallResult> {
    const key = this.opKey(input.tenantId, input.clinicId, input.operationId);
    const hash = payloadHash({
      referenceId: input.referenceId,
      practitionerReference: input.practitionerReference,
      encounterId: input.encounterId,
      readAt: input.readAt,
    });
    const prior = this.callOps.get(key);
    if (prior) {
      if (prior.ok && prior.read && (prior as { payloadHash?: string })) {
        const stored = this.reads.find((item) => item.operationId === input.operationId);
        if (stored && stored.payloadHash !== hash) {
          return {
            ok: false,
            code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
            message: "同一操作号已用于不同调用内容。",
          };
        }
      }
      if (prior.ok) return { ...prior, replayed: true };
      return prior;
    }
    const reference = this.references.get(input.referenceId);
    if (!reference) {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_NOT_FOUND",
        message: "平台药品参考不存在。",
      };
    }
    const result = readPlatformDrugReference({
      reference,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      practitionerId: input.practitionerId,
      practitionerReference: input.practitionerReference,
      encounterId: input.encounterId,
      readAt: input.readAt,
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
    };
    this.reads.push(read);
    const okResult: PlatformDrugReferenceCallResult = {
      ok: true,
      reference: result.reference,
      read,
      replayed: false,
      clinicallyUsable: result.read.clinicallyUsable,
    };
    this.callOps.set(key, okResult);
    return okResult;
  }

  async saveOverlay(
    input: PlatformDrugReferenceOverlayWriteInput,
  ): Promise<PlatformDrugReferenceOverlayWriteResult> {
    const key = this.opKey(input.tenantId, input.clinicId, input.operationId);
    const hash = payloadHash({
      referenceId: input.referenceId,
      indication: input.indication,
      dose: input.dose,
      route: input.route,
    });
    const prior = this.overlayWriteOps.get(key);
    if (prior) {
      if (prior.ok) {
        const stored = this.overlays.get(
          `${input.tenantId}|${input.clinicId}|${input.referenceId}`,
        );
        if (stored && stored.payloadHash !== hash) {
          return {
            ok: false,
            code: "PLATFORM_REFERENCE_OPERATION_CONFLICT",
            message: "同一操作号已用于不同诊所用法。",
          };
        }
        return { ...prior, replayed: true };
      }
      return prior;
    }
    const reference = this.references.get(input.referenceId);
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
    };
    this.overlays.set(
      `${overlay.tenantId}|${overlay.clinicId}|${overlay.platformReferenceId}`,
      overlay,
    );
    const okResult: PlatformDrugReferenceOverlayWriteResult = {
      ok: true,
      reference: result.reference,
      overlay,
      replayed: false,
    };
    this.overlayWriteOps.set(key, okResult);
    return okResult;
  }

  async readOverlay(
    input: PlatformDrugReferenceOverlayReadInput,
  ): Promise<PlatformDrugReferenceOverlayReadResult> {
    const key = this.opKey(input.tenantId, input.clinicId, input.operationId);
    const prior = this.overlayReadOps.get(key);
    if (prior?.ok) return { ...prior, replayed: true };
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
    const okResult: PlatformDrugReferenceOverlayReadResult = {
      ok: true,
      overlay: result.overlay,
      replayed: false,
    };
    this.overlayReadOps.set(key, okResult);
    return okResult;
  }

  readCount(): number {
    return this.reads.length;
  }
}
