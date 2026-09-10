import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { InMemoryDisplayPreferencesRepository } from "../database/display-preferences-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "display-pref-1",
};
const writeHeaders = { ...headers, "idempotency-key": "pref-key-0001" };

function staffPrincipal(
  role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN",
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: `${role.toLowerCase()}-1`,
    roleAssignments: [{ role, ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications:
      role === "DOCTOR" ? [{ type: "PHYSICIAN", ...scope, active: true }] : [],
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("display preferences routes", () => {
  it("returns the default standard scale before any stored preference exists", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    const app = buildApp({
      displayPreferencesRepository: repository,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(staffPrincipal("DOCTOR")),
      } satisfies PrincipalResolver,
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/display-preferences",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.preferences).toMatchObject({
      fontScale: "standard",
      baseFontSizePx: 16,
      factor: "1",
      version: 0,
      source: "default",
    });
  });

  it("lets a nurse persist extra-large and read it back", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    const app = buildApp({
      displayPreferencesRepository: repository,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(staffPrincipal("NURSE")),
      } satisfies PrincipalResolver,
      now: () => new Date("2026-09-10T03:00:00.000Z"),
    });
    apps.push(app);
    const written = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      headers: writeHeaders,
      payload: { fontScale: "extra-large", expectedVersion: 0 },
    });
    expect(written.statusCode).toBe(200);
    expect(written.json().data.preferences).toMatchObject({
      fontScale: "extra-large",
      baseFontSizePx: 22,
      factor: "1.375",
      version: 1,
      source: "stored",
    });
    const read = await app.inject({
      method: "GET",
      url: "/v1/display-preferences",
      headers,
    });
    expect(read.json().data.preferences.fontScale).toBe("extra-large");
    expect(repository.audits).toHaveLength(1);
    expect(repository.audits[0]?.eventType).toBe("DISPLAY_PREFERENCE_UPDATED");
  });

  it("rejects a stale version and a replayed key with a different payload", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    const app = buildApp({
      displayPreferencesRepository: repository,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(staffPrincipal("CLINIC_ADMIN")),
      } satisfies PrincipalResolver,
    });
    apps.push(app);
    await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      headers: writeHeaders,
      payload: { fontScale: "large", expectedVersion: 0 },
    });
    const stale = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      headers: { ...writeHeaders, "idempotency-key": "pref-key-0002" },
      payload: { fontScale: "standard", expectedVersion: 0 },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("DISPLAY_PREFERENCE_VERSION_CONFLICT");
    const conflict = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      headers: writeHeaders,
      payload: { fontScale: "standard", expectedVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe(
      "DISPLAY_PREFERENCE_IDEMPOTENCY_CONFLICT",
    );
  });

  it("hides the preference store from another clinic and fails closed without a repository", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    const app = buildApp({
      displayPreferencesRepository: repository,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(staffPrincipal("DOCTOR")),
      } satisfies PrincipalResolver,
    });
    apps.push(app);
    const forbidden = await app.inject({
      method: "GET",
      url: "/v1/display-preferences",
      headers: { ...headers, "x-clinic-id": "clinic-b" },
    });
    expect(forbidden.statusCode).toBe(403);
    const unconfigured = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(staffPrincipal("DOCTOR")),
      } satisfies PrincipalResolver,
    });
    apps.push(unconfigured);
    const missing = await unconfigured.inject({
      method: "GET",
      url: "/v1/display-preferences",
      headers,
    });
    expect(missing.statusCode).toBe(503);
    expect(missing.json().error.code).toBe("DISPLAY_PREFERENCES_UNCONFIGURED");
  });

  it("does not keep a write when audit persistence fails", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    repository.failAudit = true;
    const app = buildApp({
      displayPreferencesRepository: repository,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(staffPrincipal("DOCTOR")),
      } satisfies PrincipalResolver,
    });
    apps.push(app);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      headers: writeHeaders,
      payload: { fontScale: "large", expectedVersion: 0 },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("DISPLAY_PREFERENCE_AUDIT_FAILED");
    expect(
      await repository.findByPrincipal({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        principalId: "doctor-1",
      }),
    ).toBeNull();
  });
});
