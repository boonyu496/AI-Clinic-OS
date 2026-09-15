import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";

const scopeHeaders = {
  "x-tenant-id": "tenant-synthetic",
  "x-clinic-id": "clinic-synthetic",
};

const principal = {
  id: "doctor-synthetic",
  roleAssignments: [
    {
      role: "DOCTOR" as const,
      tenantId: "tenant-synthetic",
      clinicId: "clinic-synthetic",
      active: true,
    },
  ],
  clinicMemberships: [
    {
      tenantId: "tenant-synthetic",
      clinicId: "clinic-synthetic",
      active: true,
    },
  ],
  clinicalQualifications: [
    {
      type: "PHYSICIAN" as const,
      tenantId: "tenant-synthetic",
      clinicId: "clinic-synthetic",
      active: true,
    },
  ],
};

const candidate = {
  schemaVersion: "ai-note-draft-v1" as const,
  subjective: "Synthetic cough narrative.",
  objective: null,
  limitations: ["Synthetic-only validation."],
};

function draft(
  reviewState:
    "PENDING_REVIEW" | "ACCEPTED" | "MODIFIED" | "REJECTED" = "PENDING_REVIEW",
) {
  return {
    id: "draft-synthetic",
    aiRunId: "run-synthetic",
    tenantId: "tenant-synthetic",
    clinicId: "clinic-synthetic",
    patientId: "patient-synthetic",
    encounterId: "encounter-synthetic",
    doctorId: "doctor-synthetic",
    version: 1 as const,
    candidate,
    candidateHash: "candidate-hash",
    source: "DEEPSEEK" as const,
    reviewState,
    draftOnly: true as const,
    formalState: "blocked" as const,
    createdAt: "2026-08-21T00:00:00.000Z",
  };
}

function createApp(overrides: Record<string, unknown> = {}) {
  const clinicalGateway = {
    checkReady: vi.fn(),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-synthetic",
      patientId: "patient-synthetic",
      status: "in-progress",
      startedAt: "2026-08-21T00:00:00.000Z",
    }),
  };
  const aiDraftRepository = {
    findDraft: vi.fn().mockResolvedValue(draft()),
    findLatestPendingDraft: vi.fn().mockResolvedValue(draft()),
    reviewDraft: vi.fn().mockResolvedValue({
      draft: draft("REJECTED"),
      event: { id: "review-synthetic", action: "REJECTED" },
    }),
    recordApplication: vi.fn().mockResolvedValue({
      id: "application-synthetic",
      action: "APPLIED_TO_NOTE_DRAFT",
    }),
  };
  const noteRepository = {
    saveDraft: vi.fn().mockResolvedValue({
      id: "note-synthetic",
      encounterId: "encounter-synthetic",
      patientId: "patient-synthetic",
      status: "draft",
      reviewState: "not_submitted",
      formalState: "blocked",
      version: 1,
      authorId: "doctor-synthetic",
      provenance: {
        sourceType: "manual",
        authorId: "doctor-synthetic",
        contentHash: "note-hash",
        updatedAt: "2026-08-21T00:00:01.000Z",
      },
      subjective: "Synthetic cough narrative.",
      updatedAt: "2026-08-21T00:00:01.000Z",
    }),
  };
  const applicationService = {
    generate: vi.fn().mockResolvedValue(draft()),
    applyReviewedAiDraftToNoteDraft: vi.fn().mockResolvedValue({
      note: {
        id: "note-synthetic",
        encounterId: "encounter-synthetic",
        patientId: "patient-synthetic",
        status: "draft",
        reviewState: "not_submitted",
        formalState: "blocked",
        version: 1,
        authorId: "doctor-synthetic",
        provenance: {
          sourceType: "manual",
          authorId: "doctor-synthetic",
          contentHash: "note-hash",
          updatedAt: "2026-08-21T00:00:01.000Z",
        },
        subjective: "Doctor-confirmed synthetic cough narrative.",
        updatedAt: "2026-08-21T00:00:01.000Z",
      },
      application: {
        id: "application-synthetic",
        action: "APPLIED_TO_NOTE_DRAFT",
      },
    }),
  };
  const app = buildApp({
    clinicalGateway: clinicalGateway as never,
    principalResolver: {
      resolve: vi.fn().mockResolvedValue(principal),
    } as never,
    aiDraftRepository: aiDraftRepository as never,
    aiDraftApplicationService: applicationService as never,
    encounterNoteRepository: noteRepository as never,
    ...overrides,
  });
  return {
    app,
    clinicalGateway,
    aiDraftRepository,
    noteRepository,
    applicationService,
  };
}

