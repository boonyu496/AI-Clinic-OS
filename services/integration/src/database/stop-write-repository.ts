import { randomUUID } from "node:crypto";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import type {
  StopWriteLatchRepository,
  StopWriteScope,
} from "../ports/stop-write-latch-repository.js";
import type {
  StopWriteAuditEntry,
  StopWriteAuditRepository,
} from "../ports/stop-write-audit-repository.js";
import {
  assertCanLatch,
  assertCanRelease,
  assertCanSignOff,
  assertCanTransitionToReadOnly,
  computeSummaryHash,
  StopWriteRuleError,
  type DiscrepancyDispositionAction,
  type DiscrepancyResolutionInput,
  type PaperBusinessDetails,
  type PaperDocType,
  type PaperReconciliationDoctorSignOff,
  type PaperReconciliationRecord,
  type PaperReconciliationSummary,
  type ReconciliationEntryStatus,
  type StopWriteActor,
  type StopWriteLatchState,
} from "../domain/stop-write-latch.js";

interface LatchRow {
  tenant_id: string;
  clinic_id: string;
  cycle_id: string | null;
  mode: string;
  latched_at: Date | string | null;
  latched_by: unknown | null;
  reason: string | null;
  transitioned_to_read_only_at: Date | string | null;
  transitioned_to_read_only_by: unknown | null;
  released_at: Date | string | null;
  released_by: unknown | null;
  release_note: string | null;
  updated_at: Date | string;
}

interface PaperRecordRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  cycle_id: string | null;
  paper_doc_type: string;
  paper_serial_no: string;
  electronic_reference_id: string;
  patient_identifier: string;
  status: string;
  discrepancy_note: string | null;
  reconciled_by: unknown;
  reconciled_at: Date | string;
  disposition_action: string | null;
  resolution_note: string | null;
  official_receipt_id: string | null;
  business_details: unknown | null;
  correction_reference_id: string | null;
  adjudication_reason: string | null;
  resolved_by: unknown | null;
  resolved_at: Date | string | null;
  created_at: Date | string;
}

interface SignOffRow {
  tenant_id: string;
  clinic_id: string;
  signed_doctor_id: string;
  signed_doctor_name: string;
  signed_at: Date | string;
  sign_off_note: string;
  summary_hash: string;
  record_count: number;
  created_at: Date | string;
}

interface AuditRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  action: string;
  actor_id: string;
  actor_role: string;
  actor_name: string | null;
  correlation_id: string | null;
  details: unknown | null;
  occurred_at: Date | string;
  created_at: Date | string;
}

function toIsoString(
  date: Date | string | null | undefined,
): string | undefined {
  if (!date) return undefined;
  if (date instanceof Date) return date.toISOString();
  return new Date(date).toISOString();
}

function parseJsonField<T>(val: unknown): T | undefined {
  if (!val) return undefined;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return undefined;
    }
  }
  return val as T;
}

export class PostgresStopWriteRepository implements StopWriteLatchRepository {
  constructor(
    private readonly database: SqlExecutor | TransactionalSqlExecutor,
    private readonly nowProvider: () => Date = () => new Date(),
    private readonly transactionBound = false,
  ) {}

  async withAuditedTransaction<T>(
    scope: StopWriteScope,
    _audit: StopWriteAuditRepository,
    work: (
      repository: StopWriteLatchRepository,
      audit: StopWriteAuditRepository,
    ) => Promise<T>,
  ): Promise<T> {
    if (this.transactionBound || !("transaction" in this.database)) {
      throw new Error("STOP_WRITE_TRANSACTION_UNCONFIGURED");
    }
    return this.database.transaction(async (tx) => {
      // A row must exist before FOR UPDATE can serialize this clinic's first latch.
      await tx.query(
        `INSERT INTO stop_write_latch (tenant_id, clinic_id, mode)
         VALUES ($1, $2, 'ACTIVE') ON CONFLICT (tenant_id, clinic_id) DO NOTHING`,
        [scope.tenantId, scope.clinicId],
      );
      await this.getStateWith(tx, scope, true);
      const scoped = new PostgresStopWriteRepository(
        tx,
        this.nowProvider,
        true,
      );
      return work(scoped, new PostgresStopWriteAuditRepository(tx));
    });
  }

