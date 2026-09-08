import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryBillingAuditRepository } from "../adapters/billing/in-memory-billing-audit-repository.js";
import { InMemoryBillingProvider } from "../adapters/billing/in-memory-billing-provider.js";
import { UnconfiguredBillingProvider } from "../adapters/construction/unconfigured-billing-provider.js";
import { InMemoryErpNextPriceReader } from "../adapters/erpnext/in-memory-erpnext-price-reader.js";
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

function nursePrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "nurse-1",
    roleAssignments: [{ role: "NURSE", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

function aiPrincipal(): AuthenticatedPrincipal {
  return {
    id: "ai-1",
    roleAssignments: [],
    clinicMemberships: [],
    clinicalQualifications: [],
  };
}

function providerSpy(): BillingProvider &
  Record<string, ReturnType<typeof vi.fn>> {
  return {
    searchServiceItems: vi.fn(),
    createCharge: vi.fn(),
    getCharge: vi.fn(),
    postCharge: vi.fn(),
    recordPayment: vi.fn(),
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
        billingAuditRepository: new InMemoryBillingAuditRepository(),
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
      billingAuditRepository: new InMemoryBillingAuditRepository(),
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
      billingAuditRepository: new InMemoryBillingAuditRepository(),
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

describe("ACI-0129 billing charges and payments", () => {
  function memoryApp(principal: AuthenticatedPrincipal = doctorPrincipal()) {
    const audit = new InMemoryBillingAuditRepository();
    const app = buildApp({
      billingProvider: new InMemoryBillingProvider(
        new InMemoryErpNextPriceReader(),
      ),
      billingAuditRepository: audit,
      principalResolver: { resolve: vi.fn().mockResolvedValue(principal) },
    });
    apps.push(app);
    return { app, audit };
  }

  it("creates a posted charge from ERP prices and records partial then full payment", async () => {
    const { app, audit } = memoryApp();
    const created = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    expect(created.statusCode).toBe(200);
    const draft = created.json().data.charge;
    expect(draft.status).toBe("DRAFT");
    expect(draft.chargeTotalMinor).toBe(3000);
    expect(draft.lines[0].unitAmountMinor).toBe(3000);
    expect(draft.lines[0].priceSource).toBe("ERPNEXT_ITEM_PRICE");

    const posted = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${draft.id}/post`,
      headers: { ...writeHeaders, "idempotency-key": "post-charge-1" },
    });
    expect(posted.statusCode).toBe(200);
    expect(posted.json().data.charge.settlementStatus).toBe("UNPAID");

    const partial = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${draft.id}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "pay-partial-1" },
      payload: { method: "CASH", amountMinor: 1000 },
    });
    expect(partial.statusCode).toBe(200);
    expect(partial.json().data.charge.settlementStatus).toBe("PARTIALLY_PAID");
    expect(partial.json().data.charge.outstandingMinor).toBe(2000);

    const paid = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${draft.id}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "pay-full-02" },
      payload: {
        method: "EXTERNAL_CONFIRMED",
        amountMinor: 2000,
        externalChannel: "POS",
        externalReference: "ext-1",
      },
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json().data.charge.settlementStatus).toBe("PAID");
    expect(paid.json().data.charge.outstandingMinor).toBe(0);
    expect(
      audit.records.filter((item) => item.outcome === "SUCCEEDED"),
    ).toHaveLength(4);
  });

  it("refuses caller-supplied prices, missing prices, overpay, draft payment, void, and AI", async () => {
    const { app } = memoryApp();
    const supplied = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [
          {
            serviceItemId: "consultation",
            quantityDecimal: "1",
            unitAmountMinor: 1,
          },
        ],
      },
    });
    expect(supplied.statusCode).toBe(400);

    const missing = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: { ...writeHeaders, "idempotency-key": "missing-price" },
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "unknown-item", quantityDecimal: "1" }],
      },
    });
    expect(missing.statusCode).toBe(409);
    expect(missing.json().error.code).toBe("PRICE_SOURCE_NOT_ESTABLISHED");

    const created = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: { ...writeHeaders, "idempotency-key": "draft-pay" },
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    const chargeId = created.json().data.charge.id;
    const draftPay = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "pay-draft" },
      payload: { method: "CASH", amountMinor: 100 },
    });
    expect(draftPay.statusCode).toBe(409);
    expect(draftPay.json().error.code).toBe("BILLING_DRAFT_CANNOT_PAY");

    await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/post`,
      headers: { ...writeHeaders, "idempotency-key": "post-over" },
    });
    const overpay = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "pay-over" },
      payload: { method: "CASH", amountMinor: 3001 },
    });
    expect(overpay.statusCode).toBe(409);
    expect(overpay.json().error.code).toBe("BILLING_OVERPAY_FORBIDDEN");

    const voided = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/void`,
      headers: { ...writeHeaders, "idempotency-key": "void-charge-1" },
      payload: { reason: "不应在本切片作废" },
    });
    expect(voided.statusCode).toBe(503);
    expect(voided.json().error.code).toBe(
      "BILLING_VOID_AND_CLOSE_NOT_IN_SCOPE",
    );

    const aiApp = memoryApp(aiPrincipal()).app;
    const aiDenied = await aiApp.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    expect(aiDenied.statusCode).toBe(403);
    expect(aiDenied.json().error.message).toContain("AI 不能");
  });

  it("allows a nurse to collect payment and fail-closes when audit cannot be written", async () => {
    const { app } = memoryApp(nursePrincipal());
    const created = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "injection", quantityDecimal: "1" }],
      },
    });
    expect(created.statusCode).toBe(200);
    const chargeId = created.json().data.charge.id;
    const posted = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/post`,
      headers: { ...writeHeaders, "idempotency-key": "nurse-post" },
    });
    expect(posted.statusCode).toBe(200);

    const failing = buildApp({
      billingProvider: new InMemoryBillingProvider(
        new InMemoryErpNextPriceReader(),
      ),
      billingAuditRepository: {
        append: vi.fn().mockRejectedValue(new Error("audit down")),
      },
      principalResolver: doctor,
    });
    apps.push(failing);
    const failed = await failing.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    expect(failed.statusCode).toBe(503);
    expect(failed.json().error.code).toBe("BILLING_AUDIT_FAILED");
    expect(failed.json().data).toBeUndefined();
  });
});
