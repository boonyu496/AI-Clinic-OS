import { describe, expect, it, vi } from "vitest";
import {
  IdMappingRepository,
  type SqlExecutor,
} from "./id-mapping-repository.js";

const row = {
  id: "54b30225-1f44-49cc-98e0-da026de1cf35",
  tenant_id: "tenant-a",
  clinic_id: "clinic-a",
  resource_type: "Patient",
  source_system: "medplum",
  source_id: "Patient/patient-1",
  target_system: "erpnext",
  target_id: "Customer/PAT-0001",
  sync_status: "SUCCEEDED",
  source_version: "3",
  target_version: null,
  last_correlation_id: "correlation-1",
  version: 2,
  created_at: new Date("2026-08-13T00:00:00.000Z"),
  updated_at: new Date("2026-08-13T00:01:00.000Z"),
} as const;

describe("ID mapping repository", () => {
  it("upserts by stable source identity and increments through SQL", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [row] });
    const repository = new IdMappingRepository({
      query: query as SqlExecutor["query"],
    });

    const result = await repository.upsert({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      resourceType: "Patient",
      sourceSystem: "medplum",
      sourceId: "Patient/patient-1",
      targetSystem: "erpnext",
      targetId: "Customer/PAT-0001",
      syncStatus: "SUCCEEDED",
      sourceVersion: "3",
      correlationId: "correlation-1",
    });

    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toContain("ON CONFLICT");
    expect(query.mock.calls[0]?.[1]).toEqual(
      expect.arrayContaining([
        "tenant-a",
        "clinic-a",
        "Patient",
        "Patient/patient-1",
        "Customer/PAT-0001",
      ]),
    );
    expect(result).toMatchObject({
      sourceId: "Patient/patient-1",
      targetId: "Customer/PAT-0001",
      sourceVersion: "3",
      version: 2,
    });
  });

  it("returns undefined when no source mapping exists", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new IdMappingRepository({
      query: query as SqlExecutor["query"],
    });

    await expect(
      repository.findBySource(
        "tenant-a",
        "clinic-a",
        "Patient",
        "medplum",
        "Patient/missing",
        "erpnext",
      ),
    ).resolves.toBeUndefined();
  });
});
