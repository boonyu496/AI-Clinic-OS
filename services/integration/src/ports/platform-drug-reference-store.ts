import type {
  ClinicDrugRegimenOverlay,
  PlatformDrugReference,
  PlatformDrugReferenceRead,
} from "../domain/platform-drug-reference.js";

export interface PlatformDrugReferenceCallInput {
  operationId: string;
  referenceId: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  practitionerId: string;
  practitionerReference: string;
  encounterId: string;
  correlationId: string;
  readAt: string;
}

export interface PlatformDrugReferenceOverlayWriteInput {
  operationId: string;
  overlayId: string;
  referenceId: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  practitionerReference: string;
  indication: string;
  dose: string;
  route: string;
  correlationId: string;
}

export interface PlatformDrugReferenceOverlayReadInput {
  referenceId: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  practitionerReference: string;
  correlationId: string;
  operationId: string;
}

export type PlatformDrugReferenceStoreFailure = {
  ok: false;
  code: string;
  message: string;
};

export type PlatformDrugReferenceCallResult =
  | {
      ok: true;
      reference: PlatformDrugReference;
      read: PlatformDrugReferenceRead & { id: string };
      replayed: boolean;
      clinicallyUsable: boolean;
    }
  | PlatformDrugReferenceStoreFailure;

export type PlatformDrugReferenceOverlayWriteResult =
  | {
      ok: true;
      reference: PlatformDrugReference;
      overlay: ClinicDrugRegimenOverlay;
      replayed: boolean;
    }
  | PlatformDrugReferenceStoreFailure;

export type PlatformDrugReferenceOverlayReadResult =
  | { ok: true; overlay: ClinicDrugRegimenOverlay; replayed: boolean }
  | PlatformDrugReferenceStoreFailure;

/**
 * 平台药品参考持久化端口。
 * 生产装配必须使用 SQL 实现；内存实现仅允许测试显式注入。
 */
export interface PlatformDrugReferenceStore {
  list(): Promise<readonly PlatformDrugReference[]>;
  recordCall(
    input: PlatformDrugReferenceCallInput,
  ): Promise<PlatformDrugReferenceCallResult>;
  saveOverlay(
    input: PlatformDrugReferenceOverlayWriteInput,
  ): Promise<PlatformDrugReferenceOverlayWriteResult>;
  readOverlay(
    input: PlatformDrugReferenceOverlayReadInput,
  ): Promise<PlatformDrugReferenceOverlayReadResult>;
}
