import { describe, expect, it, vi } from "vitest";
import { PostgresDisplayPreferencesRepository } from "./display-preferences-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

describe("PostgresDisplayPreferencesRepository", () => {
  it("finds a preference only through the exact tenant, clinic and staff scope", async () => {
    const query = vi.fn(async () => ({
      rows: [
        {
          tenant_id: "tenant-a",
          clinic_id: "clinic-a",
          user_id: "11111111-1111-4111-8111-111111111111",
          font_size: "LARGE",
          version: 3,
          updated_at: "2026-08-23T12:00:00.000Z",
        },
      ],
    }));
    const repository = new PostgresDisplayPreferencesRepository({
      query,
    } as never);

    await expect(
      repository.find({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId: "11111111-1111-4111-8111-111111111111",
      }),
    ).resolves.toMatchObject({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      staffId: "11111111-1111-4111-8111-111111111111",
      fontSize: "LARGE",
      version: 3,
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(
        "WHERE tenant_id = $1 AND clinic_id = $2 AND user_id = $3",
      ),
      ["tenant-a", "clinic-a", "11111111-1111-4111-8111-111111111111"],
    );
  });

  it("updates only the expected version and returns no record after a conflict", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const repository = new PostgresDisplayPreferencesRepository({
      query,
      transaction: async (
        work: (transaction: SqlExecutor) => Promise<unknown>,
      ) => work({ query }),
    } as never);

    await expect(
      repository.save({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId: "11111111-1111-4111-8111-111111111111",
        fontSize: "EXTRA_LARGE",
        expectedVersion: 2,
        idempotencyKey: "repository-conflict-1",
      }),
    ).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("AND version = $5"),
      [
        "tenant-a",
        "clinic-a",
        "11111111-1111-4111-8111-111111111111",
        "EXTRA_LARGE",
        2,
      ],
    );
  });
});
