import { describe, expect, it, vi } from "vitest";
import { InMemoryProviderSecretCustody } from "../adapters/construction/in-memory-provider-secret-custody.js";
import { serializeProviderCredentialPayload } from "../domain/scribe-runtime-policy.js";
import { CustodiedStructuredAiProvider } from "./custodied-structured-ai-provider.js";

const scope = { tenantId: "tenant-local", clinicId: "clinic-local" };
const wrappingKeyHex = "c".repeat(64);

describe("CustodiedStructuredAiProvider", () => {
  it("builds a structured draft provider from the assigned clinic LLM secret", async () => {
    const custody = new InMemoryProviderSecretCustody();
    await custody.putPlatformSecret({
      ...scope,
      kind: "LLM_NOTE_DRAFT",
      vendor: "DEEPSEEK",
      displayName: "DeepSeek",
      payload: serializeProviderCredentialPayload({
        vendor: "DEEPSEEK",
        apiKey: "synthetic-custodied-llm-key",
        endpoint: "https://api.deepseek.com/v1",
        model: "DeepSeek-V4-Pro",
      }),
      actorId: "platform-admin",
      correlationId: "ai-provider-test",
      wrappingKeyHex,
      assignClinicId: scope.clinicId,
    });
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  schemaVersion: "ai-note-draft-v1",
                  subjective: "Reports cough for two days.",
                  objective: null,
                  limitations: ["Synthetic-only validation."],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const resolver = new CustodiedStructuredAiProvider({
      custody,
      wrappingKeyHex,
      timeoutMs: 5_000,
      fetchImplementation,
    });

    const resolved = await resolver.resolve({
      context: scope,
      actorId: "doctor-synthetic",
      correlationId: "corr-ai-provider",
    });
    const generated = await resolved.provider.generateStructuredDraft({
      runId: "run-synthetic",
      syntheticNarrative:
        "Synthetic test only: patient reports cough for two days.",
      model: resolved.model,
      promptVersion: "ai-note-structuring-v1",
      correlationId: "corr-ai-provider",
    });

    expect(resolved.model).toBe("DeepSeek-V4-Pro");
    expect(generated.candidate.subjective).toBe("Reports cough for two days.");
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toBe(
      "https://api.deepseek.com/v1/chat/completions",
    );
  });
});
