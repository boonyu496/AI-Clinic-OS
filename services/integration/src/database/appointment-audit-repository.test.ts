import { describe, expect, it, vi } from "vitest";
import { PostgresAppointmentAuditRepository } from "./appointment-audit-repository.js";

describe("PostgresAppointmentAuditRepository", () => {
  it("stores minimum scoped references and a hash without appointment content", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresAppointmentAuditRepository({ query });
    await repository.append({
      context: { tenantId: "ten-a", clinicId: "cli-a" },
      actorId: "staff-1",
      actorRole: "NURSE",
      correlationId: "correlation-1",
      action: "APPOINTMENT_CREATE",
      outcome: "SUCCEEDED",
      patientId: "patient-1",
      appointmentId: "appointment-1",
      idempotencyKey: "appointment-key-1",
    });

    expect(query).toHaveBeenCalledOnce();
    const [sql, values] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO appointment_audit_event");
    expect(values).toEqual(
      expect.arrayContaining([
        "ten-a",
        "cli-a",
        "APPOINTMENT_CREATE",
        "SUCCEEDED",
        "staff-1",
        "NURSE",
        "patient-1",
        "appointment-1",
        "correlation-1",
      ]),
    );
    expect(values).not.toContain("NEW_CONCERN");
    expect(values[10]).toMatch(/^[a-f0-9]{64}$/);
  });
});
