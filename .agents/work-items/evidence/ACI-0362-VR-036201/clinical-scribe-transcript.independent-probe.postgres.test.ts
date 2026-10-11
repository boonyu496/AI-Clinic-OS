import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ClinicalScribeTranscriptApplicationService } from "../application/clinical-scribe-transcript-application-service.js";
import { ClinicalScribeCaptureCoordinator } from "../application/clinical-scribe-capture-coordinator.js";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { createTranscriptFromAsrResult } from "../domain/clinical-scribe-transcript.js";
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
      await db.query(
        `INSERT INTO clinical_scribe_capture_run (session_id,tenant_id,clinic_id,doctor_id,encounter_id,device_id,state,command_action,command_version,acknowledged_command_version,command_issued_at,last_heartbeat_at) VALUES($1,$2,$3,$4,$5,$6,'DRAFTING','STOP',2,2,$7,$7)`,
        [
          identity.sessionId,
          identity.context.tenantId,
          identity.context.clinicId,
          identity.actor.id,
          identity.encounterId,
          identity.deviceId,
          identity.occurredAt,
        ],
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
          generate: async () => ({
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
        },
      });
      const coordinator = new ClinicalScribeCaptureCoordinator({
        repository: capture,
        sessionRepository: sessions,
        audioStorage: new InMemoryEncryptedClinicalScribeStorage(),
        transcriptService: service,
      });
      return { identity, service, coordinator, capture, transcript, asr };
    };
    it("does not persist empty output, commits failed audit/stage, then recovers with original transcript intact", async () => {
      const f = await fixture(true);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({
        code: "SCRIBE_NOTE_DRAFT_EMPTY",
      });
      expect(await f.capture.readRun(f.identity)).toMatchObject({
        state: "DRAFTING",
        failureCode: "CAPTURE_DRAFT_EMPTY",
      });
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
          state: "DRAFTING",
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
    it("INDEPENDENT R1: empty drafting must not trap the natural BUSY device", async () => {
      const f = await fixture(true);
      // Natural bindRun changes READY to BUSY; implementer fixture skipped it.
      await db.query("UPDATE clinical_scribe_capture_device SET state='BUSY' WHERE id=$1", [f.identity.deviceId]);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({ code: "SCRIBE_NOTE_DRAFT_EMPTY" });
      const device = await db.query("SELECT state FROM clinical_scribe_capture_device WHERE id=$1", [f.identity.deviceId]);
      expect(device.rows[0]).toEqual({ state: "READY" });
    }, 60000);
    it("INDEPENDENT R1: empty drafting must leave a controlled route to the next segment", async () => {
      const f = await fixture(true);
      await db.query("UPDATE clinical_scribe_capture_device SET state='BUSY' WHERE id=$1", [f.identity.deviceId]);
      await expect(f.coordinator.finalize(f.identity)).rejects.toMatchObject({ code: "SCRIBE_NOTE_DRAFT_EMPTY" });
      const active = await db.query("SELECT count(*)::int AS count FROM clinical_scribe_capture_run WHERE tenant_id=$1 AND clinic_id=$2 AND doctor_id=$3 AND state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN') AND failure_code IS DISTINCT FROM 'CAPTURE_ENCOUNTER_CHANGED'", [f.identity.context.tenantId, f.identity.context.clinicId, f.identity.actor.id]);
      expect(active.rows[0]).toEqual({ count: 0 });
    }, 60000);
  },
);