  private async withTransaction<T>(
    work: (executor: SqlExecutor) => Promise<T>,
  ): Promise<T> {
    if (this.transactionBound) return work(this.database);
    if (
      "transaction" in this.database &&
      typeof (this.database as TransactionalSqlExecutor).transaction ===
        "function"
    ) {
      return (this.database as TransactionalSqlExecutor).transaction(work);
    }
    throw new Error("STOP_WRITE_TRANSACTION_UNCONFIGURED");
  }

  async getState(scope: StopWriteScope): Promise<StopWriteLatchState> {
    return this.getStateWith(this.database, scope);
  }

  private async getStateWith(
    executor: SqlExecutor,
    scope: StopWriteScope,
    forUpdate: boolean = false,
  ): Promise<StopWriteLatchState> {
    const lockClause = forUpdate ? " FOR UPDATE" : "";
    const res = await executor.query<LatchRow>(
      `SELECT tenant_id, clinic_id, cycle_id, mode, latched_at, latched_by, reason,
              transitioned_to_read_only_at, transitioned_to_read_only_by,
              released_at, released_by, release_note, updated_at
       FROM stop_write_latch
       WHERE tenant_id = $1 AND clinic_id = $2${lockClause}`,
      [scope.tenantId, scope.clinicId],
    );

    const row = res.rows[0];
    if (!row) {
      return {
        tenantId: scope.tenantId,
        clinicId: scope.clinicId,
        mode: "ACTIVE",
        updatedAt: this.nowProvider().toISOString(),
      };
    }

    return {
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      cycleId: row.cycle_id ?? undefined,
      mode: row.mode as StopWriteLatchState["mode"],
      latchedAt: toIsoString(row.latched_at),
      latchedBy: parseJsonField<StopWriteActor>(row.latched_by),
      reason: row.reason ?? undefined,
      transitionedToReadOnlyAt: toIsoString(row.transitioned_to_read_only_at),
      transitionedToReadOnlyBy: parseJsonField<StopWriteActor>(
        row.transitioned_to_read_only_by,
      ),
      releasedAt: toIsoString(row.released_at),
      releasedBy: parseJsonField<StopWriteActor>(row.released_by),
      releaseNote: row.release_note ?? undefined,
      updatedAt:
        toIsoString(row.updated_at) ?? this.nowProvider().toISOString(),
    };
  }

  private async saveStateWith(
    executor: SqlExecutor,
    scope: StopWriteScope,
    state: StopWriteLatchState,
  ): Promise<void> {
    await executor.query(
      `INSERT INTO stop_write_latch (
         tenant_id, clinic_id, cycle_id, mode, latched_at, latched_by, reason,
         transitioned_to_read_only_at, transitioned_to_read_only_by,
         released_at, released_by, release_note, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (tenant_id, clinic_id) DO UPDATE SET
         cycle_id = EXCLUDED.cycle_id,
         mode = EXCLUDED.mode,
         latched_at = EXCLUDED.latched_at,
         latched_by = EXCLUDED.latched_by,
         reason = EXCLUDED.reason,
         transitioned_to_read_only_at = EXCLUDED.transitioned_to_read_only_at,
         transitioned_to_read_only_by = EXCLUDED.transitioned_to_read_only_by,
         released_at = EXCLUDED.released_at,
         released_by = EXCLUDED.released_by,
         release_note = EXCLUDED.release_note,
         updated_at = EXCLUDED.updated_at`,
      [
        scope.tenantId,
        scope.clinicId,
        state.cycleId ?? null,
        state.mode,
        state.latchedAt ?? null,
        state.latchedBy ? JSON.stringify(state.latchedBy) : null,
        state.reason ?? null,
        state.transitionedToReadOnlyAt ?? null,
        state.transitionedToReadOnlyBy
          ? JSON.stringify(state.transitionedToReadOnlyBy)
          : null,
        state.releasedAt ?? null,
        state.releasedBy ? JSON.stringify(state.releasedBy) : null,
        state.releaseNote ?? null,
        state.updatedAt,
      ],
    );
  }

