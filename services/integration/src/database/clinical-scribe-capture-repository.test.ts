import { describe, expect, it, vi } from "vitest";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresClinicalScribeCaptureRepository } from "./clinical-scribe-capture-repository.js";

const expiry = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  actor: { id: "clinical-scribe-retention", role: "SYSTEM" as const },
  doctorId: "doctor-a",
  correlationId: "retention-1",
  encounterId: "enc-1",
  sessionId: "11111111-1111-4111-8111-111111111111",
  occurredAt: "2026-09-07T10:00:01.000Z",
};

function database(responses: Array<{ rows: unknown[] } | Error>) {
  const query = vi.fn(async () => {
    const result = responses.shift();
    if (result instanceof Error) throw result;
    return result ?? { rows: [] };
  });
  const transaction = vi.fn(
    async <T>(work: (executor: SqlExecutor) => Promise<T>) => work({ query }),
  );
  return { query, transaction } as TransactionalSqlExecutor & {
    query: typeof query;
    transaction: typeof transaction;
  };
}

describe("PostgresClinicalScribeCaptureRepository retention", () => {
  it("refuses chunk deletion without an audited expiry claim", async () => {
    const db = database([{ rows: [] }]);
    const repository = new PostgresClinicalScribeCaptureRepository(
      db,
      "ab".repeat(32),
    );

    await expect(repository.expireSessionChunks(expiry)).rejects.toMatchObject({
      code: "CAPTURE_RETENTION_NOT_CLAIMED",
    });
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(String(db.query.mock.calls[0]?.[0])).toContain(
      "storage_state = 'DELETION_PENDING'",
    );
    expect(String(db.query.mock.calls[0]?.[0])).toContain("FOR UPDATE");
  });

  it("locks an expired run, blocks uploads, deletes scoped chunks and audits", async () => {
    const db = database([
      { rows: [{ id: expiry.sessionId }] },
      { rows: [{ state: "INTERRUPTED", device_id: "device-1" }] },
      { rows: [] },
      { rows: [] },
      { rows: [{ id: "chunk-1" }] },
      { rows: [] },
    ]);
    const repository = new PostgresClinicalScribeCaptureRepository(
      db,
      "ab".repeat(32),
    );

    await expect(repository.expireSessionChunks(expiry)).resolves.toBe(1);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    const statements = db.query.mock.calls.map(([sql]) => String(sql));
    expect(statements[1]).toContain("FOR UPDATE");
    expect(statements[2]).toContain("state = 'FAILED'");
    expect(statements[4]).toContain("RETURNING id");
    expect(db.query.mock.calls[4]?.[1]).toEqual([
      expiry.context.tenantId,
      expiry.context.clinicId,
      expiry.encounterId,
      expiry.sessionId,
      expiry.doctorId,
    ]);
    expect(db.query.mock.calls[5]?.[1]).toContain("CAPTURE_CHUNKS_DELETED");
  });

  it("propagates audit failure from the deletion transaction", async () => {
    const db = database([
      { rows: [{ id: expiry.sessionId }] },
      { rows: [{ state: "FAILED", device_id: "device-1" }] },
      { rows: [{ id: "chunk-1" }] },
      new Error("audit unavailable"),
    ]);
    const repository = new PostgresClinicalScribeCaptureRepository(
      db,
      "ab".repeat(32),
    );

    await expect(repository.expireSessionChunks(expiry)).rejects.toThrow(
      "audit unavailable",
    );
    expect(db.transaction).toHaveBeenCalledTimes(1);
  });
});

describe("ACI0311 SQL binding contract (not real PostgreSQL)", () => {
  const input = {
    context: { tenantId: "tenant-a", clinicId: "clinic-a" },
    actor: { id: "doctor-a", role: "DOCTOR" as const },
    correlationId: "binding-test",
    occurredAt: "2026-10-07T00:00:00Z",
    deviceId: "device-a",
    expectedBindingVersion: 0,
    encounterId: "b",
    patientLabel: "张*",
  };
  const row = {
    id: "device-a",
    state: "BUSY",
    last_heartbeat_at: new Date(input.occurredAt),
    active_encounter_id: "a",
    active_patient_label: "张*",
    binding_version: 0,
  };
  it("locks the scoped device and includes interruption, CAS update and both audits in one transaction", async () => {
    const db = database([
      { rows: [row] },
      { rows: [{ session_id: "old", encounter_id: "a" }] },
      {
        rows: [
          {
            ...row,
            state: "READY",
            active_encounter_id: "b",
            binding_version: 1,
          },
        ],
      },
      { rows: [] },
      { rows: [] },
    ]);
    const r = new PostgresClinicalScribeCaptureRepository(db, "ab".repeat(32));
    expect(await r.setActiveEncounter(input)).toMatchObject({
      activeEncounterId: "b",
      bindingVersion: 1,
    });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    const sql = db.query.mock.calls.map(([q]) => String(q));
    expect(sql[0]).toContain("FOR UPDATE");
    expect(sql[0]).toContain(
      "tenant_id=$1 AND clinic_id=$2 AND doctor_id=$3 AND id=$4",
    );
    expect(sql[1]).toContain("command_action=NULL");
    expect(sql[2]).toContain("binding_version=binding_version+1");
    expect(sql[2]).toContain("active_encounter_id=$4::varchar");
    expect(sql[2]).toContain("active_patient_label=$5::varchar");
    expect(db.query.mock.calls[3]?.[1]).toContain("CAPTURE_ENCOUNTER_BOUND");
    expect(db.query.mock.calls[4]?.[1]).toContain("CAPTURE_INTERRUPTED");
  });
  it("propagates required audit failure out of the transaction", async () => {
    const db = database([
      { rows: [row] },
      { rows: [] },
      { rows: [{ ...row, binding_version: 1 }] },
      new Error("audit unavailable"),
    ]);
    await expect(
      new PostgresClinicalScribeCaptureRepository(
        db,
        "ab".repeat(32),
      ).setActiveEncounter(input),
    ).rejects.toMatchObject({
      code: "CLINICAL_SCRIBE_AUDIT_FAILED",
      statusCode: 503,
    });
    expect(db.transaction).toHaveBeenCalledTimes(1);
  });
  it("does not update a binding after a stale CAS", async () => {
    const db = database([{ rows: [{ ...row, binding_version: 1 }] }]);
    await expect(
      new PostgresClinicalScribeCaptureRepository(
        db,
        "ab".repeat(32),
      ).setActiveEncounter(input),
    ).rejects.toMatchObject({ code: "CAPTURE_BINDING_CONFLICT" });
    expect(db.query).toHaveBeenCalledTimes(1);
  });
});
