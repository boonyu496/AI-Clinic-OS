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
      actorId: "doctor-1",
      actorRole: "DOCTOR",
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
        "doctor-1",
        "DOCTOR",
        "patient-7",
        "encounter-current",
        "correlation-7",
      ]),
    );
    expect(values.some((value) => value === "咳嗽两天")).toBe(false);
    expect(values.at(-1)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("records an authentication-succeeded event scoped by tenant, clinic and correlation id without credentials", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const database: SqlExecutor = { query };
    const repository = new PostgresWorkspaceAccessAuditRepository(database);

    await repository.recordAuthenticationEvent({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "login-42",
    });

    expect(query).toHaveBeenCalledTimes(1);
    const sql = query.mock.calls[0]?.[0] as string;
    const values = query.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain("authentication_audit_event");
    expect(sql).toContain("correlation_id");
    expect(values).toEqual(
      expect.arrayContaining([
        "tenant-a",
        "clinic-a",
        "AUTHENTICATION_SUCCEEDED",
        "doctor-1",
        "DOCTOR",
        "login-42",
      ]),
    );
    expect(
      values.some(
        (value) => typeof value === "string" && value.includes("Bearer"),
      ),
    ).toBe(false);
    expect(values.at(-1)).toMatch(/^[a-f0-9]{64}$/);
  });
});