  async latch(
    scope: StopWriteScope,
    actor: StopWriteActor,
    reason: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState> {
    return this.withTransaction(async (tx) => {
      const current = await this.getStateWith(tx, scope, true);
      assertCanLatch(current);

      const now = nowIso ?? this.nowProvider().toISOString();
      const updated: StopWriteLatchState = {
        tenantId: scope.tenantId,
        clinicId: scope.clinicId,
        cycleId: randomUUID(),
        mode: "STOP_WRITE",
        latchedAt: now,
        latchedBy: { ...actor },
        reason,
        updatedAt: now,
      };

      await this.saveStateWith(tx, scope, updated);
      await tx.query(
        `DELETE FROM paper_reconciliation_signoffs WHERE tenant_id = $1 AND clinic_id = $2`,
        [scope.tenantId, scope.clinicId],
      );
      return updated;
    });
  }

  async transitionToReadOnly(
    scope: StopWriteScope,
    actor: StopWriteActor,
    _note?: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState> {
    return this.withTransaction(async (tx) => {
      const current = await this.getStateWith(tx, scope, true);
      assertCanTransitionToReadOnly(current);

      const now = nowIso ?? this.nowProvider().toISOString();
      const updated: StopWriteLatchState = {
        ...current,
        mode: "READ_ONLY",
        transitionedToReadOnlyAt: now,
        transitionedToReadOnlyBy: { ...actor },
        updatedAt: now,
      };

      await this.saveStateWith(tx, scope, updated);
      return updated;
    });
  }

  async release(
    scope: StopWriteScope,
    actor: StopWriteActor,
    releaseNote: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState> {
    return this.withTransaction(async (tx) => {
      const current = await this.getStateWith(tx, scope, true);
      const signOff = await this.getSignOffWith(tx, scope);
      const records = current.cycleId
        ? await this.listPaperReconciliationRecordsWith(
            tx,
            scope,
            current.cycleId,
          )
        : [];

      assertCanRelease(current, signOff, records);

      const now = nowIso ?? this.nowProvider().toISOString();
      const updated: StopWriteLatchState = {
        ...current,
        mode: "ACTIVE",
        releasedAt: now,
        releasedBy: { ...actor },
        releaseNote,
        updatedAt: now,
      };

      await this.saveStateWith(tx, scope, updated);
      return updated;
    });
  }

  async recordPaperReconciliation(
    entry: Omit<PaperReconciliationRecord, "id" | "createdAt">,
  ): Promise<PaperReconciliationRecord> {
    const id = randomUUID();
    const now = this.nowProvider().toISOString();

    return this.withTransaction(async (tx) => {
      const state = await this.getStateWith(tx, entry, true);
      if (state.mode !== "READ_ONLY") {
        throw new StopWriteRuleError(
          "RECONCILIATION_READ_ONLY_REQUIRED",
          "仅能在恢复只读模式录入纸质对账记录。",
          409,
        );
      }
      if (!state.cycleId) {
        throw new StopWriteRuleError(
          "RECONCILIATION_CYCLE_REQUIRED",
          "当前停写周期缺失，必须重新建立受控周期后才能登记。",
          409,
        );
      }
      await tx.query(
        `INSERT INTO paper_reconciliation_records (
           id, tenant_id, clinic_id, cycle_id, paper_doc_type, paper_serial_no,
           electronic_reference_id, patient_identifier, business_details, status, discrepancy_note,
           reconciled_by, reconciled_at, disposition_action, resolution_note,
           official_receipt_id, correction_reference_id, adjudication_reason,
           resolved_by, resolved_at, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
        [
          id,
          entry.tenantId,
          entry.clinicId,
          state.cycleId,
          entry.paperDocType,
          entry.paperSerialNo,
          entry.electronicReferenceId,
          entry.patientIdentifier,
          entry.businessDetails ? JSON.stringify(entry.businessDetails) : null,
          entry.status,
          entry.discrepancyNote ?? null,
          JSON.stringify(entry.reconciledBy),
          entry.reconciledAt,
          entry.dispositionAction ?? null,
          entry.resolutionNote ?? null,
          entry.officialReceiptId ?? null,
          entry.correctionReferenceId ?? null,
          entry.adjudicationReason ?? null,
          entry.resolvedBy ? JSON.stringify(entry.resolvedBy) : null,
          entry.resolvedAt ?? null,
          now,
        ],
      );

      // Invalidate prior sign-off when a new record is added
      await tx.query(
        `DELETE FROM paper_reconciliation_signoffs WHERE tenant_id = $1 AND clinic_id = $2`,
        [entry.tenantId, entry.clinicId],
      );

      return {
        ...entry,
        id,
        cycleId: state.cycleId,
        createdAt: now,
      };
    });
  }

  async resolveDiscrepancy(
    scope: StopWriteScope,
    input: DiscrepancyResolutionInput,
  ): Promise<PaperReconciliationRecord> {
    return this.withTransaction(async (tx) => {
      const state = await this.getStateWith(tx, scope, true);
      if (state.mode !== "READ_ONLY") {
        throw new StopWriteRuleError(
          "RECONCILIATION_READ_ONLY_REQUIRED",
          "仅能在恢复只读模式处置纸质对账差异。",
          409,
        );
      }
      const res = await tx.query<PaperRecordRow>(
        `SELECT id, tenant_id, clinic_id, cycle_id, paper_doc_type, paper_serial_no,
                electronic_reference_id, patient_identifier, status, discrepancy_note,
                reconciled_by, reconciled_at, disposition_action, resolution_note,
                official_receipt_id,
                resolved_by, resolved_at, created_at
         FROM paper_reconciliation_records
         WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3 AND cycle_id = $4
         FOR UPDATE`,
        [input.recordId, scope.tenantId, scope.clinicId, state.cycleId],
      );

      const row = res.rows[0];
      if (!row) {
        throw new Error(`RECONCILIATION_RECORD_NOT_FOUND: ${input.recordId}`);
      }
      if (row.status !== "DISCREPANCY_FLAGGED") {
        throw new StopWriteRuleError(
          "NOT_DISCREPANCY",
          "仅能处置仍未解决的差异。",
          409,
        );
      }
      if (!input.officialReceiptId.trim()) {
        throw new StopWriteRuleError(
          "OFFICIAL_RECEIPT_REQUIRED",
          "差异处置必须关联可核对的正式回执。",
          422,
        );
      }

      const now = this.nowProvider().toISOString();
      await tx.query(
        `UPDATE paper_reconciliation_records
         SET status = 'RESOLVED',
             disposition_action = $1,
             resolution_note = $2,
             official_receipt_id = $3,
             resolved_by = $4,
             resolved_at = $5,
             correction_reference_id = $6,
             adjudication_reason = $7
         WHERE id = $8 AND tenant_id = $9 AND clinic_id = $10
           AND status = 'DISCREPANCY_FLAGGED'`,
        [
          input.dispositionAction,
          input.resolutionNote,
          input.officialReceiptId,
          JSON.stringify(input.resolvedBy),
          now,
          input.correctionReferenceId ?? null,
          input.adjudicationReason ?? null,
          input.recordId,
          scope.tenantId,
          scope.clinicId,
        ],
      );

      // Invalidate prior sign-off when a record is resolved
      await tx.query(
        `DELETE FROM paper_reconciliation_signoffs WHERE tenant_id = $1 AND clinic_id = $2`,
        [scope.tenantId, scope.clinicId],
      );

      return {
        id: row.id,
        tenantId: row.tenant_id,
        clinicId: row.clinic_id,
        cycleId: row.cycle_id ?? undefined,
        paperDocType: row.paper_doc_type as PaperDocType,
        paperSerialNo: row.paper_serial_no,
        electronicReferenceId: row.electronic_reference_id,
        patientIdentifier: row.patient_identifier,
        businessDetails: parseJsonField<PaperBusinessDetails>(
          row.business_details,
        ),
        status: "RESOLVED",
        discrepancyNote: row.discrepancy_note ?? undefined,
        reconciledBy: parseJsonField<StopWriteActor>(row.reconciled_by)!,
        reconciledAt: toIsoString(row.reconciled_at)!,
        dispositionAction: input.dispositionAction,
        resolutionNote: input.resolutionNote,
        officialReceiptId: input.officialReceiptId,
        correctionReferenceId: input.correctionReferenceId,
        adjudicationReason: input.adjudicationReason,
        resolvedBy: input.resolvedBy,
        resolvedAt: now,
        createdAt: toIsoString(row.created_at)!,
      };
    });
  }

  async listPaperReconciliationRecords(
    scope: StopWriteScope,
  ): Promise<readonly PaperReconciliationRecord[]> {
    const state = await this.getState(scope);
    return state.cycleId
      ? this.listPaperReconciliationRecordsWith(
          this.database,
          scope,
          state.cycleId,
        )
      : [];
  }

  private async listPaperReconciliationRecordsWith(
    executor: SqlExecutor,
    scope: StopWriteScope,
    cycleId: string,
  ): Promise<readonly PaperReconciliationRecord[]> {
    const res = await executor.query<PaperRecordRow>(
      `SELECT id, tenant_id, clinic_id, cycle_id, paper_doc_type, paper_serial_no,
              electronic_reference_id, patient_identifier, business_details, status, discrepancy_note,
              reconciled_by, reconciled_at, disposition_action, resolution_note,
              official_receipt_id, correction_reference_id, adjudication_reason,
              resolved_by, resolved_at, created_at
       FROM paper_reconciliation_records
        WHERE tenant_id = $1 AND clinic_id = $2 AND cycle_id = $3
        ORDER BY created_at ASC`,
      [scope.tenantId, scope.clinicId, cycleId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      clinicId: r.clinic_id,
      cycleId: r.cycle_id ?? undefined,
      paperDocType: r.paper_doc_type as PaperDocType,
      paperSerialNo: r.paper_serial_no,
      electronicReferenceId: r.electronic_reference_id,
      patientIdentifier: r.patient_identifier,
      businessDetails: parseJsonField<PaperBusinessDetails>(r.business_details),
      status: r.status as ReconciliationEntryStatus,
      discrepancyNote: r.discrepancy_note ?? undefined,
      reconciledBy: parseJsonField<StopWriteActor>(r.reconciled_by)!,
      reconciledAt: toIsoString(r.reconciled_at)!,
      dispositionAction:
        (r.disposition_action as DiscrepancyDispositionAction) ?? undefined,
      resolutionNote: r.resolution_note ?? undefined,
      officialReceiptId: r.official_receipt_id ?? undefined,
      correctionReferenceId: r.correction_reference_id ?? undefined,
      adjudicationReason: r.adjudication_reason ?? undefined,
      resolvedBy: parseJsonField<StopWriteActor>(r.resolved_by),
      resolvedAt: toIsoString(r.resolved_at),
      createdAt: toIsoString(r.created_at)!,
    }));
  }

  private async getSignOff(
    scope: StopWriteScope,
  ): Promise<PaperReconciliationDoctorSignOff | null> {
    return this.getSignOffWith(this.database, scope);
  }

  private async getSignOffWith(
    executor: SqlExecutor,
    scope: StopWriteScope,
  ): Promise<PaperReconciliationDoctorSignOff | null> {
    const res = await executor.query<SignOffRow>(
      `SELECT tenant_id, clinic_id, signed_doctor_id, signed_doctor_name,
              signed_at, sign_off_note, summary_hash, record_count, created_at
       FROM paper_reconciliation_signoffs
       WHERE tenant_id = $1 AND clinic_id = $2`,
      [scope.tenantId, scope.clinicId],
    );

    const row = res.rows[0];
    if (!row) return null;

    return {
      signedDoctorId: row.signed_doctor_id,
      signedDoctorName: row.signed_doctor_name,
      signedAt: toIsoString(row.signed_at)!,
      signOffNote: row.sign_off_note,
      summaryHash: row.summary_hash,
    };
  }

  async getReconciliationSummary(
    scope: StopWriteScope,
  ): Promise<PaperReconciliationSummary> {
    return this.getReconciliationSummaryWith(this.database, scope);
  }

  private async getReconciliationSummaryWith(
    executor: SqlExecutor,
    scope: StopWriteScope,
  ): Promise<PaperReconciliationSummary> {
    const state = await this.getStateWith(executor, scope);
    const records = state.cycleId
      ? await this.listPaperReconciliationRecordsWith(
          executor,
          scope,
          state.cycleId,
        )
      : [];
    const signOff = await this.getSignOffWith(executor, scope);

    const byDocType: Record<PaperDocType, number> = {
      "PAPER-VISIT": 0,
      "PAPER-RX": 0,
      "PAPER-CHARGE": 0,
      "PAPER-DISPENSE": 0,
      "PAPER-RECONCILE": 0,
    };

    let matchedCount = 0;
    let discrepancyCount = 0;
    let resolvedCount = 0;

    for (const r of records) {
      if (byDocType[r.paperDocType] !== undefined) {
        byDocType[r.paperDocType]++;
      }
      if (r.status === "MATCHED") matchedCount++;
      else if (r.status === "DISCREPANCY_FLAGGED") discrepancyCount++;
      else if (r.status === "RESOLVED") resolvedCount++;
    }

    const expectedHash = signOff
      ? computeSummaryHash(
          scope,
          records,
          { id: signOff.signedDoctorId, name: signOff.signedDoctorName },
          signOff.signedAt,
          signOff.signOffNote,
        )
      : null;

    const summaryHashMatches =
      signOff !== null && signOff.summaryHash === expectedHash;

    const canReleaseLatch =
      state.mode === "READ_ONLY" &&
      signOff !== null &&
      summaryHashMatches &&
      discrepancyCount === 0 &&
      records.every((record) => Boolean(record.officialReceiptId)) &&
      records.length > 0;

    return {
      tenantId: scope.tenantId,
      clinicId: scope.clinicId,
      mode: state.mode,
      totalRecords: records.length,
      byDocType,
      matchedCount,
      discrepancyCount,
      resolvedCount,
      signOff,
      canReleaseLatch,
    };
  }

  async signOffReconciliation(
    scope: StopWriteScope,
    doctor: { id: string; name: string },
    signOffNote: string,
    nowIso?: string,
  ): Promise<PaperReconciliationSummary> {
    return this.withTransaction(async (tx) => {
      const state = await this.getStateWith(tx, scope, false);
      const records = state.cycleId
        ? await this.listPaperReconciliationRecordsWith(
            tx,
            scope,
            state.cycleId,
          )
        : [];

      assertCanSignOff(state, records);

      const now = nowIso ?? this.nowProvider().toISOString();
      const summaryHash = computeSummaryHash(
        scope,
        records,
        doctor,
        now,
        signOffNote,
      );

      await tx.query(
        `INSERT INTO paper_reconciliation_signoffs (
           tenant_id, clinic_id, signed_doctor_id, signed_doctor_name,
           signed_at, sign_off_note, summary_hash, record_count, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (tenant_id, clinic_id) DO UPDATE SET
           signed_doctor_id = EXCLUDED.signed_doctor_id,
           signed_doctor_name = EXCLUDED.signed_doctor_name,
           signed_at = EXCLUDED.signed_at,
           sign_off_note = EXCLUDED.sign_off_note,
           summary_hash = EXCLUDED.summary_hash,
           record_count = EXCLUDED.record_count,
           created_at = EXCLUDED.created_at`,
        [
          scope.tenantId,
          scope.clinicId,
          doctor.id,
          doctor.name,
          now,
          signOffNote,
          summaryHash,
          records.length,
          now,
        ],
      );

      return this.getReconciliationSummaryWith(tx, scope);
    });
  }
}

export class PostgresStopWriteAuditRepository implements StopWriteAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async append(entry: StopWriteAuditEntry): Promise<void> {
    const id = randomUUID();
    await this.database.query(
      `INSERT INTO stop_write_audit_events (
         id, tenant_id, clinic_id, action, actor_id, actor_role, actor_name,
         correlation_id, details, occurred_at, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)`,
      [
        id,
        entry.tenantId,
        entry.clinicId,
        entry.action,
        entry.actorId,
        entry.actorRole,
        entry.actorName ?? null,
        entry.correlationId ?? null,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.occurredAt,
      ],
    );
  }

  async list(
    scope: StopWriteScope,
    limit: number = 50,
  ): Promise<readonly StopWriteAuditEntry[]> {
    const res = await this.database.query<AuditRow>(
      `SELECT id, tenant_id, clinic_id, action, actor_id, actor_role, actor_name,
              correlation_id, details, occurred_at, created_at
       FROM stop_write_audit_events
       WHERE tenant_id = $1 AND clinic_id = $2
       ORDER BY occurred_at DESC
       LIMIT $3`,
      [scope.tenantId, scope.clinicId, limit],
    );

    return res.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      clinicId: r.clinic_id,
      action: r.action as StopWriteAuditEntry["action"],
      actorId: r.actor_id,
      actorRole: r.actor_role,
      actorName: r.actor_name ?? "",
      correlationId: r.correlation_id ?? "",
      details: parseJsonField<Record<string, unknown>>(r.details),
      occurredAt: toIsoString(r.occurred_at)!,
      createdAt: toIsoString(r.created_at)!,
    }));
  }
}
