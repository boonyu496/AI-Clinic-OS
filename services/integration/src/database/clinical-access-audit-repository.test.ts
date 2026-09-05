import { describe, expect, it, vi } from "vitest";
import { PostgresClinicalAccessAuditRepository } from "./clinical-access-audit-repository.js";

describe("PostgresClinicalAccessAuditRepository", () => {
  it("stores minimum-necessary identifiers and a hash, not clinical values", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresClinicalAccessAuditRepository({ query });
    await repository.recordRead({
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      eventType: "VITAL_SIGNS_VIEWED",
      patientId: "patient-1",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-1",
      resourceIds: ["observation-1"],
    });
    const values = query.mock.calls[0]?.[1] as unknown[];
    expect(values).toEqual(
      expect.arrayContaining([
        "tenant-a",
        "clinic-a",
        "VITAL_SIGNS_VIEWED",
        "patient-1",
        "doctor-1",
        "corr-1",
      ]),
    );
    expect(values).not.toContain(120);
    expect(values.at(-1)).toMatch(/^[a-f0-9]{64}$/);
  });
});
