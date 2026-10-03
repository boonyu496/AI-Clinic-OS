import { describe, expect, it, vi } from "vitest";
import { PostgresFollowUpAuditRepository } from "./follow-up-audit-repository.js";

describe("PostgresFollowUpAuditRepository", () => {
  it("stores minimum scoped references and a hash without follow-up content", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresFollowUpAuditRepository({ query });
    await repository.append({
      context: { tenantId: "ten-a", clinicId: "cli-a" },
      actorId: "staff-1",
      actorRole: "NURSE",
      correlationId: "correlation-1",
      action: "FOLLOW_UP_CREATE",
      outcome: "SUCCEEDED",
      patientId: "patient-1",
      encounterId: "encounter-1",
      followUpId: "follow-up-1",
      idempotencyKey: "follow-up-key-1",
    });

    const [sql, values] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO follow_up_audit_event");
    expect(values).toEqual(
      expect.arrayContaining([
        "ten-a",
        "cli-a",
        "FOLLOW_UP_CREATE",
        "SUCCEEDED",
        "staff-1",
        "NURSE",
        "patient-1",
        "encounter-1",
        "follow-up-1",
        "correlation-1",
      ]),
    );
    expect(values).not.toContain("RESULT_REVIEW");
    expect(values[11]).toMatch(/^[a-f0-9]{64}$/);
  });
});
