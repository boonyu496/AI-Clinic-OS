import { randomUUID } from "node:crypto";
import { platformDrugReferenceCatalog } from "../../domain/platform-drug-reference-catalog.js";
import {
  createClinicDrugRegimenOverlay,
  readClinicDrugRegimenOverlay,
  readPlatformDrugReference,
  type ClinicDrugRegimenOverlay,
  type PlatformDrugReference,
  type PlatformDrugReferenceRead,
} from "../../domain/platform-drug-reference.js";

export interface StoredPlatformDrugReferenceRead extends PlatformDrugReferenceRead {
  id: string;
}

type StoreFailure = { ok: false; code: string; message: string };

export class InMemoryPlatformDrugReferenceStore {
  private readonly references = new Map<string, PlatformDrugReference>();
  private readonly reads: StoredPlatformDrugReferenceRead[] = [];
  private readonly overlays = new Map<string, ClinicDrugRegimenOverlay>();

  constructor(
    catalog: readonly PlatformDrugReference[] = platformDrugReferenceCatalog,
  ) {
    for (const reference of catalog) {
      this.references.set(reference.referenceId, reference);
    }
  }

  list(): readonly PlatformDrugReference[] {
    return [...this.references.values()];
  }

  call(input: {
    referenceId: string;
    tenantId: string;
    clinicId: string;
    practitionerId: string;
    encounterId: string;
    readAt: string;
  }):
    | {
        ok: true;
        reference: PlatformDrugReference;
        read: StoredPlatformDrugReferenceRead;
      }
    | StoreFailure {
    const reference = this.references.get(input.referenceId);
    if (!reference) {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_NOT_FOUND",
        message: "平台药品参考不存在。",
      };
    }
    const result = readPlatformDrugReference({ reference, ...input });
    if (!result.ok) return result;
    const read = { id: randomUUID(), ...result.read };
    this.reads.push(read);
    return { ok: true, reference: result.reference, read };
  }

  saveOverlay(input: {
    overlayId: string;
    referenceId: string;
    tenantId: string;
    clinicId: string;
    indication: string;
    dose: string;
    route: string;
  }):
    | {
        ok: true;
        reference: PlatformDrugReference;
        overlay: ClinicDrugRegimenOverlay;
      }
    | StoreFailure {
    const reference = this.references.get(input.referenceId);
    if (!reference) {
      return {
        ok: false,
        code: "PLATFORM_REFERENCE_NOT_FOUND",
        message: "平台药品参考不存在。",
      };
    }
    const before = reference;
    const result = createClinicDrugRegimenOverlay({ ...input, reference });
    if (!result.ok) return result;
    if (result.reference !== before) {
      return {
        ok: false,
        code: "CLINIC_OVERLAY_WRITEBACK_FORBIDDEN",
        message: "诊所用法不能改平台药品参考。",
      };
    }
    this.overlays.set(
      `${result.overlay.tenantId}|${result.overlay.clinicId}|${result.overlay.platformReferenceId}`,
      result.overlay,
    );
    return result;
  }

  readOverlay(input: {
    referenceId: string;
    tenantId: string;
    clinicId: string;
  }): { ok: true; overlay: ClinicDrugRegimenOverlay } | StoreFailure {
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
    return readClinicDrugRegimenOverlay({
      overlay,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
    });
  }

  readCount(): number {
    return this.reads.length;
  }
}
