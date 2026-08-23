import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import type { AuthenticatedPrincipal } from "./domain/authorization.js";
import type {
  DisplayPreferencesRecord,
  DisplayPreferencesRepository,
  DisplayPreferencesScope,
  SaveDisplayPreferencesInput,
} from "./ports/display-preferences-repository.js";
import { DisplayPreferencesIdempotencyConflictError } from "./ports/display-preferences-repository.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const headers = {
  "x-tenant-id": scope.tenantId,
  "x-clinic-id": scope.clinicId,
  "x-correlation-id": "display-pref-1",
};

function principal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    roleAssignments: [{ role: "NURSE", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
    ...overrides,
  };
}

function resolver(
  resolvedPrincipal: AuthenticatedPrincipal,
): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(resolvedPrincipal) };
}

class MemoryDisplayPreferencesRepository implements DisplayPreferencesRepository {
  record?: DisplayPreferencesRecord;

  async find(
    requestedScope: DisplayPreferencesScope,
  ): Promise<DisplayPreferencesRecord | undefined> {
    return this.record &&
      this.record.tenantId === requestedScope.tenantId &&
      this.record.clinicId === requestedScope.clinicId &&
      this.record.staffId === requestedScope.staffId
      ? this.record
      : undefined;
  }

  async save(
    input: SaveDisplayPreferencesInput,
  ): Promise<DisplayPreferencesRecord | undefined> {
    const currentVersion = this.record?.version ?? 0;
    if (input.expectedVersion !== currentVersion) {
      return undefined;
    }
    this.record = {
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      staffId: input.staffId,
      fontSize: input.fontSize,
      version: currentVersion + 1,
      updatedAt: new Date("2026-08-23T12:00:00.000Z"),
    };
    return this.record;
  }
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("display preferences routes", () => {
  it("returns the STANDARD 14px default without creating a row", async () => {
    const repository = new MemoryDisplayPreferencesRepository();
    const app = buildApp({
      principalResolver: resolver(principal()),
      displayPreferencesRepository: repository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/display-preferences",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: {
        fontSize: "STANDARD",
        bodyFontSizePx: 14,
        version: 0,
        source: "DEFAULT",
      },
      correlationId: "display-pref-1",
    });
    expect(repository.record).toBeUndefined();
  });

  it("persists only a controlled font tier with optimistic concurrency", async () => {
    const repository = new MemoryDisplayPreferencesRepository();
    const app = buildApp({
      principalResolver: resolver(principal()),
      displayPreferencesRepository: repository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      payload: { fontSize: "EXTRA_LARGE", expectedVersion: 0 },
      headers: { ...headers, "idempotency-key": "display-change-1" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: {
        fontSize: "EXTRA_LARGE",
        bodyFontSizePx: 18,
        version: 1,
        source: "PERSISTED",
      },
      correlationId: "display-pref-1",
    });

    const stale = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      payload: { fontSize: "LARGE", expectedVersion: 0 },
      headers: { ...headers, "idempotency-key": "display-change-2" },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({
      error: {
        code: "DISPLAY_PREFERENCES_VERSION_CONFLICT",
        message: "显示偏好已由其他会话更新，请刷新后重试。",
        correlationId: "display-pref-1",
        retryable: false,
      },
    });
  });

  it("rejects arbitrary font values before persistence", async () => {
    const repository = new MemoryDisplayPreferencesRepository();
    const save = vi.spyOn(repository, "save");
    const app = buildApp({
      principalResolver: resolver(principal()),
      displayPreferencesRepository: repository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      payload: { fontSize: "22px", expectedVersion: 0 },
      headers: { ...headers, "idempotency-key": "display-invalid-1" },
    });

    expect(response.statusCode).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });

  it("requires an idempotency key for the write route", async () => {
    const repository = new MemoryDisplayPreferencesRepository();
    const save = vi.spyOn(repository, "save");
    const app = buildApp({
      principalResolver: resolver(principal()),
      displayPreferencesRepository: repository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      headers,
      payload: { fontSize: "LARGE", expectedVersion: 0 },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REQUIRED" },
    });
    expect(save).not.toHaveBeenCalled();
  });

  it("maps reuse of an idempotency key with another request to a stable conflict", async () => {
    const repository = new MemoryDisplayPreferencesRepository();
    vi.spyOn(repository, "save").mockRejectedValue(
      new DisplayPreferencesIdempotencyConflictError(),
    );
    const app = buildApp({
      principalResolver: resolver(principal()),
      displayPreferencesRepository: repository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/display-preferences",
      headers: { ...headers, "idempotency-key": "reused-key" },
      payload: { fontSize: "LARGE", expectedVersion: 0 },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "DISPLAY_PREFERENCES_IDEMPOTENCY_CONFLICT" },
    });
  });

  it("denies forged role and cross-clinic scope from the trusted principal", async () => {
    const repository = new MemoryDisplayPreferencesRepository();
    const app = buildApp({
      principalResolver: resolver(
        principal({
          roleAssignments: [
            { role: "NURSE", ...scope, clinicId: "clinic-b", active: true },
          ],
          clinicMemberships: [{ ...scope, clinicId: "clinic-b", active: true }],
        }),
      ),
      displayPreferencesRepository: repository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/display-preferences",
      headers: { ...headers, "x-role": "DOCTOR" },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).not.toHaveProperty("data");
  });

  it("fails closed when persistence is unconfigured", async () => {
    const app = buildApp({ principalResolver: resolver(principal()) });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/display-preferences",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "DISPLAY_PREFERENCES_REPOSITORY_UNCONFIGURED" },
    });
  });
});
