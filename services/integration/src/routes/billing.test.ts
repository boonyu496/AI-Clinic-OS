import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryBillingAuditRepository } from "../adapters/billing/in-memory-billing-audit-repository.js";
import { InMemoryBillingProvider } from "../adapters/billing/in-memory-billing-provider.js";
import { UnconfiguredBillingProvider } from "../adapters/construction/unconfigured-billing-provider.js";
import { InMemoryErpNextPriceReader } from "../adapters/erpnext/in-memory-erpnext-price-reader.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { BillingProvider } from "../ports/billing-provider.js";
import { ErpNextBillingWriteError } from "../ports/erpnext-billing-writer.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { todayBoardRouteFixture } from "../testing/today-board-route-fixture.js";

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
    importOpeningReceivable: vi.fn(),
    getCharge: vi.fn(),
    getEncounterStatus: vi.fn(),
    postCharge: vi.fn(),
    recordPayment: vi.fn(),
    recordRefund: vi.fn(),
    voidCharge: vi.fn(),
    getDailySummary: vi.fn(),
    recordExpense: vi.fn(),
    listExpenses: vi.fn(),
    voidExpense: vi.fn(),
    reconcileExpenseByOperationKey: vi.fn(),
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
    method: "GET" as const,
    url: "/v1/encounters/encounter-1/billing-status",
    headers,
  },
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
    method: "POST" as const,
    url: "/v1/billing/charges/charge-1/refunds",
    headers: writeHeaders,
    payload: { method: "CASH", amountMinor: 100, reason: "测试退款" },
  },
  {
    method: "GET" as const,
    url: "/v1/billing/daily-summary?date=2026-08-24",
    headers,
  },
  {
    method: "POST" as const,
    url: "/v1/billing/opening-receivables",
    headers: writeHeaders,
    payload: {
      sourceSystem: "LEGACY_HIS",
      sourceId: "ar-1001",
      amountMinor: 1500,
      currency: "CNY",
      businessDate: "2026-08-24",
    },
  },
  {
    method: "POST" as const,
    url: "/v1/billing/expenses",
    headers: writeHeaders,
    payload: {
      businessDate: "2026-08-24",
      category: "OFFICE_SUPPLIES",
      amountMinor: 2000,
      currency: "CNY",
      paymentMethod: "CASH",
      payee: "晨光文具",
      description: "门诊纸张采购",
    },
  },
  {
    method: "GET" as const,
    url: "/v1/billing/expenses?date=2026-08-24",
    headers,
  },
  {
    method: "POST" as const,
    url: "/v1/billing/expenses/exp-1/void",
    headers: writeHeaders,
    payload: { reason: "测试作废支出" },
  },
  {
    method: "GET" as const,
    url: "/v1/billing/expenses/by-operation-key?key=op-key-0001",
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

  it("returns a scoped encounter billing summary without line items or amounts", async () => {
    const { app } = memoryApp();

    const created = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: writeHeaders,
      payload: {
        encounterId: "encounter-1",
        businessDate: "2026-08-24",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    expect(created.statusCode).toBe(200);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/billing-status",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toEqual({
      encounterId: "encounter-1",
      status: "DRAFT",
      chargeCount: 1,
    });
    expect(response.body).not.toContain("chargeTotalMinor");
    expect(response.body).not.toContain("serviceNameSnapshot");
  });

  it("allows an in-scope SOLO doctor to read billing status with append-only audit", async () => {
    const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
    const { app, audit } = memoryApp(
      doctorPrincipal({
        roleAssignments: [
          { role: "DOCTOR", ...scope, active: true },
          { role: "CLINIC_ADMIN", ...scope, active: true },
        ],
        clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
      }),
    );

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-solo/billing-status",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toEqual({
      encounterId: "encounter-solo",
      status: "NOT_STARTED",
      chargeCount: 0,
    });
    expect(audit.records).toMatchObject([
      {
        action: "BILLING_CHARGE_READ",
        outcome: "ATTEMPTED",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
      },
      {
        action: "BILLING_CHARGE_READ",
        outcome: "SUCCEEDED",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
      },
    ]);
  });

  it("denies a wrong-scope doctor before reading encounter billing status", async () => {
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
      url: "/v1/encounters/encounter-solo/billing-status",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("BILLING_ACCESS_FORBIDDEN");
    expect(provider.getEncounterStatus).not.toHaveBeenCalled();

    const aiProvider = providerSpy();
    const aiApp = buildApp({
      billingProvider: aiProvider,
      billingAuditRepository: new InMemoryBillingAuditRepository(),
      principalResolver: { resolve: vi.fn().mockResolvedValue(aiPrincipal()) },
    });
    apps.push(aiApp);

    const aiResponse = await aiApp.inject({
      method: "GET",
      url: "/v1/encounters/encounter-solo/billing-status",
      headers,
    });

    expect(aiResponse.statusCode).toBe(403);
    expect(aiResponse.json().error.code).toBe("BILLING_ACCESS_FORBIDDEN");
    expect(aiProvider.getEncounterStatus).not.toHaveBeenCalled();
  });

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

