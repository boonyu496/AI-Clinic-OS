import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPlatformDrugReferenceStore } from "./platform-drug-reference-store.js";
import { AppError } from "../errors.js";

function referenceRow() {
  return {
    reference_id: "DRAFT-81005944F111",
    approval_number: "国药准字H53020638",
    generic_name: "地塞米松磷酸钠注射液",
    dosage_form: "注射剂",
    strength: "1ml:5mg*10支",
    manufacturer: "辰欣药业股份有限公司",
    content_sha256: null,
    knowledge_scope: "PLATFORM",
    source_kind: "PRODUCT_INSTRUCTION",
    version_label: null,
    instruction_text: null,
    license_status: "MISSING",
    valid_until: null,
    publication_status: "DRAFT",
    review_status: "UNREVIEWED",
  };
}

function fakeDb(handler: (sql: string, values: readonly unknown[]) => { rows: unknown[] }): TransactionalSqlExecutor {
  const executor: SqlExecutor = {
    query: async <Row>(text: string, values: readonly unknown[]) =>
      handler(text, values) as { rows: Row[] },
  };
  return {
    query: executor.query,
    transaction: async (work) => work(executor),
  };
}

describe("PostgresPlatformDrugReferenceStore", () => {
  it("records call and audit in one transaction and keeps draft non-clinical", async () => {
    const statements: string[] = [];
    const store = new PostgresPlatformDrugReferenceStore(
      fakeDb((sql) => {
        statements.push(sql);
        if (sql.includes("FROM platform_drug_reference_read")) {
          return { rows: [] };
        }
        if (
          sql.includes("FROM platform_drug_reference") &&
          sql.includes("WHERE reference_id")
        ) {
          return { rows: [referenceRow()] };
        }
        return { rows: [] };
      }),
    );
    const result = await store.recordCall({
      operationId: "op-call-1",
      referenceId: "DRAFT-81005944F111",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerId: "PractitionerRole/doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      encounterId: "enc-1",
      correlationId: "corr-1",
      readAt: "2026-10-20T16:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clinicallyUsable).toBe(false);
    expect(result.replayed).toBe(false);
    expect(statements.some((item) => item.includes("platform_drug_reference_read"))).toBe(
      true,
    );
    expect(
      statements.some((item) => item.includes("platform_drug_reference_audit")),
    ).toBe(true);
  });

  it("conflicts when same operation id has different payload", async () => {
    const store = new PostgresPlatformDrugReferenceStore(
      fakeDb((sql) => {
        if (sql.includes("FROM platform_drug_reference_read")) {
          return {
            rows: [
              {
                id: "read-1",
                reference_id: "DRAFT-81005944F111",
                tenant_id: "ten-a",
                clinic_id: "cli-a",
                practitioner_id: "PractitionerRole/doctor-1",
                practitioner_reference: "PractitionerRole/doctor-1",
                encounter_id: "enc-1",
                read_at: new Date("2026-10-20T16:00:00.000Z"),
                operation_id: "op-call-1",
                payload_hash: "different",
                version_label: null,
                clinically_usable: false,
              },
            ],
          };
        }
        return { rows: [] };
      }),
    );
    const result = await store.recordCall({
      operationId: "op-call-1",
      referenceId: "DRAFT-81005944F111",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerId: "PractitionerRole/doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      encounterId: "enc-2",
      correlationId: "corr-1",
      readAt: "2026-10-20T16:00:00.000Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("PLATFORM_REFERENCE_OPERATION_CONFLICT");
  });

  it("maps commit-ack loss to outcome unknown and does not claim definite failure", async () => {
    const database: TransactionalSqlExecutor = {
      query: vi.fn(),
      transaction: async () => {
        throw new SqlTransactionCommitUnknownError(new Error("ack lost"));
      },
    };
    const store = new PostgresPlatformDrugReferenceStore(database);
    await expect(
      store.recordCall({
        operationId: "op-call-unknown",
        referenceId: "DRAFT-81005944F111",
        tenantId: "ten-a",
        clinicId: "cli-a",
        actorId: "doctor-1",
        practitionerId: "PractitionerRole/doctor-1",
        practitionerReference: "PractitionerRole/doctor-1",
        encounterId: "enc-1",
        correlationId: "corr-1",
        readAt: "2026-10-20T16:00:00.000Z",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "PLATFORM_REFERENCE_OUTCOME_UNKNOWN",
    } satisfies Partial<AppError>);
  });

  it("0082 migration is additive and preserves draft defaults", () => {
    const sql = readFileSync(
      new URL(
        "../../migrations/0082_platform_drug_reference_audit.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS instruction_text");
    expect(sql).toContain("DEFAULT 'DRAFT'");
    expect(sql).toContain("platform_drug_reference_audit");
    expect(sql).not.toContain("DELETE FROM platform_drug_reference");
  });
});
