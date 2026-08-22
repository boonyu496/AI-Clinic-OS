import { describe, expect, it, vi } from "vitest";
import {
  LocalInventoryStatusProvider,
  type InventoryStatusSqlExecutor,
} from "./local-inventory-status-provider.js";

const drugId = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101";
const now = new Date("2026-08-24T03:00:00.000Z");

function row(overrides: Record<string, unknown> = {}) {
  return {
    reported_status: "IN_STOCK" as const,
    source_system: "LOCAL_MVP_STATUS" as const,
    source_updated_at: new Date("2026-08-24T02:00:00.000Z"),
    valid_until: new Date("2026-08-24T06:00:00.000Z"),
    ...overrides,
  };
}

function database(
  responses: Array<{ rows: unknown[] }>,
): InventoryStatusSqlExecutor & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn();
  for (const response of responses) query.mockResolvedValueOnce(response);
  return { query };
}

describe("LocalInventoryStatusProvider", () => {
  it("returns a fresh reported status only within the requested tenant and clinic scope", async () => {
    const db = database([{ rows: [row()] }]);
    const provider = new LocalInventoryStatusProvider(db, () => now);

    await expect(
      provider.findByDrugId(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        drugId,
      ),
    ).resolves.toEqual({
      drugId,
      status: "IN_STOCK",
      source: {
        system: "LOCAL_MVP_STATUS",
        label: "本地 MVP 库存状态快照",
      },
      sourceUpdatedAt: "2026-08-24T02:00:00.000Z",
      validUntil: "2026-08-24T06:00:00.000Z",
      evaluatedAt: "2026-08-24T03:00:00.000Z",
    });

    const sql = db.query.mock.calls[0]?.[0] as string;
    const values = db.query.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain("tenant_id = $1");
    expect(sql).toContain("clinic_id = $2");
    expect(sql).toContain("drug_catalog_item_id = $3");
    expect(values).toEqual(["tenant-a", "clinic-a", drugId]);
  });

  it("returns NOT_TRACKED when no inventory status snapshot exists in scope", async () => {
    const provider = new LocalInventoryStatusProvider(
      database([{ rows: [] }]),
      () => now,
    );

    await expect(
      provider.findByDrugId(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        drugId,
      ),
    ).resolves.toEqual({
      drugId,
      status: "NOT_TRACKED",
      source: null,
      sourceUpdatedAt: null,
      validUntil: null,
      evaluatedAt: "2026-08-24T03:00:00.000Z",
    });
  });

  it("returns UNAVAILABLE without exposing a reported status when a snapshot has expired", async () => {
    const provider = new LocalInventoryStatusProvider(
      database([
        {
          rows: [
            row({
              reported_status: "OUT_OF_STOCK",
              valid_until: new Date("2026-08-24T03:00:00.000Z"),
            }),
          ],
        },
      ]),
      () => now,
    );

    await expect(
      provider.findByDrugId(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        drugId,
      ),
    ).resolves.toEqual({
      drugId,
      status: "UNAVAILABLE",
      source: null,
      sourceUpdatedAt: null,
      validUntil: null,
      evaluatedAt: "2026-08-24T03:00:00.000Z",
    });
  });

  it("returns UNAVAILABLE when the local read fails", async () => {
    const query = vi.fn().mockRejectedValue(new Error("database unavailable"));
    const provider = new LocalInventoryStatusProvider({ query }, () => now);

    await expect(
      provider.findByDrugId(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        drugId,
      ),
    ).resolves.toMatchObject({
      drugId,
      status: "UNAVAILABLE",
      source: null,
    });
  });
});
