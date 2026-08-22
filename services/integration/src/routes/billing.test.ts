import { afterEach, describe, expect, it, vi } from "vitest";
import { UnconfiguredBillingProvider } from "../adapters/construction/unconfigured-billing-provider.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { BillingProvider } from "../ports/billing-provider.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "billing-shell-1",
};
const writeHeaders = { ...headers, "idempotency-key": "billing-key-123" };

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
    ...overrides,
  };
}

function providerSpy(): BillingProvider &
  Record<string, ReturnType<typeof vi.fn>> {
  return {
    searchServiceItems: vi.fn(),
    createCharge: vi.fn(),
    getCharge: vi.fn(),
    postCharge: vi.fn(),
    voidCharge: vi.fn(),
    getDailySummary: vi.fn(),
  };
}

const doctor: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
};

const requests = [
  {
    method: "GET" as const,
    url: "/v1/billing/service-items?active=true",
    headers,
  },
  {
    method: "POST" as const,
    url: "/v1/billing/charges",
    headers: writeHeaders,
    payload: {
      businessDate: "2026-08-24",
      currency: "CNY",
      lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
    },
  },
  { method: "GET" as const, url: "/v1/billing/charges/charge-1", headers },
  {
    method: "POST" as const,
    url: "/v1/billing/charges/charge-1/post",
    headers: writeHeaders,
  },
  {
    method: "POST" as const,
    url: "/v1/billing/charges/charge-1/void",
    headers: writeHeaders,
    payload: { reason: "测试作废" },
  },
  {
    method: "GET" as const,
    url: "/v1/billing/daily-summary?date=2026-08-24",
    headers,
  },
];

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("billing API shell", () => {
  it.each(requests)(
    "returns the explicit unconfigured error for $method $url without billing facts",
    async (request) => {
      const app = buildApp({
        billingProvider: new UnconfiguredBillingProvider(),
        principalResolver: doctor,
      });
      apps.push(app);

      const response = await app.inject(request);

      expect(response.statusCode).toBe(503);
      expect(response.headers["x-correlation-id"]).toBe("billing-shell-1");
      expect(response.json()).toEqual({
        error: {
          code: "BILLING_PROVIDER_UNCONFIGURED",
          message: "经营收费来源尚未配置。",
          correlationId: "billing-shell-1",
          retryable: false,
        },
      });
    },
  );

  it("denies an untrusted target scope before calling any Billing provider operation", async () => {
    const provider = providerSpy();
    const app = buildApp({
      billingProvider: provider,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            roleAssignments: [
              {
                role: "DOCTOR",
                tenantId: "tenant-b",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicMemberships: [
              { tenantId: "tenant-b", clinicId: "clinic-a", active: true },
            ],
          }),
        ),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/billing/service-items",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: {
        code: "BILLING_ACCESS_FORBIDDEN",
        correlationId: "billing-shell-1",
      },
    });
    expect(provider.searchServiceItems).not.toHaveBeenCalled();
    expect(provider.createCharge).not.toHaveBeenCalled();
    expect(provider.getDailySummary).not.toHaveBeenCalled();
  });

  it("rejects malformed daily-summary dates before provider access", async () => {
    const provider = providerSpy();
    const app = buildApp({
      billingProvider: provider,
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/billing/daily-summary?date=not-a-date",
      headers,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", correlationId: "billing-shell-1" },
    });
    expect(provider.getDailySummary).not.toHaveBeenCalled();
  });
});
