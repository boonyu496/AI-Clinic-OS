import { expect, it } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const principal: AuthenticatedPrincipal = {
  id: "doctor-a",
  roleAssignments: [{ ...scope, role: "DOCTOR", active: true }],
  clinicMemberships: [{ ...scope, active: true }],
  clinicalQualifications: [{ ...scope, type: "PHYSICIAN", active: true }],
};
const headers = {
  "x-tenant-id": scope.tenantId,
  "x-clinic-id": scope.clinicId,
};
it("keeps the real app endpoints explicitly unavailable without repository", async () => {
  const app = buildApp({
    principalResolver: { resolve: async () => principal },
  });
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/diagnosis-catalog/releases",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.body).toContain("DIAGNOSIS_CATALOG_UNCONFIGURED");
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/diagnosis-catalog/releases/90ee57cf-0342-42da-97ed-dd175d10d05c/activate",
          headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "GET", url: "/health/live" })).statusCode,
    ).toBe(200);
  } finally {
    await app.close();
  }
});
it("rejects forged headers and caller evidence before writes", async () => {
  const app = buildApp({
    principalResolver: { resolve: async () => principal },
  });
  try {
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/diagnosis-catalog/releases",
          headers: { ...headers, "x-clinic-id": "other" },
        })
      ).statusCode,
    ).toBe(403);
    const response = await app.inject({
      method: "POST",
      url: "/v1/diagnosis-catalog/releases/90ee57cf-0342-42da-97ed-dd175d10d05c/review",
      headers: { ...headers, "idempotency-key": "review-key-a" },
      payload: {
        decision: "APPROVE",
        reason: "confirm",
        expectedVersion: 1,
        sourceUseReceipt: {},
      },
    });
    expect(response.statusCode).toBe(400);
  } finally {
    await app.close();
  }
});
