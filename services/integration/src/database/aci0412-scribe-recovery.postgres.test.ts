import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import {
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  describe,
  it,
  expect,
} from "vitest";
import { PostgresSqlDatabase } from "./encounter-note-repository.js";
import { PostgresClinicalScribeCaptureRepository } from "./clinical-scribe-capture-repository.js";
import { encodePcm16MonoWav } from "../adapters/asr/wav-audio.js";

const url = process.env.ACI0412_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const now = "2026-10-16T10:02:00.000Z",
  old = "2026-10-16T10:00:00.000Z";
const id = {
  context: { tenantId: "synthetic-tenant", clinicId: "synthetic-clinic" },
  actor: { id: "synthetic-doctor", role: "DOCTOR" as const },
  correlationId: "synthetic-0412",
  occurredAt: now,
};
const digest = (s: string | Uint8Array) =>
  createHash("sha256").update(s).digest("hex");
suite("ACI0412 actual PostgreSQL historical API recovery", () => {
  let pool: Pool,
    scoped: Pool,
    db: PostgresSqlDatabase,
    repo: PostgresClinicalScribeCaptureRepository,
    schema: string,
    sessionId: string,
    deviceId: string;
  beforeAll(() => {
    pool = new Pool({ connectionString: url, max: 6 });
  });
  beforeEach(async () => {
    schema = "aci0412_" + randomUUID().replaceAll("-", "");
    sessionId = randomUUID();
    deviceId = randomUUID();
    await pool.query(`CREATE SCHEMA ${schema}`);
    scoped = new Pool({
      connectionString: url,
      max: 6,
      options: `-c search_path=${schema}`,
    });
    db = new PostgresSqlDatabase(scoped);
    for (const name of [
      "0002_create_encounter_note_draft.sql",
      "0011_create_note_confirmation_correction.sql",
      "0012_create_clinical_scribe_session.sql",
      "0013_create_clinical_scribe_transcript.sql",
      "0040_clinical_scribe_repeat_sessions.sql",
      "0042_clinical_scribe_remote_capture.sql",
      "0074_clinical_scribe_device_active_encounter.sql",
      "0075_clinical_scribe_binding_safety.sql",
      "0076_clinical_scribe_visit_segments.sql",
    ])
      await db.query(
        await readFile(
          new URL(`../../migrations/${name}`, import.meta.url),
          "utf8",
        ),
        [],
      );
    repo = new PostgresClinicalScribeCaptureRepository(db, "ab".repeat(32));
    await repo.armDevice({ ...id, deviceId });
    await seed(sessionId, "synthetic-encounter");
  });
  afterEach(async () => {
    await scoped?.end();
    if (!/^aci0412_[a-f0-9]{32}$/.test(schema))
      throw Error("UNSAFE_FIXTURE_SCHEMA");
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  });
  afterAll(async () => {
    await pool?.end();
  });
  async function seed(s: string, encounter: string) {
    await db.query(
      `INSERT INTO clinical_scribe_session(id,tenant_id,clinic_id,encounter_id,patient_id,actor_id,actor_role,status,storage_state,storage_object_ref,consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,start_idempotency_key_hash,started_at,updated_at,expires_at)
   VALUES($1,$2,$3,$4,'synthetic-patient',$5,'DOCTOR','STOPPED','READY','synthetic-encrypted-reference','synthetic-v1',$6,'PATIENT','VERBAL',$7,$8,$7,$7,$7::timestamptz+interval '1 day')`,
      [
        s,
        id.context.tenantId,
        id.context.clinicId,
        encounter,
        id.actor.id,
        digest("consent"),
        old,
        digest(s),
      ],
    );
    await db.query(
      `INSERT INTO clinical_scribe_capture_run(session_id,tenant_id,clinic_id,doctor_id,encounter_id,device_id,state,command_version,command_issued_at,last_heartbeat_at)
    VALUES($1,$2,$3,$4,$5,$6,'UPLOADING',2,$7,$7)`,
      [
        s,
        id.context.tenantId,
        id.context.clinicId,
        id.actor.id,
        encounter,
        deviceId,
        old,
      ],
    );
    await db.query(
      "UPDATE clinical_scribe_capture_device SET state='BUSY' WHERE id=$1",
      [deviceId],
    );
  }
  const release = () => repo.releaseStaleEmptyRun({ ...id, sessionId });
  const state = async () =>
    (
      await scoped.query(
        "SELECT state FROM clinical_scribe_capture_run WHERE session_id=$1",
        [sessionId],
      )
    ).rows[0].state;
  const device = async () =>
    (
      await scoped.query(
        "SELECT state FROM clinical_scribe_capture_device WHERE id=$1",
        [deviceId],
      )
    ).rows[0].state;
  const chunk = () => {
    const bytes = encodePcm16MonoWav(new Float32Array(16000), 16000);
    return repo.writeChunk({
      ...id,
      sessionId,
      deviceId,
      encounterId: "synthetic-encounter",
      manifest: {
        sequence: 0,
        durationMs: 1000,
        byteLength: bytes.byteLength,
        contentSha256: digest(bytes),
      },
      bytes,
    });
  };
  it("reads minimal active metadata with audit then releases only stopped stale empty input", async () => {
    expect(await repo.readActiveRun(id)).toMatchObject({
      sessionId,
      state: "UPLOADING",
    });
    expect(
      (
        await scoped.query(
          "SELECT event_type FROM clinical_scribe_audit_event WHERE event_type='CAPTURE_ACTIVE_RUN_VIEWED'",
        )
      ).rowCount,
    ).toBe(1);
    expect(await release()).toMatchObject({
      state: "FAILED",
      failureCode: "CAPTURE_AUDIO_INCOMPLETE",
    });
    expect(await device()).toBe("READY");
    expect(await repo.readActiveRun(id)).toBeUndefined();
  });
  it.each(["doctor", "tenant", "clinic"])(
    "denies cross-%s recovery and read",
    async (kind) => {
      const other = {
        ...id,
        context: { ...id.context },
        actor: { ...id.actor },
      };
      if (kind === "doctor") other.actor.id += "-other";
      else if (kind === "tenant") other.context.tenantId += "-other";
      else other.context.clinicId += "-other";
      expect(await repo.readActiveRun(other)).toBeUndefined();
      await expect(
        repo.releaseStaleEmptyRun({ ...other, sessionId }),
      ).rejects.toMatchObject({ code: "CAPTURE_RECOVERY_NOT_READY" });
      expect(await state()).toBe("UPLOADING");
    },
  );
  it.each(["RECORDING", "PAUSED", "CONSENT_WITHDRAWN"])(
    "does not release session %s",
    async (status) => {
      await db.query(
        "UPDATE clinical_scribe_session SET status=$1 WHERE id=$2",
        [status, sessionId],
      );
      await expect(release()).rejects.toMatchObject({
        code: "CAPTURE_RECOVERY_NOT_READY",
      });
      expect(await device()).toBe("BUSY");
    },
  );
  it.each([
    "RECORDING",
    "PAUSED",
    "DRAFT_READY",
    "FAILED",
    "CONSENT_WITHDRAWN",
  ])("does not release run %s", async (status) => {
    await db.query(
      "UPDATE clinical_scribe_capture_run SET state=$1 WHERE session_id=$2",
      [status, sessionId],
    );
    await expect(release()).rejects.toMatchObject({
      code: "CAPTURE_RECOVERY_NOT_READY",
    });
  });
  it("rejects recent heartbeat and mismatched session owner/encounter", async () => {
    await expect(
      repo.releaseStaleEmptyRun({ ...id, sessionId, occurredAt: old }),
    ).rejects.toMatchObject({ code: "CAPTURE_RECOVERY_NOT_READY" });
    await db.query(
      "UPDATE clinical_scribe_session SET actor_id='other',encounter_id='other' WHERE id=$1",
      [sessionId],
    );
    await expect(release()).rejects.toMatchObject({
      code: "CAPTURE_RECOVERY_NOT_READY",
    });
  });
  it("preserves uploaded audio; rejects a late upload after a successful release", async () => {
    await chunk();
    await expect(release()).rejects.toMatchObject({
      code: "CAPTURE_RECOVERY_HAS_AUDIO",
    });
    expect(
      (
        await scoped.query(
          "SELECT count(*) AS n FROM clinical_scribe_audio_chunk",
        )
      ).rows[0].n,
    ).toBe("1");
    // A separate fresh zero-chunk run exercises the reverse ordering.
    await db.query(
      "UPDATE clinical_scribe_capture_run SET state='FAILED' WHERE session_id=$1",
      [sessionId],
    );
    sessionId = randomUUID();
    await seed(sessionId, "synthetic-encounter");
    await release();
    await expect(chunk()).rejects.toMatchObject({
      code: "CAPTURE_CHUNK_NOT_ALLOWED",
    });
  });
  it("never releases a newer same-device segment from a stale terminal request", async () => {
    await db.query(
      "UPDATE clinical_scribe_capture_run SET state='FAILED' WHERE session_id=$1",
      [sessionId],
    );
    await seed(randomUUID(), "synthetic-encounter-new");
    await expect(release()).rejects.toMatchObject({
      code: "CAPTURE_RECOVERY_NOT_READY",
    });
    expect(await device()).toBe("BUSY");
  });
  it("excludes encounter-changed old runs", async () => {
    await db.query(
      "UPDATE clinical_scribe_capture_run SET state='INTERRUPTED',failure_code='CAPTURE_ENCOUNTER_CHANGED' WHERE session_id=$1",
      [sessionId],
    );
    expect(await repo.readActiveRun(id)).toBeUndefined();
    await expect(release()).rejects.toMatchObject({
      code: "CAPTURE_RECOVERY_NOT_READY",
    });
  });
  it("fails closed on concurrent session/run locks without waiting in an inverse lock order", async () => {
    const holder = await scoped.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(
        "SELECT id FROM clinical_scribe_session WHERE id=$1 FOR UPDATE",
        [sessionId],
      );
      await expect(release()).rejects.toMatchObject({
        code: "CAPTURE_RECOVERY_NOT_READY",
      });
      expect(await state()).toBe("UPLOADING");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });
  it("rolls back read/write when the required audit fails", async () => {
    await db.query(
      "CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_AUDIT_FAILURE'; END $$",
      [],
    );
    await db.query(
      "CREATE TRIGGER reject_audit BEFORE INSERT ON clinical_scribe_audit_event FOR EACH ROW EXECUTE FUNCTION reject_audit()",
      [],
    );
    await expect(repo.readActiveRun(id)).rejects.toThrow();
    await expect(release()).rejects.toThrow();
    expect(await state()).toBe("UPLOADING");
    expect(await device()).toBe("BUSY");
  });
  it("serializes actual concurrent upload and release so both cannot succeed", async () => {
    const result = await Promise.allSettled([chunk(), release()]);
    expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const n = (
      await scoped.query(
        "SELECT count(*) AS n FROM clinical_scribe_audio_chunk",
      )
    ).rows[0].n;
    expect((await state()) === "FAILED" ? n === "0" : n === "1").toBe(true);
  });
});
