import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ClinicalScribeTranscriptApplicationService } from "../application/clinical-scribe-transcript-application-service.js";
import { ClinicalScribeCaptureCoordinator } from "../application/clinical-scribe-capture-coordinator.js";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { createTranscriptFromAsrResult } from "../domain/clinical-scribe-transcript.js";
import type { ScribeNoteDraftGeneratorResult } from "../ports/scribe-note-draft-generator.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import { PostgresClinicalScribeTranscriptRepository } from "./clinical-scribe-transcript-repository.js";
import { PostgresClinicalScribeRepository } from "./clinical-scribe-repository.js";
import { PostgresClinicalScribeCaptureRepository } from "./clinical-scribe-capture-repository.js";
import { PostgresSqlDatabase } from "./encounter-note-repository.js";

// Disposable private schema only. Real SQL/transactions/audit, synthetic gateway/provider.
const databaseUrl = process.env.ACI0362_TEST_DATABASE_URL;
const withPostgres = databaseUrl ? describe : describe.skip;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
withPostgres(
  "ACI-0362 PostgreSQL empty extraction and audited original reading",
  () => {
    let pool: Pool;
    let scopedPool: Pool;
    let db: PostgresSqlDatabase;
    let schema: string;
    beforeAll(async () => {
      pool = new Pool({ connectionString: databaseUrl, max: 2 });
      schema = `aci0362_${randomUUID().replaceAll("-", "")}`;
      await pool.query(`CREATE SCHEMA ${schema}`);
      scopedPool = new Pool({
        connectionString: databaseUrl,
        max: 2,
        options: `-c search_path=${schema}`,
      });
      db = new PostgresSqlDatabase(scopedPool);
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
      ]) {
        await db.query(
          await readFile(
            new URL(`../../migrations/${name}`, import.meta.url),
            "utf8",
          ),
          [],
        );
      }
    }, 60000);
    afterAll(async () => {
      await scopedPool?.end();
      if (schema && /^aci0362_[a-f0-9]{32}$/.test(schema))
        await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await pool?.end();
    }, 60000);
    const fixture = async (emptyFirst = false) => {
      const identity = {
        context: { tenantId: "synthetic-tenant", clinicId: "synthetic-clinic" },
        actor: {
          id: `synthetic-doctor-${randomUUID()}`,
          role: "DOCTOR" as const,
        },
        correlationId: "aci0362-private-pg",
        encounterId: randomUUID(),
        sessionId: randomUUID(),
        deviceId: randomUUID(),
        occurredAt: new Date().toISOString(),
      };
      const sessions = new PostgresClinicalScribeRepository(db);
      const transcripts = new PostgresClinicalScribeTranscriptRepository(db);
      const capture = new PostgresClinicalScribeCaptureRepository(
        db,
        "ab".repeat(32),
      );
      await capture.armDevice(identity);
      await db.query(
        `INSERT INTO clinical_scribe_session
      (id,tenant_id,clinic_id,encounter_id,patient_id,actor_id,actor_role,status,storage_state,storage_object_ref,consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,start_idempotency_key_hash,started_at,updated_at,expires_at)
      VALUES($1,$2,$3,$4,'synthetic-patient',$5,'DOCTOR','STOPPED','DELETED','synthetic-deleted','synthetic-v1',$6,'PATIENT','VERBAL',$7,$8,$7,$7,$7::timestamptz+INTERVAL '1 hour')`,
        [
          identity.sessionId,
          identity.context.tenantId,
          identity.context.clinicId,
          identity.encounterId,
          identity.actor.id,
          digest("synthetic-material"),
          identity.occurredAt,
          digest(identity.sessionId),
        ],
      );
      await capture.heartbeat({ ...identity, microphoneReady: true });
      await capture.setActiveEncounter({
        ...identity,
        expectedBindingVersion: 0,
        patientLabel: "合* · 门诊",
      });
      await capture.bindRun(identity);
      expect((await capture.readDevice(identity))?.state).toBe("BUSY");
      // Advance the naturally-bound run to the already-transcribed stage.
      await db.query(
        "UPDATE clinical_scribe_capture_run SET state='DRAFTING', command_action='STOP', command_version=2, acknowledged_command_version=2 WHERE session_id=$1",
        [identity.sessionId],
      );
      const transcript = createTranscriptFromAsrResult({
        id: randomUUID(),
        sessionId: identity.sessionId,
        tenantId: identity.context.tenantId,
        clinicId: identity.context.clinicId,
        encounterId: identity.encounterId,
        occurredAt: identity.occurredAt,
        newSpanId: () => randomUUID(),
        result: {
          provider: "SYNTHETIC_TEST_ONLY",
          model: "fixed-source",
          modelVersion: "1",
          language: "zh-CN",
          segments: [
            {
              startMs: 0,
              endMs: 1000,
              text: "合成原始待核对事实",
              confidence: 0.5,
              uncertainty: "AMBIGUOUS",
            },
          ],
        },
      });
      await transcripts.create({
        ...identity,
        transcript,
        idempotencyKey: `transcript:${identity.sessionId}`,
      });
      let count = 0;
      const asr = {
        classification: "SYNTHETIC_TEST_ONLY" as const,
        transcribeBatch: vi.fn(),
      };
      const generate = vi.fn(
        async (): Promise<ScribeNoteDraftGeneratorResult> => ({
          formalState: "DRAFT_AI_GENERATED",
          draftOnly: true,
          provider: "SYNTHETIC_TEST_ONLY",
          model: "fixed-output",
          modelVersion: "1",
          fields:
            ++count === 1 && emptyFirst
              ? []
              : [
                  {
                    field: "CHIEF_COMPLAINT",
                    text: "合成原始待核对事实",
                    sourceSpanIds: [transcript.spans[0]!.id],
                    uncertaintyPreserved: false,
                  },
                ],
        }),
      );
      const service = new ClinicalScribeTranscriptApplicationService({
        sessionRepository: sessions,
        transcriptRepository: transcripts,
        clinicalGateway: {
          getEncounter: vi.fn().mockResolvedValue({
            id: identity.encounterId,
            patientId: "synthetic-patient",
            status: "in-progress",
          }),
        } as unknown as ClinicalGateway,
        asrProvider: asr,
        noteDraftGenerator: {
          classification: "SYNTHETIC_TEST_ONLY",
          generate,
        },
      });
      const coordinator = new ClinicalScribeCaptureCoordinator({
        repository: capture,
        sessionRepository: sessions,
        audioStorage: new InMemoryEncryptedClinicalScribeStorage(),
        transcriptService: service,
      });
      const startNext = async (encounterId = identity.encounterId) => {
        const next = {
          ...identity,
          sessionId: randomUUID(),
          encounterId,
          occurredAt: new Date().toISOString(),
        };
        await db.query(
          `INSERT INTO clinical_scribe_session
          (id,tenant_id,clinic_id,encounter_id,patient_id,actor_id,actor_role,status,storage_state,storage_object_ref,consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,start_idempotency_key_hash,started_at,updated_at,expires_at)
          SELECT $1,tenant_id,clinic_id,$3,patient_id,actor_id,actor_role,'RECORDING',storage_state,storage_object_ref,consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,$2,started_at,updated_at,expires_at FROM clinical_scribe_session WHERE id=$4`,
          [
            next.sessionId,
            digest(next.sessionId),
            encounterId,
            identity.sessionId,
          ],
        );
        await capture.bindRun(next);
        return next;
      };
      return {
        identity,
        service,
        coordinator,
        capture,
        transcript,
        asr,
        generate,
        startNext,
      };
    };
    it("does not persist empty output, commits failed audit/stage, then recovers with original transcript intact", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
        code: "SCRIBE_NOTE_DRAFT_EMPTY",
      });
      expect(await f.capture.readRun(f.identity)).toMatchObject({
        state: "FAILED",
        failureCode: "CAPTURE_DRAFT_EMPTY",
      });
      expect((await f.capture.readDevice(f.identity))?.state).toBe("READY");
      expect(await f.service.readNoteDraft(f.identity)).toBeUndefined();
      expect((await f.service.readTranscript(f.identity))?.spans).toEqual(
        f.transcript.spans,
      );
      const failedAudit = await db.query(
        "SELECT outcome,failure_code FROM clinical_scribe_audit_event WHERE session_id=$1 AND event_type='CAPTURE_FAILED'",
        [f.identity.sessionId],
      );
      expect(failedAudit.rows).toEqual([
        { outcome: "FAILED", failure_code: "CAPTURE_DRAFT_EMPTY" },
      ]);
      const ready = await f.coordinator.finalize(f.identity);
      expect(ready.run.state).toBe("DRAFT_READY");
      expect(ready.run.failureCode).toBeUndefined();
      expect(
        (await f.service.readNoteDraft(f.identity))?.fields[0],
      ).toMatchObject({
        sourceSpanIds: [f.transcript.spans[0]!.id],
        uncertaintyPreserved: true,
      });
      expect((await f.service.readTranscript(f.identity))?.spans).toEqual(
        f.transcript.spans,
      );
      expect(f.asr.transcribeBatch).not.toHaveBeenCalled();
      expect(await f.coordinator.finalize(f.identity)).toMatchObject({
        replayed: true,
      });
      await expect(
        f.service.readTranscript({
          ...f.identity,
          context: { ...f.identity.context, clinicId: "foreign-clinic" },
        }),
      ).rejects.toMatchObject({ code: "CLINICAL_SCRIBE_SESSION_NOT_FOUND" });
    }, 60000);
    it("repeated empty output releases BUSY and permits the next segment; old retry cannot release its device", async () => {
      const f = await fixture(true);
      f.generate.mockImplementation(async () => ({
        formalState: "DRAFT_AI_GENERATED",
        draftOnly: true,
        provider: "SYNTHETIC_TEST_ONLY",
        model: "empty",
        modelVersion: "1",
        fields: [],
      }));
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
        code: "SCRIBE_NOTE_DRAFT_EMPTY",
      });
      expect((await f.capture.readDevice(f.identity))?.state).toBe("READY");
      const next = await f.startNext();
      const snapshot = await f.capture.readRun(next);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
        code: "SCRIBE_NOTE_DRAFT_EMPTY",
      });
      expect(await f.capture.readRun(next)).toEqual(snapshot);
      expect((await f.capture.readDevice(next))?.state).toBe("BUSY");
      expect((await f.capture.readRun(f.identity))?.state).toBe("FAILED");
      expect((await f.service.readTranscript(f.identity))?.spans).toEqual(
        f.transcript.spans,
      );
      const slots = await db.query(
        "SELECT count(*)::int AS n FROM clinical_scribe_capture_run WHERE doctor_id=$1 AND state NOT IN ('FAILED','DRAFT_READY','CONSENT_WITHDRAWN')",
        [f.identity.actor.id],
      );
      expect(slots.rows[0]).toEqual({ n: 1 });
      expect(f.asr.transcribeBatch).not.toHaveBeenCalled();
    }, 60000);
    it("old successful retry keeps a newer same-encounter run BUSY and commits one draft on concurrent retries", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
        code: "SCRIBE_NOTE_DRAFT_EMPTY",
      });
      const next = await f.startNext();
      const snapshot = await f.capture.readRun(next);
      let release!: () => void;
      let started!: () => void;
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      const bothStarted = new Promise<void>((resolve) => {
        started = resolve;
      });
      let arrivals = 0;
      f.generate.mockImplementation(async () => {
        if (++arrivals === 2) started();
        await barrier;
        return {
          formalState: "DRAFT_AI_GENERATED",
          draftOnly: true,
          provider: "SYNTHETIC_TEST_ONLY",
          model: "controlled",
          modelVersion: "1",
          fields: [
            {
              field: "CHIEF_COMPLAINT",
              text: "合成原始待核对事实",
              sourceSpanIds: [f.transcript.spans[0]!.id],
              uncertaintyPreserved: true,
            },
          ],
        };
      });
      const a = f.coordinator.finalize(f.identity);
      const b = f.coordinator.finalize(f.identity);
      await bothStarted;
      release();
      const results = await Promise.all([a, b]);
      expect(results.every((r) => r.run.state === "DRAFT_READY")).toBe(true);
      expect((await f.capture.readDevice(next))?.state).toBe("BUSY");
      expect(await f.capture.readRun(next)).toEqual(snapshot);
      const rows = await db.query(
        "SELECT count(*)::int AS n FROM clinical_scribe_working_note_draft WHERE session_id=$1",
        [f.identity.sessionId],
      );
      expect(rows.rows[0]).toEqual({ n: 1 });
      const audit = await db.query(
        "SELECT count(*)::int AS n FROM clinical_scribe_audit_event WHERE session_id=$1 AND event_type='NOTE_DRAFT_GENERATED'",
        [f.identity.sessionId],
      );
      expect(audit.rows[0]).toEqual({ n: 1 });
      expect(await f.coordinator.finalize(f.identity)).toMatchObject({
        replayed: true,
      });
      expect(arrivals).toBe(2);
      expect(f.asr.transcribeBatch).not.toHaveBeenCalled();
    }, 60000);
    it("old retry after docking a new encounter cannot release or modify that recording", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
        code: "SCRIBE_NOTE_DRAFT_EMPTY",
      });
      const device = await f.capture.readDevice(f.identity);
      const encounterId = randomUUID();
      await f.capture.setActiveEncounter({
        ...f.identity,
        encounterId,
        expectedBindingVersion: device!.bindingVersion!,
        patientLabel: "另* · 门诊",
      });
      const next = await f.startNext(encounterId);
      const snapshot = await f.capture.readRun(next);
      const result = await f.coordinator.finalize(f.identity);
      expect(result.run.sessionId).toBe(f.identity.sessionId);
      expect(result.run.encounterId).toBe(f.identity.encounterId);
      expect(await f.capture.readRun(next)).toEqual(snapshot);
      expect(await f.capture.readDevice(next)).toMatchObject({
        state: "BUSY",
        activeEncounterId: encounterId,
      });
      expect(f.asr.transcribeBatch).not.toHaveBeenCalled();
    }, 60000);
    it("does not commit a late extraction after consent is withdrawn", async () => {
      const f = await fixture();
      const original = f.generate.getMockImplementation()!;
      f.generate.mockImplementation(async () => {
        await db.query(
          "UPDATE clinical_scribe_session SET status='CONSENT_WITHDRAWN' WHERE id=$1",
          [f.identity.sessionId],
        );
        await f.capture.updateRunState({
          ...f.identity,
          state: "CONSENT_WITHDRAWN",
          auditEvent: "CAPTURE_INTERRUPTED",
        });
        return original();
      });
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
        code: "CLINICAL_SCRIBE_CONSENT_WITHDRAWN",
      });
      expect((await f.capture.readRun(f.identity))?.state).toBe(
        "CONSENT_WITHDRAWN",
      );
      const rows = await db.query(
        "SELECT count(*)::int AS n FROM clinical_scribe_working_note_draft WHERE session_id=$1",
        [f.identity.sessionId],
      );
      expect(rows.rows[0]).toEqual({ n: 0 });
    }, 60000);
    it("preserves qualified same-scope doctor access without restricting draft generation to the recording creator", async () => {
      const f = await fixture();
      const other = {
        ...f.identity,
        actor: {
          id: "synthetic-second-qualified-doctor",
          role: "DOCTOR" as const,
        },
        idempotencyKey: "same-scope-second-doctor",
      };
      const result = await f.service.generateNoteDraft(other);
      expect(result.draft.sessionId).toBe(f.identity.sessionId);
      const audit = await db.query(
        "SELECT actor_id FROM clinical_scribe_audit_event WHERE session_id=$1 AND event_type='NOTE_DRAFT_GENERATED'",
        [f.identity.sessionId],
      );
      expect(audit.rows).toEqual([{ actor_id: other.actor.id }]);
    }, 60000);
    it.each([
      "CAPTURE_AUDIO_INCOMPLETE",
      "CAPTURE_COMMAND_TIMEOUT",
      "CAPTURE_ENCOUNTER_CHANGED",
      "CAPTURE_AUDIO_DELETED",
    ])(
      "does not resurrect a non-draft failure %s",
      async (failureCode) => {
        const f = await fixture();
        await f.capture.updateRunState({
          ...f.identity,
          state: "FAILED",
          failureCode: failureCode as "CAPTURE_AUDIO_INCOMPLETE",
          auditEvent: "CAPTURE_FAILED",
        });
        await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
          code:
            failureCode === "CAPTURE_ENCOUNTER_CHANGED"
              ? failureCode
              : "CAPTURE_NOT_READY_TO_FINALIZE",
        });
        expect(await f.capture.readRun(f.identity)).toMatchObject({
          state: "FAILED",
          failureCode,
        });
        expect(f.generate).not.toHaveBeenCalled();
        expect(f.asr.transcribeBatch).not.toHaveBeenCalled();
      },
      60000,
    );
    it("fails closed on draft audit failure without saving a draft or returning READY", async () => {
      const f = await fixture();
      await db.query(
        `CREATE FUNCTION aci0362_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='NOTE_DRAFT_GENERATED' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER aci0362_fail_audit BEFORE INSERT ON clinical_scribe_audit_event FOR EACH ROW EXECUTE FUNCTION aci0362_fail_audit()`,
        [],
      );
      try {
        await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
          code: "CLINICAL_SCRIBE_DEPENDENCY_UNAVAILABLE",
        });
        expect(await f.capture.readRun(f.identity)).toMatchObject({
          state: "FAILED",
          failureCode: "CAPTURE_DRAFT_UNAVAILABLE",
        });
        const rows = await db.query(
          "SELECT count(*)::int AS count FROM clinical_scribe_working_note_draft WHERE session_id=$1",
          [f.identity.sessionId],
        );
        expect(rows.rows[0]).toEqual({ count: 0 });
      } finally {
        await db.query(
          "DROP TRIGGER aci0362_fail_audit ON clinical_scribe_audit_event; DROP FUNCTION aci0362_fail_audit()",
          [],
        );
      }
    }, 60000);
    // Independent evidence probes only; never part of the candidate.
    it("INDEPENDENT original R1 device: empty drafting releases the natural BUSY device", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({ code: "SCRIBE_NOTE_DRAFT_EMPTY" });
      const device = await db.query("SELECT state FROM clinical_scribe_capture_device WHERE id=$1", [f.identity.deviceId]);
      expect(device.rows[0]).toEqual({ state: "READY" });
      expect((await f.capture.readRun(f.identity))?.state).toBe("FAILED");
    }, 60000);
    it("INDEPENDENT original R1 slot: empty drafting leaves a controlled route to the next segment", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({ code: "SCRIBE_NOTE_DRAFT_EMPTY" });
      const active = await db.query("SELECT count(*)::int AS count FROM clinical_scribe_capture_run WHERE tenant_id=$1 AND clinic_id=$2 AND doctor_id=$3 AND state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN') AND failure_code IS DISTINCT FROM 'CAPTURE_ENCOUNTER_CHANGED'", [f.identity.context.tenantId, f.identity.context.clinicId, f.identity.actor.id]);
      expect(active.rows[0]).toEqual({ count: 0 });
      const next = await f.startNext();
      expect((await f.capture.readRun(next))?.state).toBe("STARTING");
      expect(f.asr.transcribeBatch).not.toHaveBeenCalled();
    }, 60000);
    it("INDEPENDENT device lock waiting: old completion cannot release a newly committed BUSY segment", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({ code: "SCRIBE_NOTE_DRAFT_EMPTY" });
      const holder = await scopedPool.connect();
      let old: ReturnType<typeof f.coordinator.finalize> | undefined;
      const nextId = randomUUID();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT id FROM clinical_scribe_capture_device WHERE id=$1 FOR UPDATE", [f.identity.deviceId]);
        old = f.coordinator.finalize(f.identity);
        await vi.waitFor(async () => {
          const rows = await pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%FOR UPDATE OF device%'");
          expect(rows.rows[0].n).toBeGreaterThan(0);
        }, { timeout: 10000 });
        // Synthetic competing binder holds the same real device row lock.
        await holder.query(`INSERT INTO clinical_scribe_session
          (id,tenant_id,clinic_id,encounter_id,patient_id,actor_id,actor_role,status,storage_state,storage_object_ref,consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,start_idempotency_key_hash,started_at,updated_at,expires_at)
          SELECT $1,tenant_id,clinic_id,encounter_id,patient_id,actor_id,actor_role,'RECORDING',storage_state,storage_object_ref,consent_material_version,consent_material_hash,consent_subject,consent_method,consent_confirmed_at,$2,started_at,updated_at,expires_at FROM clinical_scribe_session WHERE id=$3`, [nextId,digest(nextId),f.identity.sessionId]);
        await holder.query(`INSERT INTO clinical_scribe_capture_run (session_id,tenant_id,clinic_id,doctor_id,encounter_id,device_id,state,command_action,command_version,acknowledged_command_version,command_issued_at,last_heartbeat_at)
          SELECT $1,tenant_id,clinic_id,doctor_id,encounter_id,device_id,'STARTING','START',1,0,NOW(),NOW() FROM clinical_scribe_capture_run WHERE session_id=$2`, [nextId,f.identity.sessionId]);
        await holder.query("UPDATE clinical_scribe_capture_device SET state='BUSY' WHERE id=$1", [f.identity.deviceId]);
        await holder.query("COMMIT");
        expect((await old).run.state).toBe("DRAFT_READY");
        const device = await db.query("SELECT state FROM clinical_scribe_capture_device WHERE id=$1",[f.identity.deviceId]);
        expect(device.rows[0]).toEqual({state:"BUSY"});
        const run = await db.query("SELECT state,command_action FROM clinical_scribe_capture_run WHERE session_id=$1",[nextId]);
        expect(run.rows[0]).toEqual({state:"STARTING",command_action:"START"});
      } finally {
        await holder.query("ROLLBACK");holder.release();
        await old?.catch(() => undefined);
      }
    }, 60000);
    it("INDEPENDENT concurrent late failure never downgrades the already-ready successful original", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({code:"SCRIBE_NOTE_DRAFT_EMPTY"});
      const valid = f.generate.getMockImplementation()!;
      let ready!:()=>void;let fail!:()=>void;let arrivals=0;let arrived!:()=>void;
      const readyGate=new Promise<void>((r)=>ready=r),failGate=new Promise<void>((r)=>fail=r),both=new Promise<void>((r)=>arrived=r);
      f.generate.mockImplementation(async()=>{
        const n=++arrivals;if(n===2)arrived();
        if(n===1){await readyGate;return valid();}
        await failGate;throw new Error("synthetic delayed dependency failure");
      });
      const first=f.coordinator.finalize(f.identity),second=f.coordinator.finalize(f.identity);
      await both;ready();expect((await first).run.state).toBe("DRAFT_READY");
      fail();expect(await second).toMatchObject({run:{state:"DRAFT_READY"},replayed:true});
      expect((await f.capture.readRun(f.identity))?.state).toBe("DRAFT_READY");
      const rows=await db.query("SELECT count(*)::int AS n FROM clinical_scribe_working_note_draft WHERE session_id=$1",[f.identity.sessionId]);expect(rows.rows[0]).toEqual({n:1});
      expect(f.asr.transcribeBatch).not.toHaveBeenCalled();
    },60000);
    it("INDEPENDENT withdrawal lock waiting: a delayed save sees the newly withdrawn session",async()=>{
      const f=await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({code:"SCRIBE_NOTE_DRAFT_EMPTY"});
      const valid=f.generate.getMockImplementation()!;
      let entered!:()=>void;let resume!:()=>void;
      const enteredGeneration=new Promise<void>((r)=>entered=r),generationGate=new Promise<void>((r)=>resume=r);
      f.generate.mockImplementation(async()=>{entered();await generationGate;return valid();});
      const holder=await scopedPool.connect();let pending:ReturnType<typeof f.coordinator.finalize>|undefined;
      try{
        pending=f.coordinator.finalize(f.identity);pending.catch(()=>undefined);await enteredGeneration;
        await holder.query("BEGIN");await holder.query("SELECT id FROM clinical_scribe_session WHERE id=$1 FOR UPDATE",[f.identity.sessionId]);
        resume();
        await vi.waitFor(async()=>{const rows=await pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%FROM clinical_scribe_session%' AND query LIKE '%FOR UPDATE%'");expect(rows.rows[0].n).toBeGreaterThan(0);},{timeout:10000});
        await holder.query("UPDATE clinical_scribe_session SET status='CONSENT_WITHDRAWN' WHERE id=$1",[f.identity.sessionId]);
        await holder.query("UPDATE clinical_scribe_capture_run SET state='CONSENT_WITHDRAWN' WHERE session_id=$1",[f.identity.sessionId]);await holder.query("COMMIT");
        await expect(pending).rejects.toMatchObject({code:"CLINICAL_SCRIBE_CONSENT_WITHDRAWN"});
        const rows=await db.query("SELECT count(*)::int AS n FROM clinical_scribe_working_note_draft WHERE session_id=$1",[f.identity.sessionId]);expect(rows.rows[0]).toEqual({n:0});
        expect((await f.capture.readRun(f.identity))?.state).toBe("CONSENT_WITHDRAWN");
      }finally{await holder.query("ROLLBACK");holder.release();await pending?.catch(()=>undefined);}
    },60000);
  },
);
