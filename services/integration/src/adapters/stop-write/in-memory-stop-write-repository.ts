import { randomUUID } from "node:crypto";
import {
  assertCanLatch,
  assertCanRelease,
  assertCanSignOff,
  assertCanTransitionToReadOnly,
  computeSummaryHash,
  StopWriteRuleError,
  type DiscrepancyResolutionInput,
  type PaperDocType,
  type PaperReconciliationDoctorSignOff,
  type PaperReconciliationRecord,
  type PaperReconciliationSummary,
  type StopWriteActor,
  type StopWriteLatchState,
} from "../../domain/stop-write-latch.js";
import type {
  StopWriteLatchRepository,
  StopWriteScope,
} from "../../ports/stop-write-latch-repository.js";
import type { StopWriteAuditRepository } from "../../ports/stop-write-audit-repository.js";

function scopeKey(scope: StopWriteScope): string {
  return `${scope.tenantId}::${scope.clinicId}`;
}

export class InMemoryStopWriteRepository implements StopWriteLatchRepository {
  private readonly states = new Map<string, StopWriteLatchState>();
  private readonly records = new Map<string, PaperReconciliationRecord[]>();
  private readonly signOffs = new Map<
    string,
    PaperReconciliationDoctorSignOff
  >();

  constructor(
    private readonly defaultMode:
      "ACTIVE" | "STOP_WRITE" | "READ_ONLY" = "ACTIVE",
    private readonly nowProvider: () => Date = () => new Date(),
  ) {}

  async withAuditedTransaction<T>(
    scope: StopWriteScope,
    audit: StopWriteAuditRepository,
    work: (
      repository: StopWriteLatchRepository,
      audit: StopWriteAuditRepository,
    ) => Promise<T>,
  ): Promise<T> {
    const key = scopeKey(scope);
    const state = structuredClone(this.states.get(key));
    const records = structuredClone(this.records.get(key));
    const signOff = structuredClone(this.signOffs.get(key));
    try {
      return await work(this, audit);
    } catch (error) {
      if (state) this.states.set(key, structuredClone(state));
      else this.states.delete(key);
      if (records) this.records.set(key, structuredClone(records));
      else this.records.delete(key);
      if (signOff) this.signOffs.set(key, structuredClone(signOff));
      else this.signOffs.delete(key);
      throw error;
    }
  }

  async getState(scope: StopWriteScope): Promise<StopWriteLatchState> {
    const key = scopeKey(scope);
    const existing = this.states.get(key);
    if (existing) {
      return { ...existing };
    }

    const defaultState: StopWriteLatchState = {
      tenantId: scope.tenantId,
      clinicId: scope.clinicId,
      mode: this.defaultMode,
      updatedAt: this.nowProvider().toISOString(),
    };
    this.states.set(key, defaultState);
    return { ...defaultState };
  }

