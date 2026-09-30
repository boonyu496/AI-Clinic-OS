import { describe, expect, it, vi } from "vitest";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import {
  PostgresStopWriteRepository,
  PostgresStopWriteAuditRepository,
} from "./stop-write-repository.js";
import type { StopWriteScope } from "../ports/stop-write-latch-repository.js";

const scope: StopWriteScope = {
  tenantId: "tenant-probe",
  clinicId: "clinic-probe",
};

const actor = {
  id: "doc-1",
  name: "Dr. Test",
  role: "DOCTOR" as const,
};

function createMockDb(
  initialRows: Record<string, unknown>[] = [],
  mode?: "ACTIVE" | "STOP_WRITE" | "READ_ONLY",
): TransactionalSqlExecutor {
  const store: Record<string, unknown>[] = [...initialRows];
  const query = vi
    .fn()
    .mockImplementation(async (sql: string, params?: unknown[]) => {
      const trimmed = sql.trim().toUpperCase();
      if (trimmed.startsWith("SELECT")) {
        if (trimmed.includes("FROM STOP_WRITE_LATCH")) {
          return {
            rows: mode
              ? [
                  {
                    tenant_id: scope.tenantId,
                    clinic_id: scope.clinicId,
                    cycle_id: "00000000-0000-4000-8000-000000000001",
                    mode,
                    updated_at: new Date().toISOString(),
                  },
                ]
              : store.filter((row) => row.mode !== undefined),
          };
        }
        return { rows: store };
      }
      if (trimmed.startsWith("INSERT") || trimmed.startsWith("UPDATE")) {
        const paramObj: Record<string, unknown> = {};
        if (params) {
          params.forEach((val, idx) => {
            paramObj[`p${idx}`] = val;
          });
        }
        return { rows: [{ id: "mock-id", ...paramObj }] };
      }
      return { rows: [] };
    });

  return {
    query,
    transaction: async (work) => work({ query } as SqlExecutor),
  };
}

