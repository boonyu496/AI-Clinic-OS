import { describe, expect, it, vi } from "vitest";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { InMemoryProviderSecretCustody } from "../adapters/construction/in-memory-provider-secret-custody.js";
import { serializeProviderCredentialPayload } from "../domain/scribe-runtime-policy.js";
import { CustodiedClinicalScribeProviderRuntime } from "./clinical-scribe-provider-runtime.js";

const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const wrappingKeyHex = "a".repeat(64);

describe("CustodiedClinicalScribeProviderRuntime", () => {
  it("resolves assigned credentials only inside the runtime", async () => {
    const custody = new InMemoryProviderSecretCustody();
    await custody.putPlatformSecret({
      ...scope,
      kind: "LLM_NOTE_DRAFT",
      vendor: "DEEPSEEK",
      displayName: "DeepSeek",
      payload: serializeProviderCredentialPayload({
        vendor: "DEEPSEEK",
        apiKey: "synthetic-runtime-key",
        endpoint: "https://api.deepseek.com/v1",
        model: "deepseek-chat",
      }),
      actorId: "platform-admin",
      correlationId: "runtime-test",
      wrappingKeyHex,
      assignClinicId: scope.clinicId,
    });
    const fetchImplementation = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  chiefComplaint: "咳嗽",
                  exam: null,
                  limitations: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const runtime = new CustodiedClinicalScribeProviderRuntime({
      custody,
      wrappingKeyHex,
      audioStorage: new InMemoryEncryptedClinicalScribeStorage(),
      fetchImplementation,
    });
    const generator = await runtime.resolveNoteDraft({
      context: scope,
      actorId: "doctor-a",
      correlationId: "runtime-test",
    });
    const result = await generator.generate({
      ...scope,
      encounterId: "encounter-a",
      transcriptId: "transcript-a",
      correlationId: "runtime-test",
      spans: [
        {
          id: "span-a",
          speaker: "PATIENT",
          text: "咳嗽",
          uncertainty: "NONE",
        },
      ],
    });
    expect(result.formalState).toBe("DRAFT_AI_GENERATED");
    expect(JSON.stringify(result)).not.toContain("synthetic-runtime-key");
  });

  it("fails closed when a clinic has no assignment", async () => {
    const runtime = new CustodiedClinicalScribeProviderRuntime({
      custody: new InMemoryProviderSecretCustody(),
      wrappingKeyHex,
      audioStorage: new InMemoryEncryptedClinicalScribeStorage(),
    });
    await expect(
      runtime.resolveNoteDraft({
        context: scope,
        actorId: "doctor-a",
        correlationId: "runtime-test",
      }),
    ).rejects.toMatchObject({
      code: "NOTE_DRAFT_RUNTIME_UNAVAILABLE",
      statusCode: 503,
    });
  });
});
