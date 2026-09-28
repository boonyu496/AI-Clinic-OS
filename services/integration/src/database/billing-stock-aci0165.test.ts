import { describe, expect, it, vi } from "vitest";
import { PostgresBillingChargeStore } from "./billing-charge-store.js";
import { PostgresStockPostingRepository } from "./stock-posting-repository.js";

const context = { tenantId: "tenant-lab", clinicId: "clinic-lab" };

describe("PostgresBillingChargeStore", () => {
  it("loads a charge only for the requested tenant and clinic", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          charge_json: {
            id: "chg-1",
            tenantId: "tenant-lab",
            clinicId: "clinic-lab",
            status: "DRAFT",
            settlementStatus: "DRAFT_UNPOSTED",
            currency: "CNY",
            chargeTotalMinor: 100,
            postedChargeTotalMinor: 0,
            paidTotalMinor: 0,
            refundedTotalMinor: 0,
            outstandingMinor: 100,
            businessDate: "2026-09-10",
            priceSourceContractVersion: "aci0129-erpnext-item-price-v1",
            dailyCloseContractVersion: "aci0130-daily-close-v1",
            providerReference: "erpnext:item-price:test",
            sourceOperationId: "billing:1",
            correlationId: "corr-1",
            lines: [
              {
                lineId: "line-1",
                serviceItemId: "consultation",
                serviceCodeSnapshot: "CONSULT",
                serviceNameSnapshot: "普通门诊",
                erpItemCode: "ITEM-CONSULT",
                priceListVersion: "aci0129-erpnext-item-price-v1",
                priceSource: "ERPNEXT_ITEM_PRICE",
                quantityDecimal: "1",
                unitAmountMinor: 100,
                lineAmountMinor: 100,
              },
            ],
            payments: [],
            refunds: [],
          },
        },
      ],
    });
    const store = new PostgresBillingChargeStore({ query });
    const charge = await store.get(context, "chg-1");
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("billing_charge"),
      ["tenant-lab", "clinic-lab", "chg-1"],
    );
    expect(charge?.id).toBe("chg-1");
    expect(JSON.stringify(charge)).not.toMatch(/SOAP|identityNumber/);
  });
});

describe("PostgresStockPostingRepository", () => {
  it("takes a scoped transaction lock before inspecting an existing posting key", async () => {
    const existing = {
      id: "11111111-1111-4111-8111-111111111111",
      encounterId: "enc-1",
      patientId: "pat-1",
      payloadHash: "a".repeat(64),
      status: "POSTING",
    };
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: existing.id, record_json: existing }],
      });
    const transaction = vi.fn(
      async (work: (db: { query: typeof query }) => Promise<unknown>) =>
        work({ query }),
    );
    const repository = new PostgresStockPostingRepository({
      query,
      transaction,
    });
    const result = await repository.reserve({
      context,
      encounterId: "enc-1",
      patientId: "pat-1",
      idempotencyKey: "stock-key-1",
      record: { ...existing, payloadHash: existing.payloadHash } as never,
      verification: { lines: [] } as never,
      command: {} as never,
    });
    expect(result.kind).toBe("REPLAY");
    expect(transaction).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toContain("pg_advisory_xact_lock");
    expect(query.mock.calls[1]?.[0]).toContain("idempotency_key_hash");
    expect(query).toHaveBeenCalledTimes(2);
  });
  it("lists postings by tenant, clinic, encounter and patient", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          record_json: {
            id: "11111111-1111-4111-8111-111111111111",
            encounterId: "enc-1",
            patientId: "pat-1",
            verificationId: "ver-1",
            operation: "DEDUCT",
            postingKind: "FULL",
            actorId: "doctor-1",
            actorRole: "DOCTOR",
            lines: [],
            payloadHash: "a".repeat(64),
            status: "POSTED",
            stockMutated: true,
            sourceEventId: "stock:1",
            mappingVersion: "aci0127-stock-posting-v1",
            createdAt: "2026-09-10T00:00:00.000Z",
            updatedAt: "2026-09-10T00:00:00.000Z",
          },
        },
      ],
    });
    const repository = new PostgresStockPostingRepository({ query });
    const rows = await repository.listByEncounter({
      context,
      encounterId: "enc-1",
      patientId: "pat-1",
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("stock_posting"),
      ["tenant-lab", "clinic-lab", "enc-1", "pat-1"],
    );
    expect(rows[0]?.status).toBe("POSTED");
  });
});
