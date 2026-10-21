import { describe, expect, it } from "vitest";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresClinicInstructionOriginMappingStore } from "./clinic-instruction-origin-mapping-store.js";
import { PostgresClinicPlatformSourceAdoptionStore } from "./clinic-platform-source-adoption-store.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-10-21T12:00:00.000Z");

function failingDb(error: unknown): TransactionalSqlExecutor {
  return {
    async query() {
      throw new Error("unexpected top-level query");
    },
    async transaction() {
      throw error;
    },
  };
}

describe("PostgresClinicInstructionOriginMappingStore", () => {
  it("wires non-optional mapping store on Postgres adoption store", () => {
    const adoption = new PostgresClinicPlatformSourceAdoptionStore(
      failingDb(new Error("unused")),
    );
    expect(adoption.instructionOriginMappings).toBeInstanceOf(
      PostgresClinicInstructionOriginMappingStore,
    );
  });

  it("maps missing relation to STORE_UNCONFIGURED", async () => {
    const store = new PostgresClinicInstructionOriginMappingStore(
      failingDb({ code: "42P01", message: "relation does not exist" }),
    );
    const result = await store.getMapping({
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      correlationId: "corr-1",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      now: NOW,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_STORE_UNCONFIGURED",
    });
  });

  it("maps commit-unknown to OUTCOME_UNKNOWN without guessed rollback", async () => {
    const store = new PostgresClinicInstructionOriginMappingStore(
      failingDb(new SqlTransactionCommitUnknownError()),
    );
    const result = await store.decide({
      operationId: "op-unknown-1",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: "corr-1",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      decision: "CONFIRM",
      expectedRevision: 0,
      sourceId: "ref-1",
      versionId: "ver-1",
      contentSha256: "a".repeat(64),
      now: NOW,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN",
    });
  });

  it("getMapping returns unbound projection when no current row", async () => {
    const sql: SqlExecutor = {
      async query(text: string) {
        if (text.includes("clinic_instruction_origin_mapping_audit")) {
          return { rows: [], rowCount: 1 };
        }
        if (text.includes("FROM clinic_instruction_origin_mapping")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      },
    };
    const db: TransactionalSqlExecutor = {
      async query() {
        throw new Error("unexpected");
      },
      async transaction(work) {
        return work(sql);
      },
    };
    const store = new PostgresClinicInstructionOriginMappingStore(db);
    const result = await store.getMapping({
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      correlationId: "corr-1",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      now: NOW,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mapping.unbound).toBe(true);
    expect(result.mapping.revision).toBe(0);
    expect(result.mapping.clinicalSuggestionsEnabled).toBe(false);
    expect(result.mapping.currentlyEffective).toBe(false);
  });
});
