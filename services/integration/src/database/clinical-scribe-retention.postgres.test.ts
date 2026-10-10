import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { ClinicalScribeApplicationService } from "../application/clinical-scribe-application-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import { PostgresClinicalScribeAudioStorage } from "./clinical-scribe-audio-storage.js";
import { PostgresClinicalScribeCaptureRepository } from "./clinical-scribe-capture-repository.js";
import { PostgresClinicalScribeRepository } from "./clinical-scribe-repository.js";
import { PostgresSqlDatabase } from "./encounter-note-repository.js";

// Only an explicitly supplied disposable synthetic database is used. No platform
// credentials, clinical gateway, provider, microphone or production DB is used.
const databaseUrl = process.env.ACI0347_TEST_DATABASE_URL;
const withPostgres = databaseUrl ? describe : describe.skip;
const initialTime = "2026-10-09T10:00:00.000Z";
const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

withPostgres("W11 real PostgreSQL recording retention and recovery", () => {
  let pool: Pool;
  let scopedPool: Pool;
  let schema: string;
  let database: PostgresSqlDatabase;
  let sessions: PostgresClinicalScribeRepository;
  let capture: PostgresClinicalScribeCaptureRepository;
  let storage: PostgresClinicalScribeAudioStorage;
  let service: ClinicalScribeApplicationService;
  let currentTime: Date;

  beforeAll(() => {
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
  });
  beforeEach(async () => {
    schema = `aci0347_${randomUUID().replaceAll("-", "")}`;
    await pool.query(`CREATE SCHEMA ${schema}`);
    scopedPool = new Pool({
      connectionString: databaseUrl,
      max: 4,
      options: `-c search_path=${schema}`,
    });
    database = new PostgresSqlDatabase(scopedPool);
    for (const name of [
      "0002_create_encounter_note_draft.sql",
      "0012_create_clinical_scribe_session.sql",
      "0019_create_staff_identity_lifecycle.sql",
      "0031_clinic_scribe_runtime_custody.sql",
      "0032_platform_provider_secret_and_clinic_capability.sql",
      "0038_platform_tenant_clinic_lifecycle.sql",
      "0039_platform_scribe_security_remediation.sql",
      "0040_clinical_scribe_repeat_sessions.sql",
      "0042_clinical_scribe_remote_capture.sql",
      "0074_clinical_scribe_device_active_encounter.sql",
      "0075_clinical_scribe_binding_safety.sql",
      "0076_clinical_scribe_visit_segments.sql",
    ]) {
      await database.query(
        await readFile(
          new URL(`../../migrations/${name}`, import.meta.url),
          "utf8",
        ),
        [],
      );
    }
    sessions = new PostgresClinicalScribeRepository(database);
    capture = new PostgresClinicalScribeCaptureRepository(
      database,
      "ab".repeat(32),
    );
    storage = new PostgresClinicalScribeAudioStorage(database, "ab".repeat(32));
    currentTime = new Date(initialTime);
    // Retention is an internal system worker; a clinical access would be a test
    // failure. Authorization of patient-facing routes is tested separately.
    const gateway = {
      getEncounter: async () => {
        throw new Error("Retention must not access FHIR");
      },
    } as unknown as ClinicalGateway;
    service = new ClinicalScribeApplicationService({
      clinicalGateway: gateway,
      repository: sessions,
      audioStorage: storage,
      captureRepository: capture,
      now: () => currentTime,
    });
  });
  afterEach(async () => {
    if (!/^aci0347_[a-f0-9]{32}$/.test(schema))
      throw new Error("Unsafe fixture schema");
    await scopedPool?.end();
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  });
  afterAll(async () => {
    await pool?.end();
  });

  const seed = async (label = "a", expiresAt = "2026-10-09T09:59:59.000Z") => {
    const identity = {
      context: {
        tenantId: `controlled-tenant-${label}`,
        clinicId: `controlled-clinic-${label}`,
      },
      actor: { id: `controlled-doctor-${label}`, role: "DOCTOR" as const },
      correlationId: "aci0347-controlled-retention",
      occurredAt: initialTime,
    };
    const encounterId = `controlled-encounter-${label}`;
    const sessionId = randomUUID();
    const deviceId = randomUUID();
    await capture.armDevice({ ...identity, deviceId });
    const container = await storage.createEncryptedSessionContainer({
      context: identity.context,
      encounterId,
      sessionId,
      expiresAt,
    });
    await database.query(
      `INSERT INTO clinical_scribe_session
       (id,tenant_id,clinic_id,encounter_id,patient_id,actor_id,actor_role,status,storage_state,storage_object_ref,
        consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,
        start_idempotency_key_hash,started_at,updated_at,expires_at)
       VALUES($1,$2,$3,$4,'controlled-patient',$5,'DOCTOR','RECORDING','READY',$6,
        'synthetic-test-only',$7,'PATIENT','VERBAL',$8,$9,$8,$8,$10)`,
      [
        sessionId,
        identity.context.tenantId,
        identity.context.clinicId,
        encounterId,
        identity.actor.id,
        container.storageObjectRef,
        digest("synthetic-material"),
        initialTime,
        digest(sessionId),
        expiresAt,
      ],
    );
    await database.query(
      `INSERT INTO clinical_scribe_capture_run
       (session_id,tenant_id,clinic_id,doctor_id,encounter_id,device_id,state,command_action,command_version,command_issued_at,last_heartbeat_at)
       VALUES($1,$2,$3,$4,$5,$6,'RECORDING','START',1,$7,$7)`,
      [
        sessionId,
        identity.context.tenantId,
        identity.context.clinicId,
        identity.actor.id,
        encounterId,
        deviceId,
        initialTime,
      ],
    );
    await database.query(
      "UPDATE clinical_scribe_capture_device SET state='BUSY' WHERE id=$1",
      [deviceId],
    );
    const bytes = new Uint8Array([82, 73, 70, 70, 0, 1, 2, 3]);
    const upload = {
      ...identity,
      encounterId,
      sessionId,
      deviceId,
      manifest: {
        sequence: 0,
        durationMs: 100,
        byteLength: bytes.length,
        contentSha256: digest(bytes),
      },
      bytes,
    };
    await capture.writeChunk(upload);
    return {
      ...identity,
      encounterId,
      sessionId,
      deviceId,
      storageObjectRef: container.storageObjectRef,
      upload,
    };
  };
  type Fixture = Awaited<ReturnType<typeof seed>>;
  const claim = () =>
    sessions.claimExpiredSessions({
      actor: { id: "clinical-scribe-retention", role: "SYSTEM" },
      correlationId: "aci0347-retention-claim",
      occurredAt: currentTime.toISOString(),
      limit: 50,
    });
  const expire = (fixture: Fixture) =>
    capture.expireSessionChunks({
      context: fixture.context,
      actor: { id: "clinical-scribe-retention", role: "SYSTEM" },
      doctorId: fixture.actor.id,
      correlationId: fixture.correlationId,
      encounterId: fixture.encounterId,
      sessionId: fixture.sessionId,
      occurredAt: currentTime.toISOString(),
    });
  const state = async (fixture: Fixture) => {
    const result = await database.query(
      `SELECT s.status,s.storage_state,s.version,r.state AS run_state,r.failure_code,d.state AS device_state,
       (SELECT count(*)::int FROM clinical_scribe_audio_chunk WHERE session_id=s.id) AS chunks,
       (SELECT count(*)::int FROM clinical_scribe_audio_object WHERE session_id=s.id) AS containers
       FROM clinical_scribe_session s JOIN clinical_scribe_capture_run r ON r.session_id=s.id
       JOIN clinical_scribe_capture_device d ON d.id=r.device_id WHERE s.id=$1`,
      [fixture.sessionId],
    );
    return result.rows[0];
  };
  const audit = async () =>
    (
      await database.query(
        "SELECT * FROM clinical_scribe_audit_event ORDER BY id",
        [],
      )
    ).rows;
  const failAudit = async (event: string) => {
    // Names and event are fixed test inputs within the generated private schema.
    await database.query(
      `CREATE FUNCTION fixture_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.event_type = '${event}' THEN RAISE EXCEPTION 'controlled audit failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fixture_fail_audit BEFORE INSERT ON clinical_scribe_audit_event
      FOR EACH ROW EXECUTE FUNCTION fixture_fail_audit()`,
      [],
    );
  };

  it("deletes expired encrypted containers and chunks, stops capture, preserves original audit and safely replays", async () => {
    const fixture = await seed();
    const originalAudit = await audit();
    expect(
      (
        await database.query(
          "SELECT ciphertext FROM clinical_scribe_audio_chunk",
          [],
        )
      ).rows[0]?.ciphertext,
    ).not.toEqual(Buffer.from(fixture.upload.bytes));
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 1, deleted: 1, pending: 0 });
    expect(await state(fixture)).toMatchObject({
      status: "STOPPED",
      storage_state: "DELETED",
      run_state: "FAILED",
      failure_code: "CAPTURE_AUDIO_DELETED",
      device_state: "READY",
      chunks: 0,
      containers: 0,
    });
    const finalAudit = await audit();
    for (const row of originalAudit)
      expect(finalAudit.find((a) => a.id === row.id)).toEqual(row);
    expect(finalAudit.map((row) => row.event_type)).toEqual(
      expect.arrayContaining([
        "SESSION_EXPIRED",
        "CAPTURE_CHUNKS_DELETED",
        "STORAGE_DELETED",
      ]),
    );
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 0, deleted: 0, pending: 0 });
    expect(await audit()).toEqual(finalAudit);
  });
  it("leaves future-expiry recordings and their encrypted data untouched", async () => {
    const fixture = await seed("future", "2026-10-09T10:00:01.000Z");
    const before = await state(fixture);
    const beforeAudit = await audit();
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 0, deleted: 0, pending: 0 });
    expect(await state(fixture)).toEqual(before);
    expect(await audit()).toEqual(beforeAudit);
  });
  it("includes the exact expiry boundary", async () => {
    const fixture = await seed("boundary", initialTime);
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 1, deleted: 1, pending: 0 });
    expect(await state(fixture)).toMatchObject({
      storage_state: "DELETED",
      chunks: 0,
      containers: 0,
    });
  });
  it("does not alter another tenant's future-expiry recording", async () => {
    const due = await seed("due");
    const future = await seed("other", "2026-10-09T11:00:00.000Z");
    const before = await state(future);
    expect(
      await service.deleteExpiredSessions({ correlationId: due.correlationId }),
    ).toEqual({ claimed: 1, deleted: 1, pending: 0 });
    expect(await state(future)).toEqual(before);
  });
  it.each(["tenant", "clinic", "encounter", "doctor"])(
    "rejects a mismatched %s deletion scope without deleting chunks",
    async (field) => {
      const fixture = await seed();
      await claim();
      const before = await state(fixture);
      const beforeAudit = await audit();
      const wrong = {
        ...fixture,
        context: { ...fixture.context },
        actor: { ...fixture.actor },
      };
      if (field === "tenant")
        wrong.context.tenantId = "controlled-other-tenant";
      if (field === "clinic")
        wrong.context.clinicId = "controlled-other-clinic";
      if (field === "encounter")
        wrong.encounterId = "controlled-other-encounter";
      if (field === "doctor") wrong.actor.id = "controlled-other-doctor";
      await expect(expire(wrong)).rejects.toMatchObject({
        code: "CAPTURE_RETENTION_NOT_CLAIMED",
      });
      expect(await state(fixture)).toEqual(before);
      expect(await audit()).toEqual(beforeAudit);
    },
  );
  it("refuses unclaimed deletion", async () => {
    const fixture = await seed();
    await expect(expire(fixture)).rejects.toMatchObject({
      code: "CAPTURE_RETENTION_NOT_CLAIMED",
    });
    expect(await state(fixture)).toMatchObject({
      storage_state: "READY",
      run_state: "RECORDING",
      chunks: 1,
    });
  });
  it("executes active capture cleanup with real PostgreSQL parameter inference", async () => {
    const fixture = await seed();
    await claim();
    await expect(expire(fixture)).resolves.toBe(1);
    expect(await state(fixture)).toMatchObject({
      run_state: "FAILED",
      device_state: "READY",
      chunks: 0,
    });
  });
  it("rolls back the expiry claim when its required audit fails", async () => {
    const fixture = await seed();
    const before = await state(fixture);
    const beforeAudit = await audit();
    await failAudit("SESSION_EXPIRED");
    await expect(claim()).rejects.toThrow("controlled audit failure");
    expect(await state(fixture)).toEqual(before);
    expect(await audit()).toEqual(beforeAudit);
  });
  it("rolls back capture, device and chunk deletion together on audit failure", async () => {
    const fixture = await seed();
    await claim();
    const before = await state(fixture);
    const beforeAudit = await audit();
    await failAudit("CAPTURE_CHUNKS_DELETED");
    await expect(expire(fixture)).rejects.toThrow("controlled audit failure");
    expect(await state(fixture)).toEqual(before);
    expect(await audit()).toEqual(beforeAudit);
  });
  it("keeps failed storage deletion pending and retries only after the existing lease", async () => {
    const fixture = await seed();
    await database.query(
      `CREATE FUNCTION fixture_fail_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'controlled delete failure'; END $$;
      CREATE TRIGGER fixture_fail_delete BEFORE DELETE ON clinical_scribe_audio_object
      FOR EACH ROW EXECUTE FUNCTION fixture_fail_delete()`,
      [],
    );
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 1, deleted: 0, pending: 1 });
    expect(await state(fixture)).toMatchObject({
      storage_state: "DELETION_PENDING",
      run_state: "FAILED",
      chunks: 0,
      containers: 1,
    });
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 0, deleted: 0, pending: 0 });
    await database.query(
      "DROP TRIGGER fixture_fail_delete ON clinical_scribe_audio_object",
      [],
    );
    currentTime = new Date("2026-10-09T10:06:00.000Z");
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 1, deleted: 1, pending: 0 });
    expect(await state(fixture)).toMatchObject({
      storage_state: "DELETED",
      chunks: 0,
      containers: 0,
    });
    expect((await audit()).map((row) => row.event_type)).toContain(
      "STORAGE_DELETE_RETRY_CLAIMED",
    );
  });
  it("reconciles deleted bytes after final audit failure without falsely marking success", async () => {
    const fixture = await seed();
    await failAudit("STORAGE_DELETED");
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 1, deleted: 0, pending: 1 });
    expect(await state(fixture)).toMatchObject({
      storage_state: "DELETION_PENDING",
      chunks: 0,
      containers: 0,
    });
    expect((await audit()).map((row) => row.event_type)).not.toContain(
      "STORAGE_DELETED",
    );
    await database.query(
      "DROP TRIGGER fixture_fail_audit ON clinical_scribe_audit_event",
      [],
    );
    currentTime = new Date("2026-10-09T10:06:00.000Z");
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 1, deleted: 1, pending: 0 });
    expect(await state(fixture)).toMatchObject({
      storage_state: "DELETED",
      chunks: 0,
      containers: 0,
    });
  });
  it("preserves terminal and previously switched runs during retention", async () => {
    const terminal = await seed("terminal");
    const switched = await seed("switched");
    await database.query(
      "UPDATE clinical_scribe_capture_run SET state='DRAFT_READY' WHERE session_id=$1",
      [terminal.sessionId],
    );
    await database.query(
      "UPDATE clinical_scribe_capture_run SET state='INTERRUPTED',failure_code='CAPTURE_ENCOUNTER_CHANGED' WHERE session_id=$1",
      [switched.sessionId],
    );
    expect(
      await service.deleteExpiredSessions({
        correlationId: terminal.correlationId,
      }),
    ).toEqual({ claimed: 2, deleted: 2, pending: 0 });
    expect(await state(terminal)).toMatchObject({
      run_state: "DRAFT_READY",
      device_state: "BUSY",
      chunks: 0,
      containers: 0,
    });
    expect(await state(switched)).toMatchObject({
      run_state: "INTERRUPTED",
      failure_code: "CAPTURE_ENCOUNTER_CHANGED",
      device_state: "BUSY",
      chunks: 0,
      containers: 0,
    });
  });
  it("claims disjoint recordings across concurrent workers", async () => {
    const fixtures = await Promise.all(
      ["a", "b", "c", "d"].map((label) => seed(label)),
    );
    const results = await Promise.all([claim(), claim()]);
    const ids = results.flat().map((session) => session.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(new Set(ids)).toEqual(
      new Set(fixtures.map((fixture) => fixture.sessionId)),
    );
    expect(
      (await audit()).filter((row) => row.event_type === "SESSION_EXPIRED"),
    ).toHaveLength(4);
  });
  it("blocks a late chunk upload after retention has terminated capture", async () => {
    const fixture = await seed();
    expect(
      await service.deleteExpiredSessions({
        correlationId: fixture.correlationId,
      }),
    ).toEqual({ claimed: 1, deleted: 1, pending: 0 });
    await expect(capture.writeChunk(fixture.upload)).rejects.toMatchObject({
      code: "CAPTURE_CHUNK_NOT_ALLOWED",
    });
    expect(await state(fixture)).toMatchObject({ chunks: 0, containers: 0 });
  });
});
