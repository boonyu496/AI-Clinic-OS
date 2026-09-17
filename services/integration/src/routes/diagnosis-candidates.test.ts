import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryDiagnosisCodeCandidateRunRepository } from "../adapters/construction/in-memory-diagnosis-code-candidate-run-repository.js";
import { InMemoryDiagnosisCodeCatalogRepository } from "../adapters/construction/in-memory-diagnosis-code-catalog-repository.js";
import { DiagnosisCodeCandidateApplication } from "../application/diagnosis-code-candidate-application.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "dx-cand-1",
  "Idempotency-Key": "dx-cand-key-0001",
};

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
}

function resolverFor(principal: AuthenticatedPrincipal): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function createApp(input?: {
  principal?: AuthenticatedPrincipal;
  generatorPayload?: unknown;
}) {
  const catalog = new InMemoryDiagnosisCodeCatalogRepository();
  catalog.seedActive([
    { code: "J06.900", display: "急性上呼吸道感染" },
    { code: "J03.900", display: "急性扁桃体炎" },
  ]);
  const runs = new InMemoryDiagnosisCodeCandidateRunRepository();
  const application = new DiagnosisCodeCandidateApplication({
    catalog,
    runs,
    generator: {
      generate: vi.fn().mockResolvedValue({
        provider: "DEEPSEEK",
        model: "deepseek-chat",
        promptVersion: "diagnosis-code-candidate-v1",
        payload: input?.generatorPayload ?? {
          impressions: [
            {
              name: "急性上呼吸道感染",
              evidenceQuote: "咳嗽3天",
              field: "subjective",
            },
          ],
        },
      }),
    },
    clinicalGateway: {
      getEncounter: vi.fn().mockResolvedValue({
        id: "encounter-1",
        patientId: "patient-1",
        status: "in-progress",
        startedAt: "2026-09-16T00:00:00.000Z",
      }),
    } as never,
  });
  const app = buildApp({
    diagnosisCodeCandidateApplication: application,
    principalResolver: resolverFor(input?.principal ?? doctorPrincipal()),
    clinicalGateway: {
      getEncounter: vi.fn().mockResolvedValue({
        id: "encounter-1",
        patientId: "patient-1",
        status: "in-progress",
        startedAt: "2026-09-16T00:00:00.000Z",
      }),
    } as never,
  });
  apps.push(app);
  return { app, runs };
}

describe("diagnosis code candidates", () => {
  it("returns catalog-bound coding candidates for a physician", async () => {
    const { app } = createApp();
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/diagnosis-candidates",
      headers,
      payload: {
        subjective: "咳嗽3天，发热",
        objective: "咽充血",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.candidates).toMatchObject({
      draftOnly: true,
      formalState: "blocked",
      outcome: "READY",
      items: [
        {
          name: "急性上呼吸道感染",
          code: "J06.900",
          catalogBound: true,
        },
      ],
    });
  });

  it("abstains on empty notes without inventing a diagnosis", async () => {
    const { app } = createApp();
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/diagnosis-candidates",
      headers: { ...headers, "Idempotency-Key": "dx-cand-key-empty" },
      payload: { subjective: "", objective: "" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.candidates).toMatchObject({
      outcome: "ABSTAINED",
      items: [],
    });
  });

  it("records candidate selection without writing a Condition", async () => {
    const { app, runs } = createApp();
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/diagnosis-candidates",
      headers,
      payload: { subjective: "咳嗽3天", objective: "咽充血" },
    });
    const runId = generated.json().data.candidates.runId as string;
    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/diagnosis-candidates/${runId}/review`,
      headers: { ...headers, "Idempotency-Key": "dx-cand-review-1" },
      payload: { action: "ACCEPTED", candidateIndex: 0 },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().data).toMatchObject({
      recorded: true,
      draftOnly: true,
      formalState: "blocked",
    });
    expect(runs.reviews).toEqual([
      { runId, action: "ACCEPTED", candidateIndex: 0 },
    ]);
  });

  it("rejects a nurse generating diagnosis candidates", async () => {
    const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
    const { app } = createApp({
      principal: {
        id: "nurse-1",
        roleAssignments: [{ role: "NURSE", ...scope, active: true }],
        clinicMemberships: [{ ...scope, active: true }],
        clinicalQualifications: [
          { type: "REGISTERED_NURSE", ...scope, active: true },
        ],
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/diagnosis-candidates",
      headers,
      payload: { subjective: "咳嗽3天" },
    });
    expect(response.statusCode).toBe(403);
  });
});
