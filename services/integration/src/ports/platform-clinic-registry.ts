import type {
  PlatformClinicRecord,
  PlatformClinicTransition,
} from "../domain/platform-clinic-lifecycle.js";

export class PlatformClinicRegistryConflictError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "PlatformClinicRegistryConflictError";
  }
}

export class PlatformClinicRegistryAuditWriteError extends Error {
  constructor() {
    super("Platform clinic registry audit write failed.");
    this.name = "PlatformClinicRegistryAuditWriteError";
  }
}

export interface PlatformClinicActorInput {
  actorId: string;
  correlationId: string;
}

export interface PlatformClinicRegistry {
  list(input: PlatformClinicActorInput): Promise<PlatformClinicRecord[]>;
  find(input: {
    tenantId: string;
    clinicId: string;
  }): Promise<PlatformClinicRecord | undefined>;
  createTenantWithPrimaryClinic(
    input: PlatformClinicActorInput & {
      tenantId: string;
      clinicId: string;
      tenantDisplayName: string;
      clinicDisplayName: string;
      timezone: string;
      idempotencyKey: string;
    },
  ): Promise<{ clinic: PlatformClinicRecord; replayed: boolean }>;
  bindExternalSystems(
    input: PlatformClinicActorInput & {
      tenantId: string;
      clinicId: string;
      medplumOrganizationRef: string;
      erpCompanyRef: string;
      expectedVersion: number;
    },
  ): Promise<PlatformClinicRecord>;
  verifyExternalBindings(
    input: PlatformClinicActorInput & {
      tenantId: string;
      clinicId: string;
      expectedVersion: number;
      verificationNote: string;
    },
  ): Promise<PlatformClinicRecord>;
  transition(
    input: PlatformClinicActorInput & {
      tenantId: string;
      clinicId: string;
      transition: PlatformClinicTransition;
      expectedVersion: number;
      reason: string;
    },
  ): Promise<PlatformClinicRecord>;
}
