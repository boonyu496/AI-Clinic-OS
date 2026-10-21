import {
  evaluateSelectedPlatformProductInstructionForAdoption,
  PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT,
  productPlatformUnavailableGate,
  projectPublicProductInstructionVersion,
  type PlatformProductInstructionVersionSnapshot,
  type PublicPlatformProductInstructionVersion,
} from "../../domain/clinic-platform-product-instruction-adoption.js";
import {
  applyAdoptionDecision,
  clinicPlatformSourceAdoptionOperationPayload,
  defaultPendingAdoption,
  evaluateSelectedPlatformSourceForAdoption,
  hashClinicPlatformSourceAdoptionPayload,
  isClinicPlatformCatalogSourceAdoptionKind,
  isPlatformProductInstructionAdoptionKind,
  projectPublicAdoption,
  type ClinicPlatformSourceAdoptionDecisionReceipt,
  type ClinicPlatformSourceAdoptionPlatformGate,
  type ClinicPlatformSourceAdoptionRecord,
} from "../../domain/clinic-platform-source-adoption.js";
import type { PlatformKnowledgeSourceVersion } from "../../domain/platform-knowledge-source.js";
import type {
  ClinicPlatformProductInstructionVersionListInput,
  ClinicPlatformProductInstructionVersionListResult,
  ClinicPlatformSourceAdoptionDecideInput,
  ClinicPlatformSourceAdoptionDecideResult,
  ClinicPlatformSourceAdoptionListInput,
  ClinicPlatformSourceAdoptionListResult,
  ClinicPlatformSourceAdoptionStore,
} from "../../ports/clinic-platform-source-adoption-store.js";

function keyOf(input: {
  tenantId: string;
  clinicId: string;
  catalogKind: string;
  sourceId: string;
  versionId: string;
  contentSha256: string;
}): string {
  return [
    input.tenantId,
    input.clinicId,
    input.catalogKind,
    input.sourceId,
    input.versionId,
    input.contentSha256,
  ].join("|");
}

interface StoredReceipt {
  actorId: string;
  payloadHash: string;
  decisionReceipt: ClinicPlatformSourceAdoptionDecisionReceipt;
}

export interface ClinicPlatformSourceAdoptionAuditEntry {
  action: string;
  tenantId: string;
  clinicId: string;
  catalogKind: string;
  sourceId: string;
  versionId: string;
  result: string;
  actorId: string;
  operationId: string | null;
}

/**
 * Test/construction only. Must not be production default assembly.
 */
export class InMemoryClinicPlatformSourceAdoptionStore implements ClinicPlatformSourceAdoptionStore {
  private readonly rows = new Map<string, ClinicPlatformSourceAdoptionRecord>();
  private readonly receipts = new Map<string, StoredReceipt>();
  private readonly opChains = new Map<string, Promise<unknown>>();
  readonly auditLog: ClinicPlatformSourceAdoptionAuditEntry[] = [];
  private platformRecords: PlatformKnowledgeSourceVersion[] = [];
  private productSnapshots: PlatformProductInstructionVersionSnapshot[] = [];
  private productPlatformUnavailable = false;
  private auditFail = false;
  private commitUnknown = false;
  holdFirstCriticalSection: Promise<void> | null = null;

  seedPlatformSources(
    records: readonly PlatformKnowledgeSourceVersion[],
  ): void {
    this.platformRecords = [...records];
  }

  seedProductInstructionVersions(
    snapshots: readonly PlatformProductInstructionVersionSnapshot[],
  ): void {
    this.productSnapshots = [...snapshots];
  }

  setProductPlatformUnavailable(unavailable: boolean): void {
    this.productPlatformUnavailable = unavailable;
  }

  setAuditFailure(fail: boolean): void {
    this.auditFail = fail;
  }

  setCommitUnknown(fail: boolean): void {
    this.commitUnknown = fail;
  }

  private receiptKey(tenantId: string, clinicId: string, operationId: string) {
    return `${tenantId}|${clinicId}|${operationId}|DECIDE`;
  }

  private async serialize<T>(
    scopeKey: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const previous = this.opChains.get(scopeKey) ?? Promise.resolve();
    const chained = previous.then(async () => {
      if (this.holdFirstCriticalSection) {
        await this.holdFirstCriticalSection;
      }
      return await work();
    });
    this.opChains.set(
      scopeKey,
      chained.then(
        () => undefined,
        () => undefined,
      ),
    );
    return chained;
  }