afterEach(async () => {
  // Each test closes its isolated Fastify instance in a finally block.
});

describe("AI Draft routes", () => {
  it("generates a candidate without any Note Draft write", async () => {
    const { app, noteRepository, applicationService } = createApp();
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-synthetic/ai-drafts",
        headers: { ...scopeHeaders, "idempotency-key": "generate-key" },
        payload: {
          syntheticNarrative:
            "Synthetic test only: patient reports cough for two days.",
        },
      });

      expect(response.statusCode).toBe(200);
      expect(applicationService.generate).toHaveBeenCalledOnce();
      expect(noteRepository.saveDraft).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("records a doctor rejection without applying the candidate to a Note Draft", async () => {
    const { app, aiDraftRepository, noteRepository } = createApp();
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-synthetic/ai-drafts/draft-synthetic/review",
        headers: { ...scopeHeaders, "idempotency-key": "review-key" },
        payload: {
          action: "REJECTED",
          expectedDraftVersion: 1,
          reasonCode: "doctor_rejected",
        },
      });

      expect(response.statusCode).toBe(200);
      expect(aiDraftRepository.reviewDraft).toHaveBeenCalledWith(
        expect.objectContaining({ action: "REJECTED" }),
      );
      expect(noteRepository.saveDraft).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("restores only the latest pending candidate in the authorized encounter scope", async () => {
    const { app, aiDraftRepository, noteRepository } = createApp();
    try {
      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-synthetic/ai-drafts/pending",
        headers: scopeHeaders,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.draft).toMatchObject({
        id: "draft-synthetic",
        reviewState: "PENDING_REVIEW",
        draftOnly: true,
        formalState: "blocked",
      });
      expect(aiDraftRepository.findLatestPendingDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          context: {
            tenantId: "tenant-synthetic",
            clinicId: "clinic-synthetic",
          },
          encounterId: "encounter-synthetic",
          patientId: "patient-synthetic",
          actorId: "doctor-synthetic",
        }),
      );
      expect(noteRepository.saveDraft).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("restores an empty pending candidate without the generate workflow", async () => {
    const { app, aiDraftRepository } = createApp({
      aiDraftApplicationService: undefined,
    });
    try {
      aiDraftRepository.findLatestPendingDraft.mockResolvedValueOnce(null);
      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-synthetic/ai-drafts/pending",
        headers: scopeHeaders,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.draft).toBeNull();
    } finally {
      await app.close();
    }
  });

  it("returns an empty pending recovery result when this encounter has no candidate", async () => {
    const { app, aiDraftRepository, noteRepository } = createApp();
    aiDraftRepository.findLatestPendingDraft.mockResolvedValue(undefined);
    try {
      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-synthetic/ai-drafts/pending",
        headers: scopeHeaders,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.draft).toBeNull();
      expect(noteRepository.saveDraft).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("fails closed before recovery lookup when AI Draft read is not authorized", async () => {
    const authorizationService = {
      authorize: vi.fn().mockReturnValue({ outcome: "DENY" }),
    };
    const { app, aiDraftRepository } = createApp({ authorizationService });
    try {
      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-synthetic/ai-drafts/pending",
        headers: scopeHeaders,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.code).toBe("CLINICAL_ACCESS_FORBIDDEN");
      expect(aiDraftRepository.findLatestPendingDraft).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("applies only through the configured atomic application service", async () => {
    const { app, aiDraftRepository, noteRepository, applicationService } =
      createApp();
    aiDraftRepository.findDraft.mockResolvedValue(draft("MODIFIED"));
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-synthetic/ai-drafts/draft-synthetic/apply-to-note-draft",
        headers: { ...scopeHeaders, "idempotency-key": "apply-key" },
        payload: {
          expectedDraftVersion: 1,
          note: { subjective: "Doctor-confirmed synthetic cough narrative." },
        },
      });

      expect(response.statusCode).toBe(200);
      expect(
        applicationService.applyReviewedAiDraftToNoteDraft,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          note: { subjective: "Doctor-confirmed synthetic cough narrative." },
          expectedDraftVersion: 1,
        }),
      );
      expect(noteRepository.saveDraft).not.toHaveBeenCalled();
      expect(aiDraftRepository.recordApplication).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
