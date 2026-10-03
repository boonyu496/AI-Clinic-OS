import type {
  ProviderCredentialPayload,
  ProviderSecretKind,
  ProviderVendor,
} from "../domain/scribe-runtime-policy.js";
import type { IdentityScope } from "../domain/identity-domain.js";

export class ProviderSecretAuditWriteError extends Error {
  constructor() {
    super("Provider secret audit write failed.");
    this.name = "ProviderSecretAuditWriteError";
  }
}

export class ProviderSecretConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderSecretConflictError";
  }
}

export class ProviderCredentialUnavailableError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "ProviderCredentialUnavailableError";
  }
}

export type ClinicCapabilityState =
  "AVAILABLE" | "UNAVAILABLE" | "DEGRADED" | "DISABLED";

export interface ClinicCapabilityStatusView {
  kind: ProviderSecretKind;
  state: ClinicCapabilityState;
  vendorDisplayName: string | null;
  version: number | null;
  updatedAt: string | null;
}

export interface ProviderSecretStatus {
  asrConfigured: boolean;
  llmConfigured: boolean;
  asr: ClinicCapabilityStatusView;
  llm: ClinicCapabilityStatusView;
}

export interface PutPlatformProviderSecretInput {
  tenantId: string;
  clinicId: string;
  kind: ProviderSecretKind;
  vendor: ProviderVendor;
  displayName: string;
  payload: string;
  actorId: string;
  correlationId: string;
  wrappingKeyHex: string;
  assignClinicId?: string;
}

export interface AssignClinicCapabilityInput extends IdentityScope {
  kind: ProviderSecretKind;
  actorId: string;
  correlationId: string;
}

export interface PutProviderSecretResult {
  kind: ProviderSecretKind;
  configured: true;
  version: number;
  assigned: boolean;
}

export interface ResolvedProviderCredential {
  kind: ProviderSecretKind;
  vendor: ProviderVendor;
  version: number;
  payload: ProviderCredentialPayload;
}

export interface PlatformClinicDirectoryEntry {
  tenantId: string;
  clinicId: string;
  asr: ClinicCapabilityStatusView;
  llm: ClinicCapabilityStatusView;
}

export interface ProviderSecretCustody {
  getStatus(scope: IdentityScope): Promise<ProviderSecretStatus>;
  hasConfiguredSecret(
    scope: IdentityScope,
    kind: ProviderSecretKind,
  ): Promise<boolean>;
  resolveAssignedCredential(input: {
    tenantId: string;
    clinicId: string;
    kind: ProviderSecretKind;
    wrappingKeyHex: string;
    actorId: string;
    correlationId: string;
  }): Promise<ResolvedProviderCredential>;
  putPlatformSecret(
    input: PutPlatformProviderSecretInput,
  ): Promise<PutProviderSecretResult>;
  assignClinicCapability(
    input: AssignClinicCapabilityInput,
  ): Promise<ClinicCapabilityStatusView>;
  setClinicCapabilityEnabled(
    input: AssignClinicCapabilityInput & { enabled: boolean },
  ): Promise<ClinicCapabilityStatusView>;
  listPlatformClinics(input: {
    tenantId: string;
    clinicIds: readonly string[];
    actorId: string;
    correlationId: string;
  }): Promise<PlatformClinicDirectoryEntry[]>;
}
