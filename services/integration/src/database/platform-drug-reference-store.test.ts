import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPlatformDrugReferenceStore } from "./platform-drug-reference-store.js";
import { AppError } from "../errors.js";
import { InMemoryPlatformDrugReferenceStore } from "../adapters/construction/in-memory-platform-drug-reference-store.js";
import {
  platformCallOperationPayload,
  platformOverlayWriteOperationPayload,
} from "../domain/platform-drug-reference.js";
import { createHash } from "node:crypto";

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function identityRow() {
  return {
    reference_id: "DRAFT-81005944F111",
    approval_number: "国药准字H53020638",
    generic_name: "地塞米松磷酸钠注射液",
    dosage_form: "注射剂",
    strength: "1ml:5mg*10支",
    manufacturer: "辰欣药业股份有限公司",
    content_sha256: null,
  };
}

function fakeDb(
  handler: (sql: string, values: readonly unknown[]) => { rows: unknown[] },
): TransactionalSqlExecutor {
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
  it("records call and audit in one transaction without hashing server time", async () => {
    const statements: string[] = [];
    const valuesLog: unknown[][] = [];
    const store = new PostgresPlatformDrugReferenceStore(
      fakeDb((sql, values) => {
        statements.push(sql);
        valuesLog.push([...values]);
        if (sql.includes("platform_drug_reference_operation_receipt") && sql.includes("SELECT")) {
          return { rows: [] };
        }
        if (
          sql.includes("FROM platform_drug_reference") &&
          sql.includes("WHERE reference_id") &&
          !sql.includes("instruction_version")
        ) {
          return { rows: [identityRow()] };
        }
        if (sql.includes("platform_drug_instruction_version")) {
          return { rows: [] };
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
    const expected = hash(
      platformCallOperationPayload({
        tenantId: "ten-a",
        clinicId: "cli-a",
        actorId: "doctor-1",
        referenceId: "DRAFT-81005944F111",
        practitionerId: "PractitionerRole/doctor-1",
        practitionerReference: "PractitionerRole/doctor-1",
        encounterId: "enc-1",
      }),
    );
    expect(valuesLog.some((row) => row.includes(expected))).toBe(true);
    expect(
      statements.some((item) => item.includes("platform_drug_reference_audit")),
    ).toBe(true);
    expect(
      statements.some((item) =>
        item.includes("platform_drug_reference_operation_receipt"),
      ),
    ).toBe(true);
  });

  it("maps commit-ack loss to outcome unknown", async () => {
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

  it("0083 is additive and 0082 bytes stay version-table free", () => {
    const sql82 = readFileSync(
      new URL(
        "../../migrations/0082_platform_drug_reference_audit.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const sql83 = readFileSync(
      new URL(
        "../../migrations/0083_platform_drug_instruction_versions.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(sql82).not.toContain("platform_drug_instruction_version");
    expect(sql83).toContain("platform_drug_instruction_version");
    expect(sql83).toContain("platform_drug_reference_operation_receipt");
    expect(sql83).toContain("BEFORE UPDATE OR DELETE");
  });
});

describe("in-memory F02/F05 counterexamples", () => {
  it("replays same call when only readAt/correlation change", async () => {
    const store = new InMemoryPlatformDrugReferenceStore();
    const base = {
      operationId: "op-stable-1",
      referenceId: "DRAFT-81005944F111",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerId: "PractitionerRole/doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      encounterId: "enc-1",
      correlationId: "corr-a",
      readAt: "2026-10-20T15:10:00.000Z",
    };
    expect((await store.recordCall(base)).ok).toBe(true);
    const replay = await store.recordCall({
      ...base,
      correlationId: "corr-b",
      readAt: "2026-10-20T15:10:01.000Z",
    });
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.replayed).toBe(true);
    expect(store.readCount()).toBe(1);
  });

  it("keeps opB current after replaying earlier opA overlay receipt", async () => {
    const store = new InMemoryPlatformDrugReferenceStore();
    const common = {
      referenceId: "DRAFT-81005944F111",
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: "corr-1",
      overlayId: "ten-a|cli-a|DRAFT-81005944F111",
    };
    const a = await store.saveOverlay({
      ...common,
      operationId: "overlay-op-a",
      indication: "A适应证",
      dose: "A剂量",
      route: "口服",
    });
    expect(a.ok).toBe(true);
    const b = await store.saveOverlay({
      ...common,
      operationId: "overlay-op-b",
      indication: "B适应证",
      dose: "B剂量",
      route: "静脉注射",
    });
    expect(b.ok).toBe(true);
    const replayA = await store.saveOverlay({
      ...common,
      operationId: "overlay-op-a",
      indication: "A适应证",
      dose: "A剂量",
      route: "口服",
      correlationId: "corr-replay",
    });
    expect(replayA.ok).toBe(true);
    if (!replayA.ok) return;
    expect(replayA.replayed).toBe(true);
    expect(replayA.overlay.indication).toBe("A适应证");
    expect(store.currentOverlay("ten-a", "cli-a", "DRAFT-81005944F111")?.indication).toBe(
      "B适应证",
    );
    expect(
      hash(
        platformOverlayWriteOperationPayload({
          tenantId: "ten-a",
          clinicId: "cli-a",
          actorId: "doctor-1",
          referenceId: "DRAFT-81005944F111",
          indication: "A适应证",
          dose: "A剂量",
          route: "口服",
        }),
      ),
    ).not.toBe(
      hash(
        platformOverlayWriteOperationPayload({
          tenantId: "ten-a",
          clinicId: "cli-a",
          actorId: "doctor-1",
          referenceId: "DRAFT-81005944F111",
          indication: "B适应证",
          dose: "B剂量",
          route: "静脉注射",
        }),
      ),
    );
  });
});
