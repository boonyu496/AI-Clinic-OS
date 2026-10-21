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
          return { rows: [] };
        }
        if (text.includes("FROM clinic_instruction_origin_mapping")) {
          return { rows: [] };
        }
        return { rows: [] };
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

  it("rows-only UPDATE RETURNING establishes CAS; stale CAS adds no audit/receipt", async () => {
    let mappingRevision = 1;
    let mappingStatus: "BOUND" | "REVOKED" = "BOUND";
    let decideAudits = 0;
    let receipts = 0;
    let returningEmptyConflicts = 0;

    const rowsOnlySql: SqlExecutor = {
      async query(text: string, values: readonly unknown[] = []) {
        if (text.includes("pg_advisory_xact_lock")) {
          return { rows: [] };
        }
        if (
          text.includes(
            "FROM clinic_instruction_origin_mapping_operation_receipt",
          )
        ) {
          return { rows: [] };
        }
        if (
          text.includes("FROM clinic_instruction_origin_mapping") &&
          text.includes("FOR UPDATE")
        ) {
          return {
            rows: [
              {
                tenant_id: "ten-a",
                clinic_id: "cli-a",
                knowledge_release_id: RELEASE_ID,
                instruction_id: INSTRUCTION_ID,
                status: mappingStatus,
                revision: mappingRevision,
                catalog_kind: "PLATFORM_PRODUCT_INSTRUCTION",
                source_id: "ref-product-1",
                version_id: "ver-product-1",
                content_sha256: "a".repeat(64),
                practitioner_reference: "PractitionerRole/doctor-1",
                actor_id: "doctor-1",
                decided_at: NOW.toISOString(),
                correlation_id: "corr-bound",
              },
            ],
          };
        }
        if (
          text.includes("UPDATE clinic_instruction_origin_mapping") &&
          text.includes("RETURNING revision")
        ) {
          const expectedRevision = values[14];
          if (expectedRevision !== mappingRevision) {
            returningEmptyConflicts += 1;
            return { rows: [] };
          }
          mappingStatus = values[0] as "BOUND" | "REVOKED";
          mappingRevision = values[1] as number;
          return { rows: [{ revision: mappingRevision }] };
        }
        if (text.includes("SAVEPOINT") || text.includes("RELEASE SAVEPOINT")) {
          return { rows: [] };
        }
        if (text.includes("ROLLBACK TO SAVEPOINT")) {
          return { rows: [] };
        }
        if (
          text.includes("FROM platform_drug_instruction_version") ||
          text.includes("FROM platform_drug_reference") ||
          text.includes("platform_drug_instruction_eligibility")
        ) {
          return { rows: [] };
        }
        if (
          text.includes("INSERT INTO clinic_instruction_origin_mapping_audit")
        ) {
          if (String(values[5]) === "DECIDE") {
            decideAudits += 1;
          }
          return { rows: [] };
        }
        if (
          text.includes(
            "INSERT INTO clinic_instruction_origin_mapping_operation_receipt",
          )
        ) {
          receipts += 1;
          return { rows: [] };
        }
        return { rows: [] };
      },
    };

    const db: TransactionalSqlExecutor = {
      async query() {
        throw new Error("unexpected");
      },
      async transaction(work) {
        return work(rowsOnlySql);
      },
    };
    const store = new PostgresClinicInstructionOriginMappingStore(db);

    const revoked = await store.decide({
      operationId: "op-revoke-rows-only",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: "corr-revoke",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      decision: "REVOKE",
      expectedRevision: 1,
      sourceId: null,
      versionId: null,
      contentSha256: null,
      now: NOW,
    });
    expect(revoked.ok).toBe(true);
    if (!revoked.ok) return;
    expect(revoked.currentMapping.status).toBe("REVOKED");
    expect(revoked.currentMapping.revision).toBe(2);
    expect(decideAudits).toBe(1);
    expect(receipts).toBe(1);

    // FOR UPDATE sees rev1 (domain CAS passes) but UPDATE RETURNING is empty → conflict, no new audit/receipt.
    let sawForUpdate = false;
    const abaSql: SqlExecutor = {
      async query(text: string, values: readonly unknown[] = []) {
        if (
          text.includes("FROM clinic_instruction_origin_mapping") &&
          text.includes("FOR UPDATE")
        ) {
          sawForUpdate = true;
          return {
            rows: [
              {
                tenant_id: "ten-a",
                clinic_id: "cli-a",
                knowledge_release_id: RELEASE_ID,
                instruction_id: INSTRUCTION_ID,
                status: "BOUND",
                revision: 1,
                catalog_kind: "PLATFORM_PRODUCT_INSTRUCTION",
                source_id: "ref-product-1",
                version_id: "ver-product-1",
                content_sha256: "a".repeat(64),
                practitioner_reference: "PractitionerRole/doctor-1",
                actor_id: "doctor-1",
                decided_at: NOW.toISOString(),
                correlation_id: "corr-bound",
              },
            ],
          };
        }
        if (
          text.includes("UPDATE clinic_instruction_origin_mapping") &&
          text.includes("RETURNING revision")
        ) {
          returningEmptyConflicts += 1;
          return { rows: [] };
        }
        return rowsOnlySql.query(text, values);
      },
    };
    const abaStore = new PostgresClinicInstructionOriginMappingStore({
      async query() {
        throw new Error("unexpected");
      },
      async transaction(work) {
        return work(abaSql);
      },
    });
    const abaResult = await abaStore.decide({
      operationId: "op-aba-returning-empty",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: "corr-aba",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      decision: "REVOKE",
      expectedRevision: 1,
      sourceId: null,
      versionId: null,
      contentSha256: null,
      now: NOW,
    });
    expect(sawForUpdate).toBe(true);
    expect(abaResult).toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
    });
    expect(returningEmptyConflicts).toBe(1);
    expect(decideAudits).toBe(1);
    expect(receipts).toBe(1);
  });
});
