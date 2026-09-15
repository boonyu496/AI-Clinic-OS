import { describe, expect, it, vi } from "vitest";
import { AiDraftApplicationService } from "./ai-draft-application-service.js";
import { AiProviderFailure } from "../ports/ai-provider.js";
import { ProviderCredentialUnavailableError } from "../ports/provider-secret-custody.js";

const context = { tenantId: "tenant-synthetic", clinicId: "clinic-synthetic" };
const candidate = {
  schemaVersion: "ai-note-draft-v1" as const,
  subjective: "Synthetic cough narrative.",
  objective: null,
  limitations: ["Synthetic-only validation."],
};

function command() {
  return {
    context,
    encounterId: "encounter-synthetic",
    patientId: "patient-synthetic",
    doctorId: "doctor-synthetic",
    idempotencyKey: "key-synthetic",
    correlationId: "corr-synthetic",
    input: {
      syntheticNarrative:
        "Synthetic test only: patient reports cough for two days.",
    },
  };
}

function pendingRun() {
  return {
    id: "run-synthetic",
    tenantId: context.tenantId,
    clinicId: context.clinicId,
    patientId: "patient-synthetic",
    encounterId: "encounter-synthetic",
    doctorId: "doctor-synthetic",
    provider: "deepseek" as const,
    model: "deepseek-chat",
    promptVersion: "ai-note-structuring-v1" as const,
    requestHash: "request-hash",
    status: "PENDING" as const,
    correlationId: "corr-synthetic",
    createdAt: "2026-08-21T00:00:00.000Z",
  };
}

describe("AiDraftApplicationService", () => {
  it("creates an AI Draft through the provider and never depends on a Note Draft writer", async () => {
    const repository = {
      createRun: vi.fn().mockResolvedValue(pendingRun()),
      completeRunAndCreateDraft: vi.fn().mockResolvedValue({
        id: "draft-synthetic",
        aiRunId: "run-synthetic",
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        patientId: "patient-synthetic",
        encounterId: "encounter-synthetic",
        doctorId: "doctor-synthetic",
        version: 1 as const,
        candidate,
        candidateHash: "candidate-hash",
        source: "DEEPSEEK" as const,
        reviewState: "PENDING_REVIEW" as const,
        draftOnly: true as const,
        formalState: "blocked" as const,
        createdAt: "2026-08-21T00:00:01.000Z",
      }),
      failRun: vi.fn(),
      findDraftByRun: vi.fn(),
    };
    const provider = {
      generateStructuredDraft: vi.fn().mockResolvedValue({
        candidate,
        responseHashMaterial: "provider-response",
        latencyMs: 12,
      }),
    };
    const service = new AiDraftApplicationService({
      provider,
      repository: repository as never,
      model: "deepseek-chat",
    });

    const draft = await service.generate(command());

    expect(draft.draftOnly).toBe(true);
    expect(draft.formalState).toBe("blocked");
    expect(provider.generateStructuredDraft).toHaveBeenCalledOnce();
    expect(repository.completeRunAndCreateDraft).toHaveBeenCalledOnce();
    expect(repository.failRun).not.toHaveBeenCalled();
  });

  it.each([
    ["PROVIDER_UNAVAILABLE", 503, "FAILED"],
    ["TIMEOUT", 504, "TIMEOUT"],
    ["RATE_LIMITED", 429, "RATE_LIMITED"],
    ["INVALID_OUTPUT", 422, "INVALID_OUTPUT"],
  ] as const)(
    "records %s without creating an AI Draft",
    async (code, statusCode, expectedRunStatus) => {
      const repository = {
        createRun: vi.fn().mockResolvedValue(pendingRun()),
        completeRunAndCreateDraft: vi.fn(),
        failRun: vi.fn().mockResolvedValue(undefined),
        findDraftByRun: vi.fn(),
      };
      const service = new AiDraftApplicationService({
        provider: {
          generateStructuredDraft: vi
            .fn()
            .mockRejectedValue(
              new AiProviderFailure(code, code !== "INVALID_OUTPUT"),
            ),
        },
        repository: repository as never,
        model: "deepseek-chat",
      });

      await expect(service.generate(command())).rejects.toMatchObject({
        statusCode,
      });
      expect(repository.completeRunAndCreateDraft).not.toHaveBeenCalled();
      expect(repository.failRun).toHaveBeenCalledWith(
        expect.objectContaining({ status: expectedRunStatus, errorCode: code }),
      );
    },
  );

  it("does not create a run when the clinic LLM assignment is missing", async () => {
    const repository = {
      createRun: vi.fn(),
      completeRunAndCreateDraft: vi.fn(),
      failRun: vi.fn(),
      findDraftByRun: vi.fn(),
    };
    const service = new AiDraftApplicationService({
      repository: repository as never,
      resolveProvider: async () => {
        throw new ProviderCredentialUnavailableError(
          "PROVIDER_CREDENTIAL_NOT_ASSIGNED",
        );
      },
    });

    await expect(service.generate(command())).rejects.toMatchObject({
      statusCode: 503,
      code: "AI_PROVIDER_UNCONFIGURED",
    });
    expect(repository.createRun).not.toHaveBeenCalled();
  });
});
