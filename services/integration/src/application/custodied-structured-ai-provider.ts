import { DeepSeekProviderAdapter } from "../adapters/deepseek/deepseek-provider-adapter.js";
import type { ProviderEndpointPolicy } from "../adapters/provider/provider-outbound-policy.js";
import type { RequestContext } from "../domain/patient.js";
import { isProviderEndpointAllowed } from "../domain/scribe-runtime-policy.js";
import type { AiProvider } from "../ports/ai-provider.js";
import {
  ProviderCredentialUnavailableError,
  type ProviderSecretCustody,
} from "../ports/provider-secret-custody.js";

export interface ResolvedStructuredAiProvider {
  provider: AiProvider;
  model: string;
}

export class CustodiedStructuredAiProvider {
  constructor(
    private readonly dependencies: {
      custody: ProviderSecretCustody;
      wrappingKeyHex: string;
      timeoutMs: number;
      endpointPolicy?: ProviderEndpointPolicy;
      fetchImplementation?: typeof fetch;
    },
  ) {}

  async resolve(input: {
    context: RequestContext;
    actorId: string;
    correlationId: string;
  }): Promise<ResolvedStructuredAiProvider> {
    const credential =
      await this.dependencies.custody.resolveAssignedCredential({
        ...input.context,
        kind: "LLM_NOTE_DRAFT",
        wrappingKeyHex: this.dependencies.wrappingKeyHex,
        actorId: input.actorId,
        correlationId: input.correlationId,
      });
    if (credential.payload.vendor === "IFLYTEK") {
      throw new ProviderCredentialUnavailableError(
        "PROVIDER_CREDENTIAL_NOT_ASSIGNED",
      );
    }
    if (
      !isProviderEndpointAllowed(
        credential.payload.endpoint,
        this.dependencies.endpointPolicy,
      )
    ) {
      throw new ProviderCredentialUnavailableError(
        "PROVIDER_ENDPOINT_FORBIDDEN",
      );
    }
    return {
      provider: new DeepSeekProviderAdapter({
        apiKey: credential.payload.apiKey,
        baseUrl: credential.payload.endpoint,
        timeoutMs: this.dependencies.timeoutMs,
        ...(this.dependencies.fetchImplementation
          ? { fetchImplementation: this.dependencies.fetchImplementation }
          : {}),
      }),
      model:
        credential.payload.model ??
        (credential.payload.vendor === "DEEPSEEK"
          ? "deepseek-chat"
          : "gpt-compatible"),
    };
  }
}
