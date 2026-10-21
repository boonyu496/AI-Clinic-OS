import { describe, expect, it } from "vitest";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresClinicProductInstructionClinicalScopeStore } from "./clinic-product-instruction-clinical-scope-store.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-10-21T12:00:00.000Z");
const SHA = "a".repeat(64);
const DIGEST = "b".repeat(64);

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

function confirmedScopeRow(revision = 1) {
  return {
    tenant_id: "ten-a",
    clinic_id: "cli-a",
    knowledge_release_id: RELEASE_ID,
    instruction_id: INSTRUCTION_ID,
    status: "CONFIRMED" as const,
    revision,
    catalog_kind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
    source_id: "ref-product-1",
    version_id: "ver-product-1",
    content_sha256: SHA,
    mapping_revision: 1,
    instruction_structured_content_sha256: DIGEST,
    reviewed_by: "independent-reviewer",
    reviewed_at: NOW.toISOString(),
    indication_icd10_codes: ["J06.9"],
    scope_payload_sha256: "c".repeat(64),
    practitioner_reference: "PractitionerRole/doctor-1",
    actor_id: "doctor-1",
    decided_at: NOW.toISOString(),
    correlation_id: "corr-bound",
  };
}

describe("PostgresClinicProductInstructionClinicalScopeStore", () => {
  it("maps missing relation to STORE_UNCONFIGURED", async () => {
    const store = new PostgresClinicProductInstructionClinicalScopeStore(
      failingDb({ code: "42P01", message: "relation does not exist" }),
    );
    const result = await store.getScope({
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
      code: "CLINICAL_SCOPE_STORE_UNCONFIGURED",
    });
  });

  it("maps commit-unknown to OUTCOME_UNKNOWN", async () => {
    const store = new PostgresClinicProductInstructionClinicalScopeStore(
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
      decision: "REVOKE",
      expectedRevision: 1,
      expectedMappingRevision: null,
      expectedInstructionStructuredContentSha256: null,
      expectedReviewedBy: null,
      expectedReviewedAt: null,
      indicationIcd10Codes: null,
      now: NOW,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_OUTCOME_UNKNOWN",
    });
  });

  it("receipt actor/payload mismatch returns OPERATION_CONFLICT", async () => {
    const sql: SqlExecutor = {
      async query(text: string) {
        if (text.includes("pg_advisory_xact_lock")) {
          return { rows: [] };
        }
        if (
          text.includes(
            "FROM clinic_product_instruction_clinical_scope_operation_receipt",
          )
        ) {
          return {
            rows: [
              {
                actor_id: "doctor-other",
                payload_hash: "d".repeat(64),
                result_json: { decisionReceipt: {} },
              },
            ],
          };
        }
        return { rows: [] };
      },
    };
    const store = new PostgresClinicProductInstructionClinicalScopeStore({
      async query() {
        throw new Error("unexpected");
      },
      async transaction(work) {
        return work(sql);
      },
    });
    const result = await store.decide({
      operationId: "op-conflict-1",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: "corr-conflict",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      decision: "REVOKE",
      expectedRevision: 1,
      expectedMappingRevision: null,
      expectedInstructionStructuredContentSha256: null,
      expectedReviewedBy: null,
      expectedReviewedAt: null,
      indicationIcd10Codes: null,
      now: NOW,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_OPERATION_CONFLICT",
    });
  });

  it("rows-only UPDATE RETURNING empty establishes CAS; no new audit/receipt", async () => {
    let decideAudits = 0;
    let receipts = 0;
    let returningEmptyConflicts = 0;
    let sawForUpdate = false;

    const abaSql: SqlExecutor = {
      async query(text: string) {
        if (text.includes("pg_advisory_xact_lock")) {
          return { rows: [] };
        }
        if (
          text.includes(
            "FROM clinic_product_instruction_clinical_scope_operation_receipt",
          )
        ) {
          return { rows: [] };
        }
        if (
          text.includes("FROM clinic_product_instruction_clinical_scope") &&
          text.includes("FOR UPDATE")
        ) {
          sawForUpdate = true;
          return { rows: [confirmedScopeRow(1)] };
        }
        if (
          text.includes("UPDATE clinic_product_instruction_clinical_scope") &&
          text.includes("RETURNING revision")
        ) {
          returningEmptyConflicts += 1;
          return { rows: [] };
        }
        if (text.includes("SAVEPOINT") || text.includes("RELEASE SAVEPOINT")) {
          return { rows: [] };
        }
        if (text.includes("ROLLBACK TO SAVEPOINT")) {
          return { rows: [] };
        }
        if (
          text.includes(
            "INSERT INTO clinic_product_instruction_clinical_scope_audit",
          )
        ) {
          decideAudits += 1;
          return { rows: [] };
        }
        if (
          text.includes(
            "INSERT INTO clinic_product_instruction_clinical_scope_operation_receipt",
          )
        ) {
          receipts += 1;
          return { rows: [] };
        }
        return { rows: [] };
      },
    };

    const store = new PostgresClinicProductInstructionClinicalScopeStore({
      async query() {
        throw new Error("unexpected");
      },
      async transaction(work) {
        return work(abaSql);
      },
    });

    const abaResult = await store.decide({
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
      expectedMappingRevision: null,
      expectedInstructionStructuredContentSha256: null,
      expectedReviewedBy: null,
      expectedReviewedAt: null,
      indicationIcd10Codes: null,
      now: NOW,
    });
    expect(sawForUpdate).toBe(true);
    expect(abaResult).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_CAS_CONFLICT",
    });
    expect(returningEmptyConflicts).toBe(1);
    expect(decideAudits).toBe(0);
    expect(receipts).toBe(0);
  });
});