  private appendAudit(entry: ClinicPlatformSourceAdoptionAuditEntry): void {
    if (this.auditFail) {
      throw new Error("AUDIT_WRITE_FAILED");
    }
    this.auditLog.push(entry);
  }

  private resolveGate(input: {
    catalogKind: string;
    sourceId: string;
    versionId: string;
    contentSha256: string;
    now: Date;
  }): ClinicPlatformSourceAdoptionPlatformGate {
    if (isPlatformProductInstructionAdoptionKind(input.catalogKind)) {
      if (this.productPlatformUnavailable) {
        return productPlatformUnavailableGate();
      }
      const snapshot =
        this.productSnapshots.find(
          (item) => item.versionId === input.versionId,
        ) ?? null;
      return evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: input.sourceId,
        versionId: input.versionId,
        contentSha256: input.contentSha256,
        snapshot,
        now: input.now,
      });
    }
    if (!isClinicPlatformCatalogSourceAdoptionKind(input.catalogKind)) {
      return productPlatformUnavailableGate();
    }
    return evaluateSelectedPlatformSourceForAdoption({
      catalogKind: input.catalogKind,
      sourceId: input.sourceId,
      versionId: input.versionId,
      contentSha256: input.contentSha256,
      records: this.platformRecords,
      now: input.now,
    });
  }

  async listAdoptions(
    input: ClinicPlatformSourceAdoptionListInput,
  ): Promise<ClinicPlatformSourceAdoptionListResult> {
    const now = input.now ?? new Date();
    const adoptions = [...this.rows.values()]
      .filter(
        (row) =>
          row.tenantId === input.tenantId &&
          row.clinicId === input.clinicId &&
          (!input.catalogKind || row.catalogKind === input.catalogKind),
      )
      .map((record) => {
        const gate = this.resolveGate({
          catalogKind: record.catalogKind,
          sourceId: record.sourceId,
          versionId: record.versionId,
          contentSha256: record.contentSha256,
          now,
        });
        this.appendAudit({
          action: "READ",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          catalogKind: record.catalogKind,
          sourceId: record.sourceId,
          versionId: record.versionId,
          result: "OK",
          actorId: input.actorId,
          operationId: null,
        });
        return projectPublicAdoption({ record, platformGate: gate });
      });
    if (adoptions.length === 0) {
      this.appendAudit({
        action: "READ_LIST",
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        catalogKind: input.catalogKind ?? "PLATFORM_PHARMACOPOEIA",
        sourceId: "",
        versionId: "",
        result: "EMPTY",
        actorId: input.actorId,
        operationId: null,
      });
    }
    return { ok: true, adoptions };
  }

  async listProductInstructionVersions(
    input: ClinicPlatformProductInstructionVersionListInput,
  ): Promise<ClinicPlatformProductInstructionVersionListResult> {
    const now = input.now ?? new Date();
    if (this.productPlatformUnavailable) {
      return {
        ok: false,
        code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
        message: "平台产品说明书闸门暂不可用。",
      };
    }
    let snapshots = this.productSnapshots.filter((item) =>
      input.referenceId ? item.referenceId === input.referenceId : true,
    );
    snapshots = [...snapshots].sort((a, b) => {
      const byRef = a.referenceId.localeCompare(b.referenceId);
      return byRef !== 0 ? byRef : a.versionId.localeCompare(b.versionId);
    });
    if (snapshots.length > PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT) {
      return {
        ok: false,
        code: "PLATFORM_PRODUCT_INSTRUCTION_CATALOG_UNAVAILABLE",
        message:
          "产品说明书版本目录范围过大，请按 referenceId 缩小查询；系统不会静默截断。",
      };
    }
    const versions: PublicPlatformProductInstructionVersion[] = snapshots.map(
      (snapshot) => {
        const gate = evaluateSelectedPlatformProductInstructionForAdoption({
          sourceId: snapshot.referenceId,
          versionId: snapshot.versionId,
          contentSha256: snapshot.contentSha256,
          snapshot,
          now,
        });
        return projectPublicProductInstructionVersion({
          snapshot,
          platformGate: gate,
        });
      },
    );
    this.appendAudit({
      action: "READ_PRODUCT_VERSIONS",
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
      sourceId: input.referenceId ?? "",
      versionId: "",
      result: versions.length === 0 ? "EMPTY" : "OK",
      actorId: input.actorId,
      operationId: null,
    });
    return { ok: true, versions };
  }

  async decide(
    input: ClinicPlatformSourceAdoptionDecideInput,
  ): Promise<ClinicPlatformSourceAdoptionDecideResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const payload = clinicPlatformSourceAdoptionOperationPayload({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      catalogKind: input.catalogKind,
      sourceId: input.sourceId,
      versionId: input.versionId,
      contentSha256: input.contentSha256,
      decision: input.decision,
      expectedStatus: input.expectedStatus,
      expectedRevision: input.expectedRevision,
      applicability: input.applicability,
      decisionNote: input.decisionNote,
    });
    const payloadHash = hashClinicPlatformSourceAdoptionPayload(payload);
    const scope = this.receiptKey(
      input.tenantId,
      input.clinicId,
      input.operationId,
    );
    const rowScope = `row|${keyOf(input)}`;

    return this.serialize(rowScope, async () => {
      if (this.commitUnknown) {
        return {
          ok: false as const,
          code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
          message: "纳入决策提交结果未知，请勿盲目重试写操作。",
        };
      }

      const existingReceipt = this.receipts.get(scope);
      if (existingReceipt) {
        if (
          existingReceipt.actorId !== input.actorId ||
          existingReceipt.payloadHash !== payloadHash
        ) {
          return {
            ok: false as const,
            code: "PLATFORM_SOURCE_ADOPTION_OPERATION_CONFLICT",
            message: "同一操作号已用于不同决策内容或操作者。",
          };
        }
        const rowKey = keyOf(input);
        const current =
          this.rows.get(rowKey) ??
          defaultPendingAdoption({
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            catalogKind: input.catalogKind,
            sourceId: input.sourceId,
            versionId: input.versionId,
            contentSha256: input.contentSha256,
          });
        const gate = this.resolveGate({
          catalogKind: input.catalogKind,
          sourceId: input.sourceId,
          versionId: input.versionId,
          contentSha256: input.contentSha256,
          now,
        });
        this.appendAudit({
          action: "DECIDE_REPLAYED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          catalogKind: input.catalogKind,
          sourceId: input.sourceId,
          versionId: input.versionId,
          result: "REPLAYED",
          actorId: input.actorId,
          operationId: input.operationId,
        });
        return {
          ok: true as const,
          replayed: true,
          decisionReceipt: existingReceipt.decisionReceipt,
          currentDecision: projectPublicAdoption({
            record: current,
            platformGate: gate,
          }),
        };
      }

      const rowKey = keyOf(input);
      const existing = this.rows.get(rowKey) ?? null;
      const current =
        existing ??
        defaultPendingAdoption({
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          catalogKind: input.catalogKind,
          sourceId: input.sourceId,
          versionId: input.versionId,
          contentSha256: input.contentSha256,
        });

      if (
        input.decision === "ADOPT" &&
        isPlatformProductInstructionAdoptionKind(input.catalogKind) &&
        this.productPlatformUnavailable
      ) {
        return {
          ok: false as const,
          code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
          message: "平台产品说明书不可用，无法核验 ADOPT。",
        };
      }

      const gate = this.resolveGate({
        catalogKind: input.catalogKind,
        sourceId: input.sourceId,
        versionId: input.versionId,
        contentSha256: input.contentSha256,
        now,
      });

      const applied = applyAdoptionDecision({
        current,
        decision: input.decision,
        expectedStatus: input.expectedStatus,
        expectedRevision: input.expectedRevision,
        applicability: input.applicability,
        decisionNote: input.decisionNote,
        platformGate: gate,
        practitionerReference: input.practitionerReference,
        actorId: input.actorId,
        decidedAt: nowIso,
        correlationId: input.correlationId,
      });
      if (!applied.ok) return applied;

      // Snapshot for rollback on audit failure.
      const previous = existing ? { ...existing } : null;
      this.rows.set(rowKey, applied.next);
      const decisionReceipt: ClinicPlatformSourceAdoptionDecisionReceipt = {
        operationId: input.operationId,
        ...applied.receipt,
      };
      this.receipts.set(scope, {
        actorId: input.actorId,
        payloadHash,
        decisionReceipt,
      });

      try {
        this.appendAudit({
          action: "DECIDE",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          catalogKind: input.catalogKind,
          sourceId: input.sourceId,
          versionId: input.versionId,
          result: "OK",
          actorId: input.actorId,
          operationId: input.operationId,
        });
      } catch (error) {
        if (previous) this.rows.set(rowKey, previous);
        else this.rows.delete(rowKey);
        this.receipts.delete(scope);
        throw error;
      }

      return {
        ok: true as const,
        replayed: false,
        decisionReceipt,
        currentDecision: projectPublicAdoption({
          record: applied.next,
          platformGate: gate,
        }),
      };
    });
  }
}
