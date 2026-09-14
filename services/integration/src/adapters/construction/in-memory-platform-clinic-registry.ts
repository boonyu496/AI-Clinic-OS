import {
  nextPlatformClinicStatus,
  type PlatformClinicRecord,
} from "../../domain/platform-clinic-lifecycle.js";
import {
  PlatformClinicRegistryAuditWriteError,
  PlatformClinicRegistryConflictError,
  type PlatformClinicRegistry,
} from "../../ports/platform-clinic-registry.js";

export class InMemoryPlatformClinicRegistry implements PlatformClinicRegistry {
  readonly clinics = new Map<string, PlatformClinicRecord>();
  readonly idempotency = new Map<string, string>();
  readonly auditEvents: string[] = [];
  failNextAudit = false;

  private key(tenantId: string, clinicId: string): string {
    return `${tenantId}\u0000${clinicId}`;
  }

  private audit(event: string): void {
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new PlatformClinicRegistryAuditWriteError();
    }
    this.auditEvents.push(event);
  }

  async list(): Promise<PlatformClinicRecord[]> {
    return [...this.clinics.values()].sort((left, right) =>
      left.clinicDisplayName.localeCompare(right.clinicDisplayName, "zh-CN"),
    );
  }

  async find(input: {
    tenantId: string;
    clinicId: string;
  }): Promise<PlatformClinicRecord | undefined> {
    return this.clinics.get(this.key(input.tenantId, input.clinicId));
  }

  async createTenantWithPrimaryClinic(input: {
    tenantId: string;
    clinicId: string;
    tenantDisplayName: string;
    clinicDisplayName: string;
    timezone: string;
    idempotencyKey: string;
    actorId: string;
    correlationId: string;
  }): Promise<{ clinic: PlatformClinicRecord; replayed: boolean }> {
    const replayKey = `${input.actorId}\u0000${input.idempotencyKey}`;
    const priorKey = this.idempotency.get(replayKey);
    if (priorKey) {
      const prior = this.clinics.get(priorKey);
      if (!prior) throw new Error("Provisioning replay target missing");
      return { clinic: prior, replayed: true };
    }
    const key = this.key(input.tenantId, input.clinicId);
    if (this.clinics.has(key)) {
      throw new PlatformClinicRegistryConflictError(
        "PLATFORM_CLINIC_ALREADY_EXISTS",
      );
    }
    this.audit("TENANT_PRIMARY_CLINIC_CREATED");
    const now = new Date().toISOString();
    const clinic: PlatformClinicRecord = {
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      tenantDisplayName: input.tenantDisplayName,
      clinicDisplayName: input.clinicDisplayName,
      timezone: input.timezone,
      status: "PENDING_CONFIGURATION",
      statusVersion: 1,
      binding: {
        medplumOrganizationRef: null,
        erpCompanyRef: null,
        verifiedAt: null,
        provenance: "PLATFORM_MANAGED_UNVERIFIED",
      },
      suspensionReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.clinics.set(key, clinic);
    this.idempotency.set(replayKey, key);
    return { clinic, replayed: false };
  }

  async bindExternalSystems(input: {
    tenantId: string;
    clinicId: string;
    medplumOrganizationRef: string;
    erpCompanyRef: string;
    expectedVersion: number;
  }): Promise<PlatformClinicRecord> {
    const current = this.requireCurrent(input);
    if (current.status !== "PENDING_CONFIGURATION") {
      throw new PlatformClinicRegistryConflictError(
        "CLINIC_BINDING_STATE_INVALID",
      );
    }
    this.assertVersion(current, input.expectedVersion);
    this.audit("CLINIC_EXTERNAL_BINDINGS_RECORDED");
    return this.replace(current, {
      binding: {
        medplumOrganizationRef: input.medplumOrganizationRef,
        erpCompanyRef: input.erpCompanyRef,
        verifiedAt: null,
        provenance: "PLATFORM_MANAGED_UNVERIFIED",
      },
    });
  }

  async verifyExternalBindings(input: {
    tenantId: string;
    clinicId: string;
    expectedVersion: number;
    verificationNote: string;
  }): Promise<PlatformClinicRecord> {
    const current = this.requireCurrent(input);
    this.assertVersion(current, input.expectedVersion);
    if (
      current.status !== "PENDING_CONFIGURATION" ||
      !current.binding.medplumOrganizationRef ||
      !current.binding.erpCompanyRef
    ) {
      throw new PlatformClinicRegistryConflictError(
        "CLINIC_EXTERNAL_BINDINGS_INCOMPLETE",
      );
    }
    this.audit("CLINIC_EXTERNAL_BINDINGS_VERIFIED");
    return this.replace(current, {
      binding: {
        ...current.binding,
        verifiedAt: new Date().toISOString(),
        provenance: "PLATFORM_VERIFIED",
      },
    });
  }

  async transition(input: {
    tenantId: string;
    clinicId: string;
    transition: "ACTIVATE" | "SUSPEND" | "RESTORE";
    expectedVersion: number;
    reason: string;
  }): Promise<PlatformClinicRecord> {
    const current = this.requireCurrent(input);
    this.assertVersion(current, input.expectedVersion);
    let status;
    try {
      status = nextPlatformClinicStatus(
        current.status,
        input.transition,
        current.binding,
      );
    } catch (error) {
      throw new PlatformClinicRegistryConflictError(
        error instanceof Error
          ? error.message
          : "CLINIC_LIFECYCLE_TRANSITION_INVALID",
      );
    }
    this.audit(`CLINIC_${input.transition}`);
    return this.replace(current, {
      status,
      suspensionReason: input.transition === "SUSPEND" ? input.reason : null,
    });
  }

  private requireCurrent(input: {
    tenantId: string;
    clinicId: string;
  }): PlatformClinicRecord {
    const current = this.clinics.get(this.key(input.tenantId, input.clinicId));
    if (!current) {
      throw new PlatformClinicRegistryConflictError(
        "PLATFORM_CLINIC_NOT_FOUND",
      );
    }
    return current;
  }

  private assertVersion(
    current: PlatformClinicRecord,
    expectedVersion: number,
  ): void {
    if (current.statusVersion !== expectedVersion) {
      throw new PlatformClinicRegistryConflictError(
        "PLATFORM_CLINIC_VERSION_CONFLICT",
      );
    }
  }

  private replace(
    current: PlatformClinicRecord,
    patch: Partial<PlatformClinicRecord>,
  ): PlatformClinicRecord {
    const next = {
      ...current,
      ...patch,
      statusVersion: current.statusVersion + 1,
      updatedAt: new Date().toISOString(),
    };
    this.clinics.set(this.key(current.tenantId, current.clinicId), next);
    return next;
  }
}
