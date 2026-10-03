import {
  openProviderSecret,
  parseProviderCredentialPayload,
  sealProviderSecret,
  type ProviderCredentialPayload,
  type ProviderSecretKind,
  type ProviderVendor,
  type SealedProviderSecret,
} from "../../domain/scribe-runtime-policy.js";
import type {
  AssignClinicCapabilityInput,
  ClinicCapabilityStatusView,
  PlatformClinicDirectoryEntry,
  ProviderSecretCustody,
  ProviderSecretStatus,
  PutPlatformProviderSecretInput,
  PutProviderSecretResult,
} from "../../ports/provider-secret-custody.js";
import {
  ProviderSecretAuditWriteError,
  ProviderSecretConflictError,
  ProviderCredentialUnavailableError,
} from "../../ports/provider-secret-custody.js";

interface StoredPlatformSecret {
  version: number;
  displayName: string;
  status: "ACTIVE" | "DISABLED";
  updatedAt: string;
  vendor?: ProviderVendor;
  sealed?: SealedProviderSecret;
}

interface StoredAssignment {
  status: "AVAILABLE" | "DISABLED";
}

/**
 * Test-only custody. Credential JSON is sealed then discarded; this adapter
 * never returns secret material.
 */
export class InMemoryProviderSecretCustody implements ProviderSecretCustody {
  readonly platformSecrets = new Map<string, StoredPlatformSecret>();
  readonly assignments = new Map<string, StoredAssignment>();
  readonly directoryViews: string[] = [];
  failNextAudit = false;

  private platformKey(tenantId: string, kind: string): string {
    return `${tenantId}\u0000${kind}`;
  }

  private assignmentKey(
    tenantId: string,
    clinicId: string,
    kind: string,
  ): string {
    return `${tenantId}\u0000${clinicId}\u0000${kind}`;
  }

  seedConfigured(
    scope: { tenantId: string; clinicId: string },
    kind: ProviderSecretKind = "ASR_TRANSCRIPTION",
  ): void {
    this.platformSecrets.set(this.platformKey(scope.tenantId, kind), {
      version: 1,
      displayName:
        kind === "ASR_TRANSCRIPTION" ? "科大讯飞 录音文件转写" : "DeepSeek",
      status: "ACTIVE",
      updatedAt: "2026-09-13T15:00:00.000Z",
    });
    this.assignments.set(
      this.assignmentKey(scope.tenantId, scope.clinicId, kind),
      { status: "AVAILABLE" },
    );
  }

  async getStatus(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ProviderSecretStatus> {
    const asr = this.viewFor(scope, "ASR_TRANSCRIPTION");
    const llm = this.viewFor(scope, "LLM_NOTE_DRAFT");
    return {
      asrConfigured: asr.state === "AVAILABLE",
      llmConfigured: llm.state === "AVAILABLE",
      asr,
      llm,
    };
  }

  async hasConfiguredSecret(
    scope: { tenantId: string; clinicId: string },
    kind: ProviderSecretKind,
  ): Promise<boolean> {
    return this.viewFor(scope, kind).state === "AVAILABLE";
  }

  async resolveAssignedCredential(input: {
    tenantId: string;
    clinicId: string;
    kind: ProviderSecretKind;
    wrappingKeyHex: string;
    actorId: string;
    correlationId: string;
  }) {
    const platform = this.platformSecrets.get(
      this.platformKey(input.tenantId, input.kind),
    );
    const assignment = this.assignments.get(
      this.assignmentKey(input.tenantId, input.clinicId, input.kind),
    );
    if (
      !platform?.sealed ||
      !platform.vendor ||
      platform.status !== "ACTIVE" ||
      assignment?.status !== "AVAILABLE"
    ) {
      throw new ProviderCredentialUnavailableError(
        "PROVIDER_CREDENTIAL_NOT_ASSIGNED",
      );
    }
    let payload: ProviderCredentialPayload | undefined;
    try {
      payload = parseProviderCredentialPayload(
        openProviderSecret(platform.sealed, input.wrappingKeyHex, {
          tenantId: input.tenantId,
          kind: input.kind,
          vendor: platform.vendor,
          version: platform.version,
          encryptionContextVersion: 1,
        }),
      );
      if (!payload || payload.vendor !== platform.vendor) {
        throw new Error("Provider credential payload mismatch");
      }
    } catch {
      throw new ProviderCredentialUnavailableError(
        "PROVIDER_CREDENTIAL_UNSEAL_FAILED",
      );
    }
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new ProviderSecretAuditWriteError();
    }
    return {
      kind: input.kind,
      vendor: platform.vendor,
      version: platform.version,
      payload,
    };
  }

