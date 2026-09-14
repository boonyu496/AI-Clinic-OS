import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InMemoryKnowledgeSourceCatalogRepository,
  seededSynthKnowledgeSource,
} from "../adapters/construction/in-memory-knowledge-source-catalog-repository.js";
import { buildApp } from "../app.js";
import { knowledgeSourceCatalogCopy } from "../domain/knowledge-source-catalog.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "knowledge-1",
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
): PrincipalResolver {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    resolve: vi.fn().mockResolvedValue({
      id: `${role.toLowerCase()}-1`,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR"
          ? [{ type: "PHYSICIAN", ...scope, active: true }]
          : [],
    }),
  };
}

describe("knowledge source catalog API", () => {
  it("lets a doctor read provenance or an explicit not-configured abstention", async () => {
    const empty = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeSourceCatalogRepository:
        new InMemoryKnowledgeSourceCatalogRepository(),
    });
    apps.push(empty);
    const emptyResponse = await empty.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(emptyResponse.statusCode).toBe(200);
    expect(emptyResponse.json().data).toMatchObject({
      state: "not-configured",
      sources: [],
      abstention: {
        code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
        message: knowledgeSourceCatalogCopy.notConfigured,
      },
      isPatientRecord: false,
    });

    const seeded = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeSourceCatalogRepository: seededSynthKnowledgeSource(),
    });
    apps.push(seeded);
    const ready = await seeded.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().data.state).toBe("ready");
    expect(ready.json().data.sources[0]).toMatchObject({
      publisher: "AI Clinic OS first-party synthetic leaflet pack",
      archiveReference: "synth-leaflet-amox-v1",
      isPatientRecord: false,
    });
    expect(ready.json().data.sources[0].tenantId).toBeUndefined();
  });

  it("lets a nurse read and forbids clinic admin from using the clinical catalog as a workaround", async () => {
    const nurseApp = buildApp({
      principalResolver: principal("NURSE"),
      knowledgeSourceCatalogRepository: seededSynthKnowledgeSource(),
    });
    apps.push(nurseApp);
    const nurse = await nurseApp.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(nurse.statusCode).toBe(200);

    const adminApp = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      knowledgeSourceCatalogRepository: seededSynthKnowledgeSource(),
    });
    apps.push(adminApp);
    const admin = await adminApp.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(admin.statusCode).toBe(403);
    expect(admin.json().error.code).toBe("KNOWLEDGE_SOURCE_ACCESS_FORBIDDEN");
  });

  it("returns an unavailable abstention instead of inventing sources when the catalog is not wired", async () => {
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.state).toBe("unavailable");
    expect(response.json().data.abstention.code).toBe(
      "KNOWLEDGE_SOURCE_UNAVAILABLE",
    );
  });
});