describe("PostgresStopWriteRepository Unit & Contract", () => {
  it("holds the clinic row and writes required audit on the same transaction executor", async () => {
    const statements: string[] = [];
    let committed = false;
    let failAudit = true;
    const query: SqlExecutor["query"] = async (sql) => {
      statements.push(sql.trim());
      if (sql.includes("stop_write_audit_events") && failAudit) {
        throw new Error("synthetic audit insert failure");
      }
      return { rows: [] };
    };
    const db: TransactionalSqlExecutor = {
      query,
      async transaction(work) {
        const result = await work({ query });
        committed = true;
        return result;
      },
    };
    const externalAudit = { append: vi.fn() };
    const repository = new PostgresStopWriteRepository(db);
    const execute = () =>
      repository.withAuditedTransaction(
        scope,
        externalAudit,
        async (scoped, audit) => {
          await scoped.latch(scope, actor, "synthetic outage");
          await audit.append({
            tenantId: scope.tenantId,
            clinicId: scope.clinicId,
            action: "STOP_WRITE_LATCHED",
            actorId: actor.id,
            actorRole: actor.role,
            actorName: actor.name,
            correlationId: "corr-atomic-1",
            occurredAt: new Date().toISOString(),
          });
        },
      );

    await expect(execute()).rejects.toThrow("synthetic audit insert failure");
    expect(committed).toBe(false);
    expect(externalAudit.append).not.toHaveBeenCalled();
    expect(statements[0]).toContain("INSERT INTO stop_write_latch");
    expect(statements[1]).toContain("FOR UPDATE");
    expect(statements.at(-1)).toContain("INSERT INTO stop_write_audit_events");

    failAudit = false;
    await expect(execute()).resolves.toBeUndefined();
    expect(committed).toBe(true);
  });

  it("refuses a repository executor without transactions", async () => {
    const repository = new PostgresStopWriteRepository({
      query: async () => ({ rows: [] }),
    });
    await expect(
      repository.withAuditedTransaction(scope, { append: vi.fn() }, async () =>
        Promise.resolve(),
      ),
    ).rejects.toThrow("STOP_WRITE_TRANSACTION_UNCONFIGURED");
  });

  it("defaults to ACTIVE state when no rows exist in database", async () => {
    const db = createMockDb([]);
    const repository = new PostgresStopWriteRepository(db);

    const state = await repository.getState(scope);
    expect(state.mode).toBe("ACTIVE");
    expect(state.tenantId).toBe(scope.tenantId);
    expect(state.clinicId).toBe(scope.clinicId);
  });

  it("locks rows with FOR UPDATE and resolves discrepancies", async () => {
    const existingRec = {
      id: "rec-disc-1",
      tenant_id: scope.tenantId,
      clinic_id: scope.clinicId,
      cycle_id: "00000000-0000-4000-8000-000000000001",
      paper_doc_type: "PAPER-CHARGE",
      paper_serial_no: "PCH-001",
      electronic_reference_id: "inv-001",
      patient_identifier: "PT-01",
      status: "DISCREPANCY_FLAGGED",
      discrepancy_note: "差额20元",
      reconciled_by: JSON.stringify(actor),
      reconciled_at: new Date().toISOString(),
      disposition_action: null,
      resolution_note: null,
      resolved_by: null,
      resolved_at: null,
      created_at: new Date().toISOString(),
    };

    const db = createMockDb([existingRec], "READ_ONLY");
    const repository = new PostgresStopWriteRepository(db);

    const resolved = await repository.resolveDiscrepancy(scope, {
      recordId: "rec-disc-1",
      dispositionAction: "FORMAL_CORRECTION_FILED",
      resolutionNote: "已核准补录",
      officialReceiptId: "erp:SalesInvoice/inv-001",
      resolvedBy: actor,
    });

    expect(resolved.status).toBe("RESOLVED");
    expect(resolved.dispositionAction).toBe("FORMAL_CORRECTION_FILED");
    expect(resolved.resolutionNote).toBe("已核准补录");

    // Check FOR UPDATE query was executed
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining("FOR UPDATE"),
      [
        "rec-disc-1",
        scope.tenantId,
        scope.clinicId,
        "00000000-0000-4000-8000-000000000001",
      ],
    );

    // Check UPDATE was executed
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE paper_reconciliation_records"),
      expect.arrayContaining(["FORMAL_CORRECTION_FILED", "已核准补录"]),
    );
  });

  it("throws RECONCILIATION_RECORD_NOT_FOUND when resolving missing record", async () => {
    const db = createMockDb([], "READ_ONLY");
    const repository = new PostgresStopWriteRepository(db);

    await expect(
      repository.resolveDiscrepancy(scope, {
        recordId: "missing-id",
        dispositionAction: "PAPER_VOIDED",
        resolutionNote: "不存在",
        officialReceiptId: "erp:SalesInvoice/missing",
        resolvedBy: actor,
      }),
    ).rejects.toThrow("RECONCILIATION_RECORD_NOT_FOUND");
  });
});

describe("PostgresStopWriteAuditRepository Unit", () => {
  it("appends audit entry and persists tenant/clinic scope", async () => {
    const db = createMockDb([]);
    const auditRepo = new PostgresStopWriteAuditRepository(db);

    await auditRepo.append({
      tenantId: scope.tenantId,
      clinicId: scope.clinicId,
      action: "STOP_WRITE_LATCHED",
      actorId: actor.id,
      actorRole: actor.role,
      actorName: actor.name,
      occurredAt: new Date().toISOString(),
      correlationId: "corr-1",
      details: { reason: "test latch" },
    });

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO stop_write_audit_events"),
      expect.arrayContaining([
        scope.tenantId,
        scope.clinicId,
        "STOP_WRITE_LATCHED",
      ]),
    );
  });
});