  async putPlatformSecret(
    input: PutPlatformProviderSecretInput,
  ): Promise<PutProviderSecretResult> {
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new ProviderSecretAuditWriteError();
    }
    const mapKey = this.platformKey(input.tenantId, input.kind);
    const version = (this.platformSecrets.get(mapKey)?.version ?? 0) + 1;
    const sealed = sealProviderSecret(input.payload, input.wrappingKeyHex, {
      tenantId: input.tenantId,
      kind: input.kind,
      vendor: input.vendor,
      version,
      encryptionContextVersion: 1,
    });
    this.platformSecrets.set(mapKey, {
      version,
      displayName: input.displayName,
      status: "ACTIVE",
      updatedAt: "2026-09-13T15:20:00.000Z",
      vendor: input.vendor,
      sealed,
    });
    let assigned = false;
    if (input.assignClinicId) {
      this.assignments.set(
        this.assignmentKey(input.tenantId, input.assignClinicId, input.kind),
        { status: "AVAILABLE" },
      );
      assigned = true;
    }
    return { kind: input.kind, configured: true, version, assigned };
  }

  async assignClinicCapability(
    input: AssignClinicCapabilityInput,
  ): Promise<ClinicCapabilityStatusView> {
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new ProviderSecretAuditWriteError();
    }
    const platform = this.platformSecrets.get(
      this.platformKey(input.tenantId, input.kind),
    );
    if (!platform || platform.status !== "ACTIVE") {
      throw new ProviderSecretConflictError("PLATFORM_SECRET_NOT_CONFIGURED");
    }
    this.assignments.set(
      this.assignmentKey(input.tenantId, input.clinicId, input.kind),
      { status: "AVAILABLE" },
    );
    return this.viewFor(input, input.kind);
  }

  async setClinicCapabilityEnabled(
    input: AssignClinicCapabilityInput & { enabled: boolean },
  ): Promise<ClinicCapabilityStatusView> {
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new ProviderSecretAuditWriteError();
    }
    const key = this.assignmentKey(input.tenantId, input.clinicId, input.kind);
    if (!this.assignments.has(key)) {
      throw new ProviderSecretConflictError("CLINIC_CAPABILITY_NOT_ASSIGNED");
    }
    this.assignments.set(key, {
      status: input.enabled ? "AVAILABLE" : "DISABLED",
    });
    return this.viewFor(input, input.kind);
  }

  async listPlatformClinics(input: {
    tenantId: string;
    clinicIds: readonly string[];
    actorId: string;
    correlationId: string;
  }): Promise<PlatformClinicDirectoryEntry[]> {
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new ProviderSecretAuditWriteError();
    }
    this.directoryViews.push(input.correlationId);
    return input.clinicIds.map((clinicId) => {
      const scope = { tenantId: input.tenantId, clinicId };
      return {
        tenantId: input.tenantId,
        clinicId,
        asr: this.viewFor(scope, "ASR_TRANSCRIPTION"),
        llm: this.viewFor(scope, "LLM_NOTE_DRAFT"),
      };
    });
  }

  private viewFor(
    scope: { tenantId: string; clinicId: string },
    kind: ProviderSecretKind,
  ): ClinicCapabilityStatusView {
    const platform = this.platformSecrets.get(
      this.platformKey(scope.tenantId, kind),
    );
    const assignment = this.assignments.get(
      this.assignmentKey(scope.tenantId, scope.clinicId, kind),
    );
    if (!assignment) {
      return {
        kind,
        state: "UNAVAILABLE",
        vendorDisplayName: null,
        version: null,
        updatedAt: null,
      };
    }
    if (assignment.status === "DISABLED" || platform?.status !== "ACTIVE") {
      return {
        kind,
        state: "DISABLED",
        vendorDisplayName: platform?.displayName ?? null,
        version: platform?.version ?? null,
        updatedAt: platform?.updatedAt ?? null,
      };
    }
    return {
      kind,
      state: "AVAILABLE",
      vendorDisplayName: platform.displayName,
      version: platform.version,
      updatedAt: platform.updatedAt,
    };
  }
}
