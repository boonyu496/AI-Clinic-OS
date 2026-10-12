import { expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
const scope = { tenantId: "SYNTHETIC-tenant", clinicId: "SYNTHETIC-clinic" };
const p = {
  id: "SYNTHETIC-doctor",
  displayName: "合成医师",
  roleAssignments: [{ ...scope, role: "DOCTOR" as const, active: true }],
  clinicMemberships: [{ ...scope, active: true }],
  clinicalQualifications: [
    {
      ...scope,
      type: "PHYSICIAN" as const,
      active: true,
      practitionerReference: "PractitionerRole/SYNTHETIC-role",
    },
  ],
};
const headers = {
  "x-expected-tenant-id": scope.tenantId,
  "x-expected-clinic-id": scope.clinicId,
  "x-expected-actor-id": p.id,
  "x-tenant-id": scope.tenantId,
  "x-clinic-id": scope.clinicId,
  "idempotency-key": "material-key-1",
};
const body = {
  kind: "SOURCE_USE",
  statement: "合成测试内部使用依据",
  limitations: "待核验",
  evidenceLocation: "secure://synthetic/evidence",
  recheckAt: "2099-01-01T00:00:00.000Z",
};
it("actual app GET/POST captures drafts and keeps manual health live", async () => {
  const repo = {
    findOperation: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue([]),
    submit: vi.fn().mockResolvedValue({
      draft: { state: "DRAFT_ONLY", usableForFormalDiagnosis: false },
      replayed: false,
    }),
  };
  const app = buildApp({
    principalResolver: { resolve: async () => p },
    diagnosisMaterialDraftRepository: repo,
  });
  try {
    const r = await app.inject({
      method: "GET",
      url: "/v1/diagnosis-catalog/material-drafts",
      headers,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      actorId: p.id,
      actorDisplayName: p.displayName,
      state: "DRAFT_ONLY",
      usableForFormalDiagnosis: false,
    });
    const post = await app.inject({
      method: "POST",
      url: "/v1/diagnosis-catalog/material-drafts",
      headers,
      payload: body,
    });
    expect(post.statusCode).toBe(200);
    expect(repo.submit).toHaveBeenCalledOnce();
  } finally {
    await app.close();
  }
});
it.each(["crossScope", "unknownBody", "nurse"])(
  "rejects %s before repository write",
  async (mode) => {
    const repo = {
      findOperation: vi.fn().mockResolvedValue(undefined),
      list: vi.fn(),
      submit: vi.fn(),
    };
    const app = buildApp({
      principalResolver: {
        resolve: async () =>
          mode === "nurse"
            ? {
                ...p,
                roleAssignments: [{ ...scope, role: "NURSE", active: true }],
              }
            : p,
      },
      diagnosisMaterialDraftRepository: repo,
    });
    try {
      const r = await app.inject({
        method: "POST",
        url: "/v1/diagnosis-catalog/material-drafts",
        headers: {
          ...headers,
          ...(mode === "crossScope" ? { "x-clinic-id": "other" } : {}),
        },
        payload:
          mode === "unknownBody"
            ? { ...body, actorId: p.id, status: "APPROVED" }
            : body,
      });
      expect(r.statusCode).toBe(mode === "unknownBody" ? 400 : 403);
      expect(repo.submit).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  },
);
it("missing database is visibly unavailable and does not break health", async () => {
  const app = buildApp({ principalResolver: { resolve: async () => p } });
  try {
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/diagnosis-catalog/material-drafts",
          headers,
        })
      ).json().error.code,
    ).toBe("DIAGNOSIS_MATERIAL_UNCONFIGURED");
    expect(
      (await app.inject({ method: "GET", url: "/health/live" })).statusCode,
    ).toBe(200);
  } finally {
    await app.close();
  }
});
it("a changed login account is rejected before any material I/O", async () => {
  const repo = { findOperation: vi.fn(), list: vi.fn(), submit: vi.fn() };
  const app = buildApp({
    principalResolver: { resolve: async () => p },
    diagnosisMaterialDraftRepository: repo,
  });
  try {
    const r = await app.inject({
      method: "POST",
      url: "/v1/diagnosis-catalog/material-drafts",
      headers: { ...headers, "x-expected-actor-id": "old-account" },
      payload: body,
    });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("DIAGNOSIS_MATERIAL_ACCOUNT_CHANGED");
    expect(repo.findOperation).not.toHaveBeenCalled();
    expect(repo.submit).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});
