import { describe, expect, it, vi } from "vitest";
import type { SqlExecutor } from "./encounter-note-repository.js";
import {
  PostgresEncounterAccessAuditRepository,
  encounterSummaryReferenceHash,
} from "./encounter-access-audit-repository.js";

describe("PostgresEncounterAccessAuditRepository", () => {
  it("records an ENCOUNTER_SUMMARY_VIEWED audit event with required fields and sha256 resource_hash", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const database: SqlExecutor = { query };
    const repository = new PostgresEncounterAccessAuditRepository(database);

    const input = {
      tenantId: "ten_default",
      clinicId: "cli_main",
      patientId: "pat_123",
      encounterId: "enc_456",
      actorId: "doc_789",
      actorRole: "DOCTOR",
      correlationId: "corr_abc",
    };

    await repository.recordEncounterSummaryRead(input);

    expect(query).toHaveBeenCalledTimes(1);
    const sql = query.mock.calls[0]?.[0] as string;
    const values = query.mock.calls[0]?.[1] as unknown[];

    expect(sql).toContain("workspace_access_audit_event");
    expect(sql).toContain("event_type");
    expect(values).toEqual(
      expect.arrayContaining([
        "ten_default",
        "cli_main",
        "ENCOUNTER_SUMMARY_VIEWED",
        "doc_789",
        "DOCTOR",
        "pat_123",
        "enc_456",
        "corr_abc",
      ]),
    );
    expect(values.at(-1)).toBe(encounterSummaryReferenceHash(input));
    expect(values.at(-1)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("propagates database errors when audit insertion fails", async () => {
    const query = vi.fn().mockRejectedValue(new Error("DB connection lost"));
    const database: SqlExecutor = { query };
    const repository = new PostgresEncounterAccessAuditRepository(database);

    await expect(
      repository.recordEncounterSummaryRead({
        tenantId: "ten_default",
        clinicId: "cli_main",
        patientId: "pat_123",
        encounterId: "enc_456",
        actorId: "doc_789",
        actorRole: "DOCTOR",
        correlationId: "corr_abc",
      }),
    ).rejects.toThrow("DB connection lost");
  });
});
