import { describe, expect, it, vi } from "vitest";
import type { SqlExecutor } from "./encounter-note-repository.js";
import { PostgresWorkspaceAccessAuditRepository } from "./workspace-access-audit-repository.js";

describe("PostgresWorkspaceAccessAuditRepository", () => {
  it("records a minimum-necessary, append-only patient-history access event without raw note text", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const database: SqlExecutor = { query };
    const repository = new PostgresWorkspaceAccessAuditRepository(database);

    await repository.recordPatientHistoryRead({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      patientId: "patient-7",
      encounterId: "encounter-current",
      actorId: "clinician-1",
      actorRole: "CLINICIAN",
      correlationId: "correlation-7",
      historyEncounterIds: ["encounter-older", "encounter-newer"],
    });

    expect(query).toHaveBeenCalledTimes(1);
    const sql = query.mock.calls[0]?.[0] as string;
    const values = query.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain("workspace_access_audit_event");
    expect(sql).toContain("resource_hash");
    expect(values).toEqual(
      expect.arrayContaining([
        "tenant-a",
        "clinic-a",
        "DOCTOR_WORKSPACE_HISTORY_VIEWED",
        "clinician-1",
        "CLINICIAN",
        "patient-7",
        "encounter-current",
        "correlation-7",
      ]),
    );
    expect(values.some((value) => value === "咳嗽两天")).toBe(false);
    expect(values.at(-1)).toMatch(/^[a-f0-9]{64}$/);
  });
});
