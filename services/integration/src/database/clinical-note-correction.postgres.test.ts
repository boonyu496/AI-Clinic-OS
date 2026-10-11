import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PostgresEncounterNoteRepository,
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

const url = process.env.ACI0361_TEST_DATABASE_URL;
describe.skipIf(!url)(
  "ACI0361 real PostgreSQL existing note correction boundary",
  () => {
    let pool: Pool,
      scoped: Pool,
      db: PostgresSqlDatabase,
      repo: PostgresEncounterNoteRepository,
      schema: string;
    const context = {
      tenantId: "tenant-synthetic",
      clinicId: "clinic-synthetic",
      correlationId: "correlation-synthetic",
    };
    const identity = {
      context,
      encounterId: "encounter-synthetic",
      patientId: "patient-synthetic",
      actorId: "doctor-synthetic",
      correlationId: "correlation-synthetic",
    };
    beforeEach(async () => {
      schema = "aci0361_note_" + randomUUID().replaceAll("-", "");
      pool = new Pool({ connectionString: url, max: 4 });
      await pool.query(`CREATE SCHEMA ${schema}`);
      scoped = new Pool({
        connectionString: url,
        max: 4,
        options: `-c search_path=${schema}`,
      });
      db = new PostgresSqlDatabase(scoped);
      repo = new PostgresEncounterNoteRepository(db);
      for (const name of [
        "0002_create_encounter_note_draft.sql",
        "0011_create_note_confirmation_correction.sql",
        "0012_create_clinical_scribe_session.sql",
        "0013_create_clinical_scribe_transcript.sql",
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
      ])
        await db.query(
          await readFile(
            new URL(`../../migrations/${name}`, import.meta.url),
            "utf8",
          ),
          [],
        );
      await repo.saveDraft({
        ...identity,
        authorId: identity.actorId,
        idempotencyKey: "save-synthetic",
        draft: {
          subjective: "合成原稿",
          assessment: "合成医生评估",
          plan: "合成医生计划",
        },
      });
    }, 20000);
    afterEach(async () => {
      await scoped?.end();
      if (!/^aci0361_note_[a-f0-9]{32}$/.test(schema))
        throw Error("Unsafe fixture schema");
      await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await pool.end();
    }, 20000);
    const confirm = () =>
      repo.confirmNote({ ...identity, idempotencyKey: "confirm-synthetic" });
    const correction = {
      subjective: "合成原稿及补充",
      assessment: "合成医生评估",
      plan: "合成医生计划",
      reasonCode: "SUPPLEMENTARY_INFO" as const,
      reasonDetail: "合成补充原因",
      expectedRevisionNo: 0,
    };
    it("appends an immutable successor and replays the original operation without a duplicate revision", async () => {
      const first = await confirm();
      const result = await repo.correctNote({
        ...identity,
        idempotencyKey: "correction-synthetic",
        correction,
      });
      expect(result.revision).toMatchObject({
        revisionNo: 1,
        predecessorRevisionId: first.revision.id,
      });
      expect(result.note.formalState).toBe("confirmed");
      const replay = await repo.correctNote({
        ...identity,
        idempotencyKey: "correction-synthetic",
        correction,
      });
      expect(replay.replayed).toBe(true);
      const history = await repo.listRevisions(identity);
      expect(history.map((x) => x.revisionNo)).toEqual([0, 1]);
      expect(history[0]?.subjective).toBe("合成原稿");
    });
    it("rejects a draft overwrite after confirmation", async () => {
      await confirm();
      await expect(
        repo.saveDraft({
          ...identity,
          authorId: identity.actorId,
          idempotencyKey: "illegal-save",
          draft: { subjective: "合成非法覆盖", expectedVersion: 1 },
        }),
      ).rejects.toMatchObject({ code: "NOTE_ALREADY_CONFIRMED" });
    });
    it("rejects correction on a record which has not been confirmed", async () => {
      await expect(
        repo.correctNote({
          ...identity,
          idempotencyKey: "not-confirmed",
          correction,
        }),
      ).rejects.toMatchObject({ code: "NOTE_NOT_CONFIRMED" });
    });
    it("rolls back note and revision when the required audit insertion fails", async () => {
      await confirm();
      const faulty: TransactionalSqlExecutor = {
        query: db.query.bind(db),
        transaction: (work) =>
          db.transaction((tx) =>
            work({
              query: async (sql, values) => {
                if (sql.includes("INSERT INTO clinical_audit_event"))
                  throw Error("controlled audit failure");
                return tx.query(sql, values);
              },
            }),
          ),
      };
      await expect(
        new PostgresEncounterNoteRepository(faulty).correctNote({
          ...identity,
          idempotencyKey: "audit-failure",
          correction,
        }),
      ).rejects.toThrow("controlled audit failure");
      const history = await repo.listRevisions(identity);
      expect(history).toHaveLength(1);
      const current = await repo.findDraft(identity);
      expect(current?.confirmation?.currentRevisionNo).toBe(0);
      expect(current?.subjective).toBe("合成原稿");
    });
    it("permits only one of two concurrent corrections at the same revision", async () => {
      await confirm();
      const results = await Promise.allSettled([
        repo.correctNote({
          ...identity,
          idempotencyKey: "concurrent-a",
          correction,
        }),
        repo.correctNote({
          ...identity,
          idempotencyKey: "concurrent-b",
          correction: { ...correction, subjective: "合成另一个补充" },
        }),
      ]);
      expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((x) => x.status === "rejected")).toHaveLength(1);
      expect(await repo.listRevisions(identity)).toHaveLength(2);
    });
    it("does not correct a note through a different clinic scope", async () => {
      await confirm();
      await expect(
        repo.correctNote({
          ...identity,
          context: { ...context, clinicId: "other-clinic" },
          idempotencyKey: "cross-clinic",
          correction,
        }),
      ).rejects.toBeDefined();
      expect(await repo.listRevisions(identity)).toHaveLength(1);
    });
  },
);
