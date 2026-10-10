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
import { PostgresClinicalScribeCaptureRepository } from "./clinical-scribe-capture-repository.js";
import {
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import type {
  CaptureCommandAction,
  CaptureRunState,
} from "../domain/clinical-scribe-capture.js";

const databaseUrl = process.env.ACI0320_TEST_DATABASE_URL;
const withPostgres = databaseUrl ? describe : describe.skip;
const identity = {
  context: { tenantId: "controlled-tenant", clinicId: "controlled-clinic" },
  actor: { id: "controlled-doctor", role: "DOCTOR" as const },
  correlationId: "aci0320-controlled-binding",
  occurredAt: "2026-10-08T06:00:00.000Z",
};
const deviceId = "00000000-0000-4000-8000-000000000032";
const oldSessionId = "00000000-0000-4000-8000-000000000033";
const newSessionId = "00000000-0000-4000-8000-000000000034";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

withPostgres(
  "W11 real PostgreSQL capture binding and device projections",
  () => {
    let pool: Pool;
    let scopedPool: Pool;
    let schema: string;
    let db: TransactionalSqlExecutor;
    let repository: PostgresClinicalScribeCaptureRepository;
    const migration = async (name: string) =>
      readFile(new URL(`../../migrations/${name}`, import.meta.url), "utf8");
    beforeAll(() => {
      pool = new Pool({ connectionString: databaseUrl, max: 4 });
    });
    beforeEach(async () => {
      schema = `aci0320_${randomUUID().replaceAll("-", "")}`;
      await pool.query(`CREATE SCHEMA ${schema}`);
      scopedPool = new Pool({
        connectionString: databaseUrl,
        max: 4,
        options: `-c search_path=${schema}`,
      });
      // Use the application's real BEGIN/COMMIT/ROLLBACK adapter, including
      // separate connections for concurrent CAS requests.
      db = new PostgresSqlDatabase(scopedPool);
      for (const name of [
        "0012_create_clinical_scribe_session.sql",
        "0040_clinical_scribe_repeat_sessions.sql",
        "0042_clinical_scribe_remote_capture.sql",
        "0074_clinical_scribe_device_active_encounter.sql",
      ]) {
        await db.query(await migration(name), []);
      }
      repository = new PostgresClinicalScribeCaptureRepository(
        db,
        "ab".repeat(32),
      );
    });
    afterEach(async () => {
      // The identifier is generated here, never a caller's or a shared schema name.
      if (!/^aci0320_[a-f0-9]{32}$/.test(schema))
        throw new Error("Unsafe fixture schema");
      await scopedPool?.end();
      await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    });
    afterAll(async () => {
      await pool?.end();
    });
    const upgrade = async () =>
      db.query(await migration("0075_clinical_scribe_binding_safety.sql"), []);
    const arm = () => repository.armDevice({ ...identity, deviceId });
    const bind = (encounterId = "encounter-old", expectedBindingVersion = 0) =>
      repository.setActiveEncounter({
        ...identity,
        deviceId,
        encounterId,
        patientLabel: "测* · 门诊",
        expectedBindingVersion,
      });
    const device = () => repository.readDevice({ ...identity, deviceId });
    const seedRun = async (
      sessionId = oldSessionId,
      encounterId = "encounter-old",
      state = "STARTING",
      failureCode: string | null = null,
    ) => {
      await db.query(
        `INSERT INTO clinical_scribe_session
      (id,tenant_id,clinic_id,encounter_id,patient_id,actor_id,actor_role,status,storage_state,storage_object_ref,
       consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,
       start_idempotency_key_hash,started_at,updated_at,expires_at)
      VALUES($1,$2,$3,$4,'controlled-patient',$5,'DOCTOR','RECORDING','READY','controlled-encrypted-reference',
        'controlled-v1',$6,'PATIENT','VERBAL',$7,$8,$7,$7,$7::timestamptz+INTERVAL '1 hour')`,
        [
          sessionId,
          identity.context.tenantId,
          identity.context.clinicId,
          encounterId,
          identity.actor.id,
          digest("controlled-material"),
          identity.occurredAt,
          digest(sessionId),
        ],
      );
      await db.query(
        `INSERT INTO clinical_scribe_capture_run
      (session_id,tenant_id,clinic_id,doctor_id,encounter_id,device_id,state,command_action,command_version,
        command_issued_at,last_heartbeat_at,failure_code)
      VALUES($1,$2,$3,$4,$5,$6,$7,'START',1,$8,$8,$9)`,
        [
          sessionId,
          identity.context.tenantId,
          identity.context.clinicId,
          identity.actor.id,
          encounterId,
          deviceId,
          state,
          identity.occurredAt,
          failureCode,
        ],
      );
      await db.query(
        "UPDATE clinical_scribe_capture_device SET state='BUSY' WHERE id=$1",
        [deviceId],
      );
    };
    const readRun = (sessionId = oldSessionId, encounterId = "encounter-old") =>
      repository.readRun({ ...identity, sessionId, encounterId });

    it("migrates legacy switched runs while preserving original audit and schema", async () => {
      await db.query(
        `INSERT INTO clinical_scribe_capture_device(id,tenant_id,clinic_id,doctor_id,state,last_heartbeat_at,lease_expires_at,active_encounter_id,active_patient_label)
      VALUES($1,$2,$3,$4,'READY',$5,$5::timestamptz+INTERVAL '10 seconds','encounter-new','legacy-unreviewed')`,
        [
          deviceId,
          identity.context.tenantId,
          identity.context.clinicId,
          identity.actor.id,
          identity.occurredAt,
        ],
      );
      await seedRun(
        oldSessionId,
        "encounter-old",
        "INTERRUPTED",
        "CAPTURE_COMMAND_TIMEOUT",
      );
      await db.query(
        `INSERT INTO clinical_scribe_audit_event(id,tenant_id,clinic_id,encounter_id,session_id,event_type,outcome,actor_id,actor_role,correlation_id,reference_hash)
      VALUES($1,$2,$3,'encounter-old',$4,'CONTROLLED_ORIGINAL','SUCCEEDED',$5,'DOCTOR','controlled-original',$6)`,
        [
          randomUUID(),
          identity.context.tenantId,
          identity.context.clinicId,
          oldSessionId,
          identity.actor.id,
          digest("controlled-original"),
        ],
      );
      const before = await db.query(
        "SELECT * FROM clinical_scribe_audit_event",
        [],
      );
      await upgrade();
      expect(await readRun()).toMatchObject({
        state: "INTERRUPTED",
        failureCode: "CAPTURE_ENCOUNTER_CHANGED",
      });
      expect(await readRun()).not.toHaveProperty("command");
      expect(await device()).toMatchObject({
        bindingVersion: 1,
        activeEncounterId: "encounter-new",
      });
      expect(await device()).not.toHaveProperty("activePatientLabel");
      expect(
        await db.query("SELECT * FROM clinical_scribe_audit_event", []),
      ).toEqual(before);
      await seedRun(newSessionId, "encounter-new");
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS count FROM clinical_scribe_capture_run",
            [],
          )
        ).rows,
      ).toEqual([{ count: 2 }]);
      // Reverting an application never drops these columns or resurrects the old START.
      expect(
        (
          await db.query(
            "SELECT active_patient_label,binding_version FROM clinical_scribe_capture_device",
            [],
          )
        ).rows,
      ).toEqual([{ active_patient_label: null, binding_version: 1 }]);
    });

    it("executes varchar binding, no-op replay and null clear without parameter inference failure", async () => {
      await upgrade();
      await arm();
      expect(await bind()).toMatchObject({
        bindingVersion: 1,
        activeEncounterId: "encounter-old",
        activePatientLabel: "测* · 门诊",
      });
      const before = await db.query(
        "SELECT * FROM clinical_scribe_audit_event ORDER BY id",
        [],
      );
      expect(await bind("encounter-old", 1)).toMatchObject({
        bindingVersion: 1,
      });
      expect(
        await db.query(
          "SELECT * FROM clinical_scribe_audit_event ORDER BY id",
          [],
        ),
      ).toEqual(before);
      expect(
        await repository.setActiveEncounter({
          ...identity,
          deviceId,
          expectedBindingVersion: 1,
        }),
      ).toMatchObject({ bindingVersion: 2 });
      expect(await device()).not.toHaveProperty("activeEncounterId");
      expect(await device()).not.toHaveProperty("activePatientLabel");
    });

    it("allows exactly one concurrent CAS winner and one audited binding", async () => {
      await upgrade();
      await arm();
      const results = await Promise.allSettled([
        bind("encounter-a"),
        bind("encounter-b"),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toEqual([
        expect.objectContaining({
          reason: expect.objectContaining({ code: "CAPTURE_BINDING_CONFLICT" }),
        }),
      ]);
      expect(await device()).toMatchObject({ bindingVersion: 1 });
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS count FROM clinical_scribe_audit_event WHERE event_type='CAPTURE_ENCOUNTER_BOUND'",
            [],
          )
        ).rows,
      ).toEqual([{ count: 1 }]);
    });

    it("denies cross-tenant, cross-clinic, cross-doctor and unsafe labels without writes", async () => {
      await upgrade();
      await arm();
      await bind();
      const before = await db.query(
        "SELECT * FROM clinical_scribe_capture_device",
        [],
      );
      const audit = await db.query(
        "SELECT * FROM clinical_scribe_audit_event ORDER BY id",
        [],
      );
      for (const foreign of [
        { context: { ...identity.context, tenantId: "foreign-tenant" } },
        { context: { ...identity.context, clinicId: "foreign-clinic" } },
        { actor: { ...identity.actor, id: "foreign-doctor" } },
      ]) {
        expect(
          await repository.setActiveEncounter({
            ...identity,
            ...foreign,
            deviceId,
            expectedBindingVersion: 1,
            encounterId: "foreign-encounter",
            patientLabel: "测* · 门诊",
          }),
        ).toBeUndefined();
      }
      await expect(
        repository.setActiveEncounter({
          ...identity,
          deviceId,
          expectedBindingVersion: 1,
          encounterId: "encounter-new",
          patientLabel: "unmasked narrative",
        }),
      ).rejects.toMatchObject({ code: "CAPTURE_LABEL_INVALID" });
      expect(
        await db.query("SELECT * FROM clinical_scribe_capture_device", []),
      ).toEqual(before);
      expect(
        await db.query(
          "SELECT * FROM clinical_scribe_audit_event ORDER BY id",
          [],
        ),
      ).toEqual(audit);
    });

    it("rolls back switched runs and device binding when the interruption audit fails", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      const beforeDevice = await db.query(
        "SELECT * FROM clinical_scribe_capture_device",
        [],
      );
      const beforeRun = await db.query(
        "SELECT * FROM clinical_scribe_capture_run",
        [],
      );
      const beforeAudit = await db.query(
        "SELECT * FROM clinical_scribe_audit_event ORDER BY id",
        [],
      );
      await db.query(
        `CREATE FUNCTION controlled_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.event_type='CAPTURE_INTERRUPTED' THEN RAISE EXCEPTION 'controlled audit outage'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER controlled_audit_failure BEFORE INSERT ON clinical_scribe_audit_event FOR EACH ROW EXECUTE FUNCTION controlled_audit_failure()`,
        [],
      );
      await expect(bind("encounter-new", 1)).rejects.toMatchObject({
        code: "CLINICAL_SCRIBE_AUDIT_FAILED",
      });
      expect(
        await db.query("SELECT * FROM clinical_scribe_capture_device", []),
      ).toEqual(beforeDevice);
      expect(
        await db.query("SELECT * FROM clinical_scribe_capture_run", []),
      ).toEqual(beforeRun);
      expect(
        await db.query(
          "SELECT * FROM clinical_scribe_audit_event ORDER BY id",
          [],
        ),
      ).toEqual(beforeAudit);
    });

    it("keeps superseded START and late acknowledgements away from the new encounter", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      await bind("encounter-new", 1);
      await seedRun(newSessionId, "encounter-new");
      await expect(
        repository.queueCommand({
          ...identity,
          sessionId: oldSessionId,
          encounterId: "encounter-old",
          action: "START",
          idempotencyKey: "original-start",
        }),
      ).rejects.toMatchObject({ code: "CAPTURE_ENCOUNTER_CHANGED" });
      const view = await repository.heartbeat({
        ...identity,
        deviceId,
        acknowledgement: {
          sessionId: oldSessionId,
          encounterId: "encounter-old",
          commandVersion: 1,
          state: "RECORDING",
          activeRecordingMs: 123,
        },
      });
      expect(view.device).toMatchObject({
        bindingVersion: 2,
        activeEncounterId: "encounter-new",
      });
      expect(view.run).toMatchObject({
        sessionId: newSessionId,
        encounterId: "encounter-new",
        state: "STARTING",
        acknowledgedCommandVersion: 0,
        activeRecordingMs: 0,
      });
      expect(await readRun()).toMatchObject({
        failureCode: "CAPTURE_ENCOUNTER_CHANGED",
      });
      await expect(
        repository.heartbeat({
          ...identity,
          deviceId,
          acknowledgement: {
            commandVersion: 1,
            state: "RECORDING",
            activeRecordingMs: 0,
          },
        }),
      ).rejects.toMatchObject({ code: "CAPTURE_CLIENT_UPDATE_REQUIRED" });
    });

    it("preserves the active binding projection when the same recording device is rearmed", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      const current = await device();
      expect(await arm()).toEqual(current);
      expect(
        await repository.heartbeat({ ...identity, deviceId }),
      ).toMatchObject({ device: current });
    });

    it("persists START PAUSE RESUME STOP and replays each original command key once", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      for (const [action, state] of [
        ["START", "RECORDING"],
        ["PAUSE", "PAUSED"],
        ["RESUME", "RECORDING"],
        ["STOP", "UPLOADING"],
      ] as const satisfies ReadonlyArray<
        readonly [CaptureCommandAction, CaptureRunState]
      >) {
        const command = {
          ...identity,
          sessionId: oldSessionId,
          encounterId: "encounter-old",
          action,
          idempotencyKey: `controlled-${action}`,
        };
        const issued = await repository.queueCommand(command);
        const replay = await repository.queueCommand(command);
        expect(replay.replayed).toBe(true);
        expect(replay.run.commandVersion).toBe(issued.run.commandVersion);
        const view = await repository.heartbeat({
          ...identity,
          deviceId,
          acknowledgement: {
            sessionId: oldSessionId,
            encounterId: "encounter-old",
            commandVersion: issued.run.commandVersion,
            state,
            activeRecordingMs: 100,
          },
        });
        expect(view.run).toMatchObject({
          state,
          acknowledgedCommandVersion: issued.run.commandVersion,
        });
        expect(view.run).not.toHaveProperty("command");
      }
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS count FROM clinical_scribe_audit_event WHERE event_type LIKE 'CAPTURE_%_REQUESTED'",
            [],
          )
        ).rows,
      ).toEqual([{ count: 4 }]);
    });

    it("keeps encrypted synthetic chunks in the original scope and rejects old-patient tail uploads", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun(oldSessionId, "encounter-old", "RECORDING");
      const bytes = new Uint8Array([1, 2, 3, 4]);
      const chunk = {
        ...identity,
        sessionId: oldSessionId,
        encounterId: "encounter-old",
        deviceId,
        bytes,
        manifest: {
          sequence: 0,
          durationMs: 100,
          byteLength: 4,
          contentSha256: createHash("sha256").update(bytes).digest("hex"),
        },
      };
      expect(await repository.writeChunk(chunk)).toEqual({ replayed: false });
      expect(await repository.writeChunk(chunk)).toEqual({ replayed: true });
      const read = await repository.readChunks(chunk);
      expect(read[0]?.bytes).toEqual(bytes);
      const stored = await db.query<{ ciphertext: Buffer }>(
        "SELECT ciphertext FROM clinical_scribe_audio_chunk",
        [],
      );
      expect(stored.rows[0]?.ciphertext).not.toEqual(Buffer.from(bytes));
      expect(
        await repository.readChunks({
          ...chunk,
          context: { ...identity.context, clinicId: "foreign-clinic" },
        }),
      ).toEqual([]);
      await bind("encounter-new", 1);
      await expect(
        repository.writeChunk({
          ...chunk,
          manifest: { ...chunk.manifest, sequence: 1 },
        }),
      ).rejects.toMatchObject({ code: "CAPTURE_CHUNK_NOT_ALLOWED" });
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS count FROM clinical_scribe_audio_chunk",
            [],
          )
        ).rows,
      ).toEqual([{ count: 1 }]);
      expect((await repository.readChunks(chunk))[0]?.bytes).toEqual(bytes);
    });

    it("returns the committed READY device after consent withdrawal acknowledgement", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      await repository.queueCommand({
        ...identity,
        sessionId: oldSessionId,
        encounterId: "encounter-old",
        action: "WITHDRAW_CONSENT",
        idempotencyKey: "controlled-withdraw",
      });
      const view = await repository.heartbeat({
        ...identity,
        deviceId,
        acknowledgement: {
          sessionId: oldSessionId,
          encounterId: "encounter-old",
          commandVersion: 2,
          state: "CONSENT_WITHDRAWN",
          activeRecordingMs: 0,
        },
      });
      expect(view.run).toMatchObject({ state: "CONSENT_WITHDRAWN" });
      expect(view.device).toMatchObject({
        state: "READY",
        bindingVersion: 1,
        activeEncounterId: "encounter-old",
      });
      expect(view.device).toEqual(await device());
    });

    it("ACI0358 heals orphan BUSY on phone heartbeat while keeping binding", async () => {
      await upgrade();
      await arm();
      await bind();
      await db.query(
        "UPDATE clinical_scribe_capture_device SET state='BUSY' WHERE id=$1",
        [deviceId],
      );
      const view = await repository.heartbeat({ ...identity, deviceId });
      expect(view.device).toMatchObject({
        state: "READY",
        bindingVersion: 1,
        activeEncounterId: "encounter-old",
      });
      expect(view.run).toBeUndefined();
      expect(await device()).toEqual(view.device);
      const audits = await db.query(
        "SELECT event_type FROM clinical_scribe_audit_event WHERE event_type='CAPTURE_DEVICE_RECOVERED'",
        [],
      );
      expect(audits.rows).toHaveLength(1);
      await repository.heartbeat({ ...identity, deviceId });
      expect(
        (
          await db.query(
            "SELECT event_type FROM clinical_scribe_audit_event WHERE event_type='CAPTURE_DEVICE_RECOVERED'",
            [],
          )
        ).rows,
      ).toHaveLength(1);
    });
    it("ACI0358 fences an expired unacknowledged empty START and closes its session", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      const later = {
        ...identity,
        occurredAt: "2026-10-08T06:00:11.000Z",
        deviceId,
      };
      const view = await repository.heartbeat(later);
      expect(view.device.state).toBe("READY");
      expect(view.run).toBeUndefined();
      expect(await readRun()).toMatchObject({
        state: "FAILED",
        failureCode: "CAPTURE_COMMAND_TIMEOUT",
      });
      expect(await readRun()).not.toHaveProperty("command");
      expect(
        (
          await db.query(
            "SELECT status,version FROM clinical_scribe_session WHERE id=$1",
            [oldSessionId],
          )
        ).rows,
      ).toEqual([{ status: "STOPPED", version: 2 }]);
      await repository.heartbeat({
        ...later,
        acknowledgement: {
          sessionId: oldSessionId,
          encounterId: "encounter-old",
          commandVersion: 1,
          state: "RECORDING",
          activeRecordingMs: 0,
        },
      });
      expect(await readRun()).toMatchObject({ state: "FAILED" });
      // The actual active unique constraint is released without deleting history.
      await seedRun(newSessionId);
      expect(await readRun(newSessionId)).toMatchObject({ state: "STARTING" });
    });
    it.each(["RECORDING", "PAUSED", "UPLOADING", "TRANSCRIBING", "DRAFTING"])(
      "ACI0358 preserves occupied %s",
      async (state) => {
        await upgrade();
        await arm();
        await bind();
        await seedRun(oldSessionId, "encounter-old", state);
        await db.query(
          "UPDATE clinical_scribe_capture_run SET acknowledged_command_version=1 WHERE session_id=$1",
          [oldSessionId],
        );
        const view = await repository.heartbeat({
          ...identity,
          deviceId,
          occurredAt: "2026-10-08T06:00:11.000Z",
        });
        expect(view.device.state).toBe("BUSY");
        expect(view.run?.state).toBe(state);
      },
    );
    it("ACI0358 does not abandon interrupted audio or replay its timed out START", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun(
        oldSessionId,
        "encounter-old",
        "INTERRUPTED",
        "CAPTURE_COMMAND_TIMEOUT",
      );
      await db.query(
        "UPDATE clinical_scribe_capture_run SET active_recording_ms=500,acknowledged_command_version=1 WHERE session_id=$1",
        [oldSessionId],
      );
      const view = await repository.heartbeat({
        ...identity,
        deviceId,
        occurredAt: "2026-10-08T06:00:11.000Z",
      });
      expect(view.device.state).toBe("BUSY");
      expect(view.run?.state).toBe("INTERRUPTED");
      expect(view.run).not.toHaveProperty("command");
    });
    it("ACI0358 recovery audit failure rolls back device, run and session", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      await db.query(
        `CREATE FUNCTION reject_recovery() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'controlled audit failure'; END $$;
      CREATE TRIGGER reject_recovery BEFORE INSERT ON clinical_scribe_audit_event FOR EACH ROW EXECUTE FUNCTION reject_recovery()`,
        [],
      );
      await expect(
        repository.heartbeat({
          ...identity,
          deviceId,
          occurredAt: "2026-10-08T06:00:11.000Z",
        }),
      ).rejects.toThrow("controlled audit failure");
      expect(await device()).toMatchObject({ state: "BUSY" });
      expect(await readRun()).toMatchObject({ state: "STARTING" });
      expect(
        (
          await db.query(
            "SELECT status,version FROM clinical_scribe_session WHERE id=$1",
            [oldSessionId],
          )
        ).rows,
      ).toEqual([{ status: "RECORDING", version: 1 }]);
    });
    it("ACI0358 retains encrypted chunks and fences expired commands", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun(oldSessionId, "encounter-old", "RECORDING");
      const bytes = new Uint8Array([1, 2, 3]);
      const chunk = {
        ...identity,
        deviceId,
        sessionId: oldSessionId,
        encounterId: "encounter-old",
        bytes,
        manifest: {
          sequence: 0,
          durationMs: 100,
          byteLength: 3,
          contentSha256: createHash("sha256").update(bytes).digest("hex"),
        },
      };
      await repository.writeChunk(chunk);
      await db.query(
        "UPDATE clinical_scribe_capture_run SET state='STARTING' WHERE session_id=$1",
        [oldSessionId],
      );
      const view = await repository.heartbeat({
        ...identity,
        deviceId,
        occurredAt: "2026-10-08T06:00:11.000Z",
      });
      expect(view.device.state).toBe("BUSY");
      expect(view.run).toMatchObject({
        state: "INTERRUPTED",
        failureCode: "CAPTURE_COMMAND_TIMEOUT",
      });
      expect(view.run).not.toHaveProperty("command");
      expect((await repository.readChunks(chunk))[0]?.bytes).toEqual(bytes);
      expect(
        (
          await db.query(
            "SELECT status FROM clinical_scribe_session WHERE id=$1",
            [oldSessionId],
          )
        ).rows,
      ).toEqual([{ status: "RECORDING" }]);
    });
    it("ACI0358 late physical recording acknowledgement retains progress without restarting", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      const view = await repository.heartbeat({
        ...identity,
        deviceId,
        occurredAt: "2026-10-08T06:00:11.000Z",
        acknowledgement: {
          sessionId: oldSessionId,
          encounterId: "encounter-old",
          commandVersion: 1,
          state: "RECORDING",
          activeRecordingMs: 500,
        },
      });
      expect(view.device.state).toBe("BUSY");
      expect(view.run).toMatchObject({
        state: "INTERRUPTED",
        activeRecordingMs: 500,
        failureCode: "CAPTURE_COMMAND_TIMEOUT",
      });
      expect(view.run).not.toHaveProperty("command");
    });
    it("ACI0359 delivers STOP despite an in-flight previous RECORDING acknowledgement", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      const ack = {
        sessionId: oldSessionId,
        encounterId: "encounter-old",
        commandVersion: 1,
        state: "RECORDING" as const,
        activeRecordingMs: 500,
      };
      await repository.heartbeat({
        ...identity,
        deviceId,
        acknowledgement: ack,
      });
      await repository.queueCommand({
        ...identity,
        sessionId: oldSessionId,
        encounterId: "encounter-old",
        action: "STOP",
        idempotencyKey: "controlled-stop",
      });
      const view = await repository.heartbeat({
        ...identity,
        deviceId,
        acknowledgement: { ...ack, activeRecordingMs: 600 },
      });
      expect(view.run).toMatchObject({
        command: { action: "STOP", version: 2 },
        acknowledgedCommandVersion: 1,
      });
      expect(view.device.state).toBe("BUSY");
      await expect(
        repository.heartbeat({
          ...identity,
          deviceId,
          acknowledgement: { ...ack, commandVersion: 99 },
        }),
      ).rejects.toMatchObject({ code: "CAPTURE_COMMAND_VERSION_CONFLICT" });
    });
    it("ACI0358 rejects cross-scope recovery", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      for (const foreign of [
        { context: { ...identity.context, tenantId: "foreign" } },
        { context: { ...identity.context, clinicId: "foreign" } },
        { actor: { ...identity.actor, id: "foreign" } },
      ]) {
        await expect(
          repository.heartbeat({
            ...identity,
            ...foreign,
            deviceId,
            occurredAt: "2026-10-08T06:00:11.000Z",
          }),
        ).rejects.toMatchObject({ code: "CAPTURE_DEVICE_REVOKED" });
      }
      expect(await device()).toMatchObject({ state: "BUSY" });
      expect(await readRun()).toMatchObject({ state: "STARTING" });
    });
    it("ACI0358 serializes repeated recovery and stale timeout observers without resurrection", async () => {
      await upgrade();
      await arm();
      await bind();
      await seedRun();
      const later = { ...identity, occurredAt: "2026-10-08T06:00:11.000Z" };
      await Promise.all([
        repository.heartbeat({ ...later, deviceId }),
        repository.heartbeat({ ...later, deviceId }),
        repository.updateRunState({
          ...later,
          encounterId: "encounter-old",
          sessionId: oldSessionId,
          state: "INTERRUPTED",
          failureCode: "CAPTURE_COMMAND_TIMEOUT",
          auditEvent: "CAPTURE_INTERRUPTED",
        }),
      ]);
      expect(await device()).toMatchObject({ state: "READY" });
      expect(await readRun()).toMatchObject({
        state: "FAILED",
        failureCode: "CAPTURE_COMMAND_TIMEOUT",
      });
      expect(
        (
          await db.query(
            "SELECT event_type FROM clinical_scribe_audit_event WHERE event_type='CAPTURE_DEVICE_RECOVERED'",
            [],
          )
        ).rows,
      ).toHaveLength(1);
      expect(
        (
          await db.query(
            "SELECT status,version FROM clinical_scribe_session WHERE id=$1",
            [oldSessionId],
          )
        ).rows,
      ).toEqual([{ status: "STOPPED", version: 2 }]);
      await expect(
        repository.queueCommand({
          ...later,
          sessionId: oldSessionId,
          encounterId: "encounter-old",
          action: "RESUME",
          idempotencyKey: "old-resume",
        }),
      ).rejects.toMatchObject({ code: "CAPTURE_COMMAND_TIMEOUT" });
      await seedRun(newSessionId);
      await repository.queueCommand({
        ...later,
        sessionId: oldSessionId,
        encounterId: "encounter-old",
        action: "WITHDRAW_CONSENT",
        idempotencyKey: "old-withdraw",
      });
      expect(await device()).toMatchObject({ state: "BUSY" });
      expect(await readRun(newSessionId)).toMatchObject({ state: "STARTING" });
    });
  },
);
