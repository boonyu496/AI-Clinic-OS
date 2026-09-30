import type {
  PaperReconciliationRecord,
  PaperReconciliationSummary,
  DiscrepancyResolutionInput,
  PaperBusinessDetails,
  PaperDocType,
  StopWriteActor,
  StopWriteLatchState,
} from "../domain/stop-write-latch.js";
import type { StopWriteAuditRepository } from "./stop-write-audit-repository.js";

export interface StopWriteScope {
  tenantId: string;
  clinicId: string;
}

export interface StopWriteLatchRepository {
  withAuditedTransaction<T>(
    scope: StopWriteScope,
    audit: StopWriteAuditRepository,
    work: (
      repository: StopWriteLatchRepository,
      audit: StopWriteAuditRepository,
    ) => Promise<T>,
  ): Promise<T>;
  getState(scope: StopWriteScope): Promise<StopWriteLatchState>;

  latch(
    scope: StopWriteScope,
    actor: StopWriteActor,
    reason: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState>;

  transitionToReadOnly(
    scope: StopWriteScope,
    actor: StopWriteActor,
    note?: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState>;

  release(
    scope: StopWriteScope,
    actor: StopWriteActor,
    releaseNote: string,
    nowIso?: string,
  ): Promise<StopWriteLatchState>;

  recordPaperReconciliation(
    entry: Omit<PaperReconciliationRecord, "id" | "createdAt">,
  ): Promise<PaperReconciliationRecord>;

  resolveDiscrepancy(
    scope: StopWriteScope,
    input: DiscrepancyResolutionInput,
  ): Promise<PaperReconciliationRecord>;

  listPaperReconciliationRecords(
    scope: StopWriteScope,
  ): Promise<readonly PaperReconciliationRecord[]>;

  getReconciliationSummary(
    scope: StopWriteScope,
  ): Promise<PaperReconciliationSummary>;

  signOffReconciliation(
    scope: StopWriteScope,
    doctor: { id: string; name: string },
    signOffNote: string,
    nowIso?: string,
  ): Promise<PaperReconciliationSummary>;
}

export interface AuthoritativeVerifyInput {
  scope: StopWriteScope;
  paperDocType: PaperDocType;
  electronicReferenceId: string;
  patientIdentifier: string;
  businessDetails?: PaperBusinessDetails | undefined;
}

export interface AuthoritativeVerifyResult {
  matched: boolean;
  officialReceiptId?: string;
  discrepancyNote?: string | undefined;
}

export interface AuthoritativeReconciliationVerifier {
  verify(input: AuthoritativeVerifyInput): Promise<AuthoritativeVerifyResult>;
  verifyResolution?(input: {
    scope: StopWriteScope;
    record: PaperReconciliationRecord;
    resolutionActorId?: string | undefined;
    dispositionAction: DiscrepancyResolutionInput["dispositionAction"];
    resolutionNote?: string | undefined;
    correctionReferenceId?: string | undefined;
    adjudicationReason?: string | undefined;
  }): Promise<{
    verified: boolean;
    officialReceiptId?: string;
    reason?: string;
  }>;
}
