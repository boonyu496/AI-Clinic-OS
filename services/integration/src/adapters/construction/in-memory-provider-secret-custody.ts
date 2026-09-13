import {
  evaluateProviderSecretSubmission,
  sealProviderSecret,
  type ProviderSecretKind,
} from "../../domain/scribe-runtime-policy.js";
import type {
  ProviderSecretCustody,
  ProviderSecretStatus,
  PutProviderSecretInput,
  PutProviderSecretResult,
} from "../../ports/provider-secret-custody.js";
import {
  ProviderSecretAuditWriteError,
  ProviderSecretConflictError,
} from "../../ports/provider-secret-custody.js";

interface StoredSecret {
  version: number;
  configured: true;
}

/**
 * Test-only custody. Plaintext is discarded after the domain accepts the
 * submission; this adapter never returns secret material.
 */
export class InMemoryProviderSecretCustody implements ProviderSecretCustody {
  readonly secrets = new Map<string, StoredSecret>();
  failNextAudit = false;

  private key(tenantId: string, clinicId: string, kind: string): string {
    return `${tenantId}\u0000${clinicId}\u0000${kind}`;
  }

  seedConfigured(
    scope: { tenantId: string; clinicId: string },
    kind: ProviderSecretKind = "ASR_TRANSCRIPTION",
  ): void {
    this.secrets.set(this.key(scope.tenantId, scope.clinicId, kind), {
      version: 1,
      configured: true,
    });
  }

  async getStatus(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ProviderSecretStatus> {
    return {
      asrConfigured: await this.hasConfiguredSecret(scope, "ASR_TRANSCRIPTION"),
      llmConfigured: await this.hasConfiguredSecret(scope, "LLM_NOTE_DRAFT"),
    };
  }

  async hasConfiguredSecret(
    scope: { tenantId: string; clinicId: string },
    kind: ProviderSecretKind,
  ): Promise<boolean> {
    return this.secrets.has(this.key(scope.tenantId, scope.clinicId, kind));
  }

  async putSecret(
    input: PutProviderSecretInput,
  ): Promise<PutProviderSecretResult> {
    const evaluation = evaluateProviderSecretSubmission({
      kind: input.kind,
      secret: input.secret,
      processingRegion: "CN",
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new ProviderSecretConflictError(evaluation.reason);
    }
    sealProviderSecret(input.secret, input.wrappingKeyHex);
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new ProviderSecretAuditWriteError();
    }
    const mapKey = this.key(input.tenantId, input.clinicId, evaluation.kind);
    const version = (this.secrets.get(mapKey)?.version ?? 0) + 1;
    this.secrets.set(mapKey, { version, configured: true });
    return { kind: evaluation.kind, configured: true, version };
  }
}
