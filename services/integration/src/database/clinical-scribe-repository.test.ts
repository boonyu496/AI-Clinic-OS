import { describe, expect, it, vi } from "vitest";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresClinicalScribeRepository } from "./clinical-scribe-repository.js";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  tenant_id: "tenant-a",
  clinic_id: "clinic-a",
  encounter_id: "enc-1",
  patient_id: "patient-1",
  actor_id: "doctor-1",
  actor_role: "DOCTOR" as const,
  status: "RECORDING" as const,
  storage_state: "READY" as const,
  storage_object_ref: "scribe/container-1",
  consent_material_version: "synthetic-v1",
  consent_material_hash: "a".repeat(64),
  consent_subject: "PATIENT" as const,
  consent_method: "VERBAL" as const,
  consent_confirmed_at: new Date("2026-09-06T09:55:00.000Z"),
  version: 1,
  started_at: new Date("2026-09-06T10:00:00.000Z"),
  updated_at: new Date("2026-09-06T10:00:00.000Z"),
  stopped_at: null,
  consent_withdrawn_at: null,
  expires_at: new Date("2026-09-07T10:00:00.000Z"),
};

function database(
  responses: Array<{ rows: unknown[] } | Error>,
): TransactionalSqlExecutor & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn(async () => {
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response ?? { rows: [] };
  });
  return {
    query,
    async transaction<T>(work: (transaction: SqlExecutor) => Promise<T>) {
      return work({ query });
    },
  };
}