  async latch(
    scope: StopWriteScope,
    actor: StopWriteActor,
    reason: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState> {
    const current = await this.getState(scope);
    assertCanLatch(current);

    const now = nowIso ?? this.nowProvider().toISOString();
    const key = scopeKey(scope);

    // Reset previous sign-off for new emergency/drill cycle
    this.signOffs.delete(key);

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
    this.states.set(key, updated);
    return { ...updated };
  }

  async transitionToReadOnly(
    scope: StopWriteScope,
    actor: StopWriteActor,
    note?: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState> {
    const current = await this.getState(scope);
    assertCanTransitionToReadOnly(current);

    const now = nowIso ?? this.nowProvider().toISOString();
    const key = scopeKey(scope);

    const updated: StopWriteLatchState = {
      ...current,
      mode: "READ_ONLY",
      transitionedToReadOnlyAt: now,
      transitionedToReadOnlyBy: { ...actor },
      updatedAt: now,
    };
    this.states.set(key, updated);
    return { ...updated };
  }

  async release(
    scope: StopWriteScope,
    actor: StopWriteActor,
    releaseNote: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState> {
    const current = await this.getState(scope);
    const key = scopeKey(scope);
    const signOff = this.signOffs.get(key) ?? null;
    const list = (this.records.get(key) ?? []).filter(
      (record) => record.cycleId === current.cycleId,
    );

    assertCanRelease(current, signOff, list);

    const now = nowIso ?? this.nowProvider().toISOString();
    const updated: StopWriteLatchState = {
      ...current,
      mode: "ACTIVE",
      releasedAt: now,
      releasedBy: { ...actor },
      releaseNote,
      updatedAt: now,
    };
    this.states.set(key, updated);
    return { ...updated };
  }

  async recordPaperReconciliation(
    entry: Omit<PaperReconciliationRecord, "id" | "createdAt">,
  ): Promise<PaperReconciliationRecord> {
    const state = await this.getState(entry);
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
        "当前停写周期缺失。",
        409,
      );
    }
    const key = scopeKey({
      tenantId: entry.tenantId,
      clinicId: entry.clinicId,
    });
    const list = this.records.get(key) ?? [];
    const now = this.nowProvider().toISOString();

    const created: PaperReconciliationRecord = {
      ...entry,
      id: randomUUID(),
      cycleId: state.cycleId,
      createdAt: now,
    };

    list.push(created);
    this.records.set(key, list);
    // Invalidate prior doctor sign-off when a new record is added
    this.signOffs.delete(key);
    return { ...created };
  }

  async resolveDiscrepancy(
    scope: StopWriteScope,
    input: DiscrepancyResolutionInput,
  ): Promise<PaperReconciliationRecord> {
    const state = await this.getState(scope);
    if (state.mode !== "READ_ONLY") {
      throw new StopWriteRuleError(
        "RECONCILIATION_READ_ONLY_REQUIRED",
        "仅能在恢复只读模式处置纸质对账差异。",
        409,
      );
    }
    const key = scopeKey(scope);
    const list = this.records.get(key) ?? [];
    const index = list.findIndex(
      (r) => r.id === input.recordId && r.cycleId === state.cycleId,
    );
    if (index === -1) {
      throw new StopWriteRuleError(
        "RECONCILIATION_RECORD_NOT_FOUND",
        "未找到指定对账记录",
        404,
      );
    }
    const record = list[index];
    if (!record) {
      throw new StopWriteRuleError(
        "RECONCILIATION_RECORD_NOT_FOUND",
        "未找到指定对账记录",
        404,
      );
    }
    if (record.status !== "DISCREPANCY_FLAGGED") {
      throw new StopWriteRuleError(
        "NOT_DISCREPANCY",
        "该记录当前状态不是差异（DISCREPANCY_FLAGGED），无需处置。",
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
    const updated: PaperReconciliationRecord = {
      ...record,
      status: "RESOLVED",
      dispositionAction: input.dispositionAction,
      resolutionNote: input.resolutionNote,
      officialReceiptId: input.officialReceiptId,
      correctionReferenceId: input.correctionReferenceId,
      adjudicationReason: input.adjudicationReason,
      resolvedBy: input.resolvedBy,
      resolvedAt: now,
    };
    list[index] = updated;
    this.records.set(key, list);
    // Invalidate prior doctor sign-off when a record is updated
    this.signOffs.delete(key);
    return { ...updated };
  }

  async listPaperReconciliationRecords(
    scope: StopWriteScope,
  ): Promise<readonly PaperReconciliationRecord[]> {
    const key = scopeKey(scope);
    const state = await this.getState(scope);
    const list = (this.records.get(key) ?? []).filter(
      (record) => record.cycleId === state.cycleId,
    );
    return list.map((r) => ({ ...r }));
  }

  async getReconciliationSummary(
    scope: StopWriteScope,
  ): Promise<PaperReconciliationSummary> {
    const key = scopeKey(scope);
    const state = await this.getState(scope);
    const list = (this.records.get(key) ?? []).filter(
      (record) => record.cycleId === state.cycleId,
    );
    const signOff = this.signOffs.get(key) ?? null;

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

    for (const r of list) {
      if (byDocType[r.paperDocType] !== undefined) {
        byDocType[r.paperDocType]++;
      }
      if (r.status === "MATCHED") matchedCount++;
      else if (r.status === "DISCREPANCY_FLAGGED") discrepancyCount++;
      else if (r.status === "RESOLVED") resolvedCount++;
    }

    const expectedHash =
      signOff !== null
        ? computeSummaryHash(
            scope,
            list,
            { id: signOff.signedDoctorId, name: signOff.signedDoctorName },
            signOff.signedAt,
            signOff.signOffNote,
          )
        : null;

    const canReleaseLatch =
      state.mode === "READ_ONLY" &&
      signOff !== null &&
      discrepancyCount === 0 &&
      list.every((record) => Boolean(record.officialReceiptId)) &&
      list.length > 0 &&
      signOff.summaryHash === expectedHash;

    return {
      tenantId: scope.tenantId,
      clinicId: scope.clinicId,
      mode: state.mode,
      totalRecords: list.length,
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
    const state = await this.getState(scope);
    const key = scopeKey(scope);
    const list = (this.records.get(key) ?? []).filter(
      (record) => record.cycleId === state.cycleId,
    );

    assertCanSignOff(state, list);

    const now = nowIso ?? this.nowProvider().toISOString();
    const summaryHash = computeSummaryHash(
      scope,
      list,
      doctor,
      now,
      signOffNote,
    );

    const signOff: PaperReconciliationDoctorSignOff = {
      signedDoctorId: doctor.id,
      signedDoctorName: doctor.name,
      signedAt: now,
      signOffNote,
      summaryHash,
    };

    this.signOffs.set(key, signOff);
    return this.getReconciliationSummary(scope);
  }
}
