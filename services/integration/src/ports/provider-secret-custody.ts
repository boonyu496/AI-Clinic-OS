import type { ProviderSecretKind } from "../domain/scribe-runtime-policy.js";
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

export interface ProviderSecretStatus {
  asrConfigured: boolean;
  llmConfigured: boolean;
}

export interface PutProviderSecretInput extends IdentityScope {
  kind: ProviderSecretKind;
  secret: string;
  actorId: string;
  correlationId: string;
  wrappingKeyHex: string;
}

export interface PutProviderSecretResult {
  kind: ProviderSecretKind;
  configured: true;
  version: number;
}

export interface ProviderSecretCustody {
  getStatus(scope: IdentityScope): Promise<ProviderSecretStatus>;
  hasConfiguredSecret(
    scope: IdentityScope,
    kind: ProviderSecretKind,
  ): Promise<boolean>;
  putSecret(input: PutProviderSecretInput): Promise<PutProviderSecretResult>;
}