describe("PostgresClinicalScribeRepository", () => {
  it("audits a scoped session read before returning it", async () => {
    const db = database([{ rows: [row] }, { rows: [] }]);
    const repository = new PostgresClinicalScribeRepository(db);
    await expect(
      repository.readCurrentSession({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        encounterId: "enc-1",
        actor: { id: "doctor-1", role: "DOCTOR" },
        correlationId: "corr-1",
      }),
    ).resolves.toMatchObject({ id: row.id, patientId: "patient-1" });
    expect(db.query).toHaveBeenCalledTimes(2);
    expect(db.query.mock.calls[0]?.[0]).toContain(
      "tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3",
    );
    expect(db.query.mock.calls[0]?.[0]).toContain(
      "WHEN status IN ('RECORDING', 'PAUSED') THEN 0",
    );
    expect(db.query.mock.calls[1]?.[0]).toContain(
      "INSERT INTO clinical_scribe_audit_event",
    );
  });

  it("looks up a named session without writing a current-session view audit", async () => {
    const db = database([{ rows: [row] }]);
    const repository = new PostgresClinicalScribeRepository(db);
    await expect(
      repository.findScopedSession({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        encounterId: "enc-1",
        sessionId: row.id,
        actor: { id: "doctor-1", role: "DOCTOR" },
        correlationId: "corr-1",
      }),
    ).resolves.toMatchObject({ id: row.id, patientId: "patient-1" });
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(db.query.mock.calls[0]?.[0]).toContain("AND id = $4");
    expect(db.query.mock.calls[0]?.[1]).toEqual([
      "tenant-a",
      "clinic-a",
      "enc-1",
      row.id,
    ]);
  });

  it("fails the transactional start when append-only audit fails", async () => {
    const db = database([
      { rows: [] },
      { rows: [] },
      { rows: [row] },
      new Error("audit unavailable"),
    ]);
    const repository = new PostgresClinicalScribeRepository(db);
    await expect(
      repository.createSession({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        encounterId: "enc-1",
        patientId: "patient-1",
        actor: { id: "doctor-1", role: "DOCTOR" },
        correlationId: "corr-1",
        idempotencyKey: "start-key-0001",
        sessionId: row.id,
        storageObjectRef: row.storage_object_ref,
        consent: {
          materialVersion: "synthetic-v1",
          materialContentSha256: "a".repeat(64),
          subject: "PATIENT",
          method: "VERBAL",
          confirmedAt: "2026-09-06T09:55:00.000Z",
          explicitlyConfirmed: true,
        },
        startedAt: "2026-09-06T10:00:00.000Z",
        expiresAt: "2026-09-07T10:00:00.000Z",
      }),
    ).rejects.toThrow("audit unavailable");
    expect(db.query.mock.calls[2]?.[0]).toContain(
      "INSERT INTO clinical_scribe_session",
    );
    expect(db.query.mock.calls[3]?.[0]).toContain(
      "INSERT INTO clinical_scribe_audit_event",
    );
  });

  it("rejects a stale transition version before writing", async () => {
    const db = database([{ rows: [] }, { rows: [{ ...row, version: 2 }] }]);
    const repository = new PostgresClinicalScribeRepository(db);
    await expect(
      repository.transitionSession({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        encounterId: "enc-1",
        sessionId: row.id,
        actor: { id: "doctor-1", role: "DOCTOR" },
        action: "PAUSE",
        expectedVersion: 1,
        idempotencyKey: "pause-key-0001",
        correlationId: "corr-1",
        occurredAt: "2026-09-06T10:05:00.000Z",
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "CLINICAL_SCRIBE_VERSION_CONFLICT",
    });
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it("casts reused pause-update placeholders so Postgres can type $5 and $7", async () => {
    const pausedRow = {
      ...row,
      status: "PAUSED" as const,
      version: 2,
      updated_at: new Date("2026-09-06T10:05:00.000Z"),
    };
    const db = database([
      { rows: [] },
      { rows: [row] },
      { rows: [pausedRow] },
      { rows: [] },
    ]);
    const repository = new PostgresClinicalScribeRepository(db);
    await expect(
      repository.transitionSession({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        encounterId: "enc-1",
        sessionId: row.id,
        actor: { id: "doctor-1", role: "DOCTOR" },
        action: "PAUSE",
        expectedVersion: 1,
        idempotencyKey: "pause-key-0001",
        correlationId: "corr-1",
        occurredAt: "2026-09-06T10:05:00.000Z",
      }),
    ).resolves.toMatchObject({
      replayed: false,
      session: { status: "PAUSED", version: 2 },
    });
    const updateSql = String(db.query.mock.calls[2]?.[0]);
    expect(updateSql).toContain("status = $5::varchar");
    expect(updateSql).toContain("storage_state = $6::varchar");
    expect(updateSql).toContain("updated_at = $7::timestamptz");
    expect(updateSql).toContain("$5::varchar = 'STOPPED'");
    expect(updateSql).toContain("$5::varchar = 'CONSENT_WITHDRAWN'");
  });

  it("claims expired containers with a locked batch and appends system audit", async () => {
    const claimedRow = {
      ...row,
      status: "STOPPED" as const,
      storage_state: "DELETION_PENDING" as const,
      prior_storage_state: "READY" as const,
      version: 2,
      stopped_at: new Date("2026-09-07T10:00:01.000Z"),
      updated_at: new Date("2026-09-07T10:00:01.000Z"),
    };
    const db = database([{ rows: [claimedRow] }, { rows: [] }]);
    const repository = new PostgresClinicalScribeRepository(db);

    await expect(
      repository.claimExpiredSessions({
        actor: { id: "clinical-scribe-retention", role: "SYSTEM" },
        correlationId: "retention-run-1",
        occurredAt: "2026-09-07T10:00:01.000Z",
        limit: 25,
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        id: row.id,
        status: "STOPPED",
        storageState: "DELETION_PENDING",
      }),
    ]);
    expect(db.query.mock.calls[0]?.[0]).toContain("FOR UPDATE SKIP LOCKED");
    expect(db.query.mock.calls[1]?.[0]).toContain(
      "INSERT INTO clinical_scribe_audit_event",
    );
    expect(db.query.mock.calls[1]?.[1]).toContain("SESSION_EXPIRED");
  });
});