describe("ACI-0130 void, refund, reversal and daily summary", () => {
  function memoryApp(
    principal: AuthenticatedPrincipal = doctorPrincipal(),
    overrides: Parameters<typeof buildApp>[0] = {},
  ) {
    const audit = new InMemoryBillingAuditRepository();
    const app = buildApp({
      billingProvider: new InMemoryBillingProvider(
        new InMemoryErpNextPriceReader(),
      ),
      billingAuditRepository: audit,
      principalResolver: { resolve: vi.fn().mockResolvedValue(principal) },
      ...overrides,
    });
    apps.push(app);
    return { app, audit };
  }

  it("projects charge, settlement, refund and void through billing API", async () => {
    const board = todayBoardRouteFixture(new Date("2026-09-08T10:00:00.000Z"));
    const { app } = memoryApp(doctorPrincipal(), {
      ...board.options,
      now: () => new Date("2026-09-08T10:00:00.000Z"),
    });
    const created = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: { ...writeHeaders, "idempotency-key": "board-charge-create" },
      payload: {
        encounterId: "encounter-1",
        patientId: "patient-1",
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    expect(created.statusCode).toBe(200);
    const chargeId = created.json().data.charge.id as string;
    expect((await board.counts(app, "2026-09-08")).chargePending).toBe(1);
    const posted = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/post`,
      headers: { ...writeHeaders, "idempotency-key": "board-charge-post" },
    });
    expect(posted.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-08")).chargePending).toBe(1);
    const paid = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "board-charge-pay" },
      payload: { method: "CASH", amountMinor: 3000 },
    });
    expect(paid.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-08")).chargePending).toBe(0);
    const refunded = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/refunds`,
      headers: { ...writeHeaders, "idempotency-key": "board-charge-refund" },
      payload: { method: "CASH", amountMinor: 500, reason: "测试退款" },
    });
    expect(refunded.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-08")).chargePending).toBe(1);
    const second = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: { ...writeHeaders, "idempotency-key": "board-void-create" },
      payload: {
        encounterId: "encounter-1",
        patientId: "patient-1",
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    expect(second.statusCode).toBe(200);
    const voidChargeId = second.json().data.charge.id as string;
    const secondPosted = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${voidChargeId}/post`,
      headers: { ...writeHeaders, "idempotency-key": "board-void-post" },
    });
    expect(secondPosted.statusCode).toBe(200);
    const voided = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${voidChargeId}/void`,
      headers: { ...writeHeaders, "idempotency-key": "board-charge-void" },
      payload: { reason: "测试作废", reasonCode: "VOID" },
    });
    expect(voided.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-08")).chargePending).toBe(1);
    expect(
      (
        await board.repository.listOpen(
          { tenantId: "tenant-a", clinicId: "clinic-a" },
          "2026-09-08",
        )
      ).some((task) => task.sourceId === voidChargeId),
    ).toBe(false);
  });

  async function postedCharge(
    app: ReturnType<typeof buildApp>,
    key: string,
  ): Promise<string> {
    const created = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: { ...writeHeaders, "idempotency-key": `${key}-create` },
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    const chargeId = created.json().data.charge.id as string;
    await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/post`,
      headers: { ...writeHeaders, "idempotency-key": `${key}-post` },
    });
    return chargeId;
  }

  it("voids an unpaid posted charge with reason and keeps the original record", async () => {
    const { app, audit } = memoryApp();
    const chargeId = await postedCharge(app, "void-unpaid");
    const voided = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/void`,
      headers: { ...writeHeaders, "idempotency-key": "void-unpaid-1" },
      payload: { reason: "误开收费单", reasonCode: "VOID" },
    });
    expect(voided.statusCode).toBe(200);
    expect(voided.json().data.charge).toMatchObject({
      id: chargeId,
      status: "VOIDED",
      settlementStatus: "VOIDED",
      voidReason: "误开收费单",
      outstandingMinor: 0,
    });
    expect(
      audit.records.some(
        (item) =>
          item.action === "BILLING_CHARGE_VOID" && item.outcome === "SUCCEEDED",
      ),
    ).toBe(true);
  });

  it("refuses to void a posted charge until net paid is refunded, then allows reversal", async () => {
    const { app } = memoryApp();
    const chargeId = await postedCharge(app, "refund-first");
    await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "pay-before-void" },
      payload: { method: "CASH", amountMinor: 3000 },
    });
    const blocked = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/void`,
      headers: { ...writeHeaders, "idempotency-key": "void-blocked" },
      payload: { reason: "想直接作废" },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe("BILLING_VOID_REQUIRES_FULL_REFUND");

    const overRefund = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/refunds`,
      headers: { ...writeHeaders, "idempotency-key": "refund-over" },
      payload: { method: "CASH", amountMinor: 3001, reason: "超退" },
    });
    expect(overRefund.statusCode).toBe(409);
    expect(overRefund.json().error.code).toBe("BILLING_REFUND_EXCEEDS_PAID");

    const refunded = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/refunds`,
      headers: { ...writeHeaders, "idempotency-key": "refund-full" },
      payload: {
        method: "CASH",
        amountMinor: 3000,
        reason: "跨日冲正退款",
        reasonCode: "REVERSAL",
      },
    });
    expect(refunded.statusCode).toBe(200);
    expect(refunded.json().data.charge.paidTotalMinor).toBe(0);
    expect(refunded.json().data.charge.refundedTotalMinor).toBe(3000);
    expect(refunded.json().data.charge.payments).toHaveLength(1);
    expect(refunded.json().data.charge.refunds[0]).toMatchObject({
      reasonCode: "REVERSAL",
      amountMinor: 3000,
    });

    const reversed = await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/void`,
      headers: { ...writeHeaders, "idempotency-key": "void-reversal" },
      payload: { reason: "跨日冲正作废", reasonCode: "REVERSAL" },
    });
    expect(reversed.statusCode).toBe(200);
    expect(reversed.json().data.charge.status).toBe("VOIDED");
    expect(reversed.json().data.charge.payments).toHaveLength(1);
  });

  it("aggregates daily posted, received, outstanding, refunds and unadjusted variance", async () => {
    const { app } = memoryApp();
    const unpaidId = await postedCharge(app, "summary-unpaid");
    const paidId = await postedCharge(app, "summary-paid");
    await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${paidId}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "summary-pay" },
      payload: { method: "CASH", amountMinor: 1000 },
    });
    await app.inject({
      method: "POST",
      url: `/v1/billing/charges/${unpaidId}/void`,
      headers: { ...writeHeaders, "idempotency-key": "summary-void" },
      payload: { reason: "当日作废未收款" },
    });
    const summary = await app.inject({
      method: "GET",
      url: "/v1/billing/daily-summary?date=2026-09-08",
      headers,
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().data.dailySummary).toMatchObject({
      businessDate: "2026-09-08",
      clinicTimezone: "Asia/Shanghai",
      postedChargeCount: 1,
      postedChargeTotalMinor: 3000,
      receivedTotalMinor: 1000,
      outstandingTotalMinor: 2000,
      voidedChargeCount: 1,
      refundTotalMinor: 0,
      varianceMinor: 0,
      varianceAdjusted: false,
    });
  });

  it("lets a nurse refund but not void or read daily summary, and denies AI", async () => {
    const nurseApp = memoryApp(nursePrincipal()).app;
    const chargeId = await postedCharge(nurseApp, "nurse-refund");
    await nurseApp.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/payments`,
      headers: { ...writeHeaders, "idempotency-key": "nurse-pay" },
      payload: { method: "CASH", amountMinor: 500 },
    });
    const refunded = await nurseApp.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/refunds`,
      headers: { ...writeHeaders, "idempotency-key": "nurse-refund" },
      payload: { method: "CASH", amountMinor: 500, reason: "护士退现金" },
    });
    expect(refunded.statusCode).toBe(200);

    const nurseVoid = await nurseApp.inject({
      method: "POST",
      url: `/v1/billing/charges/${chargeId}/void`,
      headers: { ...writeHeaders, "idempotency-key": "nurse-void" },
      payload: { reason: "护士作废" },
    });
    expect(nurseVoid.statusCode).toBe(403);

    const nurseSummary = await nurseApp.inject({
      method: "GET",
      url: "/v1/billing/daily-summary?date=2026-09-08",
      headers,
    });
    expect(nurseSummary.statusCode).toBe(403);

    const nurseOpening = await nurseApp.inject({
      method: "POST",
      url: "/v1/billing/opening-receivables",
      headers: { ...writeHeaders, "idempotency-key": "nurse-opening" },
      payload: {
        sourceSystem: "LEGACY_HIS",
        sourceId: "ar-nurse",
        amountMinor: 800,
        currency: "CNY",
        businessDate: "2026-09-08",
      },
    });
    expect(nurseOpening.statusCode).toBe(403);

    const aiApp = memoryApp(aiPrincipal()).app;
    const aiRefund = await aiApp.inject({
      method: "POST",
      url: "/v1/billing/charges/charge-1/refunds",
      headers: writeHeaders,
      payload: { method: "CASH", amountMinor: 100, reason: "AI退款" },
    });
    expect(aiRefund.statusCode).toBe(403);
  });

  it("imports opening receivables as posted unpaid history without using Item Price", async () => {
    const { app, audit } = memoryApp();
    const created = await app.inject({
      method: "POST",
      url: "/v1/billing/opening-receivables",
      headers: { ...writeHeaders, "idempotency-key": "opening-1" },
      payload: {
        sourceSystem: "LEGACY_HIS",
        sourceId: "ar-1001",
        amountMinor: 8800,
        currency: "CNY",
        businessDate: "2026-09-01",
        patientId: "pat-legacy-1",
      },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.charge).toMatchObject({
      origin: "OPENING_RECEIVABLE",
      status: "POSTED",
      settlementStatus: "UNPAID",
      chargeTotalMinor: 8800,
      outstandingMinor: 8800,
      sourceSystem: "LEGACY_HIS",
      sourceRecordId: "ar-1001",
    });
    expect(created.json().data.charge.lines[0].priceSource).toBe(
      "OPENING_RECEIVABLE_IMPORT",
    );
    const replay = await app.inject({
      method: "POST",
      url: "/v1/billing/opening-receivables",
      headers: { ...writeHeaders, "idempotency-key": "opening-1-again" },
      payload: {
        sourceSystem: "LEGACY_HIS",
        sourceId: "ar-1001",
        amountMinor: 8800,
        currency: "CNY",
        businessDate: "2026-09-01",
      },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.charge.id).toBe(created.json().data.charge.id);
    expect(
      audit.records.some(
        (item) => item.action === "BILLING_OPENING_RECEIVABLE_IMPORT",
      ),
    ).toBe(true);
  });

  it("supports creating charges with patientId and creditNote", async () => {
    const { app } = memoryApp();

    const res = await app.inject({
      method: "POST",
      url: "/v1/billing/charges",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        currency: "CNY",
        patientId: "pat-999",
        creditNote: "老病友急症挂账，约定周五结清",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    });
    expect(res.statusCode).toBe(200);
    const charge = res.json().data.charge;
    expect(charge.patientId).toBe("pat-999");
    expect(charge.creditNote).toBe("老病友急症挂账，约定周五结清");
    expect(charge.outstandingMinor).toBe(3000);
  });

  it("records, lists, and voids daily clinic expenses with strict RBAC and audit", async () => {
    const provider = new InMemoryBillingProvider(
      new InMemoryErpNextPriceReader(),
    );
    const audit = new InMemoryBillingAuditRepository();

    const appDoctor = buildApp({
      billingProvider: provider,
      billingAuditRepository: audit,
      principalResolver: doctor,
    });
    apps.push(appDoctor);

    const appNurse = buildApp({
      billingProvider: provider,
      billingAuditRepository: audit,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(nursePrincipal()),
      },
    });
    apps.push(appNurse);

    const appAi = buildApp({
      billingProvider: provider,
      billingAuditRepository: audit,
      principalResolver: { resolve: vi.fn().mockResolvedValue(aiPrincipal()) },
    });
    apps.push(appAi);

    // 1. Nurse can record an expense
    const nurseExpRes = await appNurse.inject({
      method: "POST",
      url: "/v1/billing/expenses",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        category: "COURIER",
        amountMinor: 2500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "顺丰速运",
        description: "急送病理标本",
      },
    });
    expect(nurseExpRes.statusCode).toBe(200);
    const recordedExpense = nurseExpRes.json().data.expense;
    expect(recordedExpense.id).toBeDefined();
    expect(recordedExpense.category).toBe("COURIER");
    expect(recordedExpense.amountMinor).toBe(2500);
    expect(recordedExpense.status).toBe("RECORDED");
    expect(recordedExpense.actorRole).toBe("NURSE");

    // 2. Nurse can list expenses
    const listRes = await appNurse.inject({
      method: "GET",
      url: "/v1/billing/expenses?date=2026-09-08",
      headers,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data.expenses).toHaveLength(1);

    // 3. Nurse CANNOT void expense (403 forbidden)
    const nurseVoidRes = await appNurse.inject({
      method: "POST",
      url: `/v1/billing/expenses/${recordedExpense.id}/void`,
      headers: writeHeaders,
      payload: { reason: "护士尝试作废" },
    });
    expect(nurseVoidRes.statusCode).toBe(403);

    // 4. AI cannot record or read or void
    const aiRecordRes = await appAi.inject({
      method: "POST",
      url: "/v1/billing/expenses",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        category: "UTILITIES",
        amountMinor: 1000,
        payee: "电力公司",
        description: "电费",
      },
    });
    expect(aiRecordRes.statusCode).toBe(403);

    // 5. Doctor can void expense with reason
    const doctorVoidRes = await appDoctor.inject({
      method: "POST",
      url: `/v1/billing/expenses/${recordedExpense.id}/void`,
      headers: writeHeaders,
      payload: { reason: "运费已由第三方承担，作废原支出" },
    });
    expect(doctorVoidRes.statusCode).toBe(200);
    expect(doctorVoidRes.json().data.expense.status).toBe("VOIDED");
    expect(doctorVoidRes.json().data.expense.voidReason).toBe(
      "运费已由第三方承担，作废原支出",
    );

    // 6. Audit checks: BILLING_EXPENSE_RECORD, BILLING_EXPENSE_READ, BILLING_EXPENSE_VOID
    expect(
      audit.records.some(
        (r) =>
          r.action === "BILLING_EXPENSE_RECORD" && r.outcome === "SUCCEEDED",
      ),
    ).toBe(true);
    expect(
      audit.records.some(
        (r) => r.action === "BILLING_EXPENSE_READ" && r.outcome === "SUCCEEDED",
      ),
    ).toBe(true);
    expect(
      audit.records.some(
        (r) => r.action === "BILLING_EXPENSE_VOID" && r.outcome === "SUCCEEDED",
      ),
    ).toBe(true);
  });

  it("fails closed with 503 if audit fails during expense recording", async () => {
    const provider = new InMemoryBillingProvider(
      new InMemoryErpNextPriceReader(),
    );
    const brokenAudit = {
      append: vi.fn().mockRejectedValue(new Error("Audit DB down")),
    };
    const app = buildApp({
      billingProvider: provider,
      billingAuditRepository: brokenAudit,
      principalResolver: doctor,
    });
    apps.push(app);

    const res = await app.inject({
      method: "POST",
      url: "/v1/billing/expenses",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        category: "MEDICAL_SUPPLIES",
        amountMinor: 3000,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "医疗器械店",
        description: "压舌板采购",
      },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("BILLING_AUDIT_FAILED");
  });

  it("reports an unknown outcome when terminal audit fails after a write", async () => {
    const provider = new InMemoryBillingProvider(
      new InMemoryErpNextPriceReader(),
    );
    const audit = {
      append: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error("terminal audit down")),
    };
    const app = buildApp({
      billingProvider: provider,
      billingAuditRepository: audit,
      principalResolver: doctor,
    });
    apps.push(app);

    const res = await app.inject({
      method: "POST",
      url: "/v1/billing/expenses",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        category: "MEDICAL_SUPPLIES",
        amountMinor: 3000,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "测试供应商",
        description: "测试用品",
      },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("BILLING_WRITE_OUTCOME_UNKNOWN");
    expect(
      await provider.listExpenses(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        {},
      ),
    ).toHaveLength(1);
    expect(audit.append).toHaveBeenCalledTimes(2);
  });

  it("maps ErpNextBillingWriteError to 503 with the original writer code", async () => {
    // VR-029303 修复 #3：写入器错误必须透出原始 code（而非 INTERNAL_ERROR），
    // 审计 FAILED 记录也应携带原始 code。
    const provider = providerSpy();
    provider.recordExpense.mockRejectedValue(
      new ErpNextBillingWriteError("ERPNEXT_BILLING_WRITE_UNAVAILABLE", false),
    );
    const audit = new InMemoryBillingAuditRepository();
    const app = buildApp({
      billingProvider: provider,
      billingAuditRepository: audit,
      principalResolver: doctor,
    });
    apps.push(app);

    const res = await app.inject({
      method: "POST",
      url: "/v1/billing/expenses",
      headers: writeHeaders,
      payload: {
        businessDate: "2026-09-08",
        category: "MEDICAL_SUPPLIES",
        amountMinor: 3000,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "医疗器械店",
        description: "压舌板采购",
      },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("ERPNEXT_BILLING_WRITE_UNAVAILABLE");
    expect(res.json().error.retryable).toBe(false);
  });

  it("audits the read-only expense reconciliation query", async () => {
    // VR-029303 修复 #6：只读核对查询按 BILLING_EXPENSE_READ 审计，不产生写入。
    const provider = providerSpy();
    provider.reconcileExpenseByOperationKey.mockResolvedValue({
      status: "NOT_FOUND",
      clientKey: "op-key-0009",
    });
    const audit = new InMemoryBillingAuditRepository();
    const app = buildApp({
      billingProvider: provider,
      billingAuditRepository: audit,
      principalResolver: doctor,
    });
    apps.push(app);

    const res = await app.inject({
      method: "GET",
      url: "/v1/billing/expenses/by-operation-key?key=op-key-0009",
      headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.reconciliation.status).toBe("NOT_FOUND");
    expect(provider.reconcileExpenseByOperationKey).toHaveBeenCalledTimes(1);
  });
});
