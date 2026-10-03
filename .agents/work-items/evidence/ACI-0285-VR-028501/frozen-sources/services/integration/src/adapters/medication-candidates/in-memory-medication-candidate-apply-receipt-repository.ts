import {
  decideMedicationCandidateApplyReceipt,
  type MedicationCandidateApplyReceipt,
} from "../../domain/medication-candidate-apply.js";
import { AppError } from "../../errors.js";
import type {
  FindMedicationCandidateApplyReceiptInput,
  MedicationCandidateApplyCommitInput,
  MedicationCandidateApplyCommitResult,
  MedicationCandidateApplyReceiptRepository,
  MedicationCandidateApplyWriter,
  MedicationCandidateAuditRepository,
} from "../../ports/medication-candidate-audit-repository.js";
import type { PrescriptionDraftRepository } from "../../ports/prescription-draft-repository.js";

function receiptKey(input: FindMedicationCandidateApplyReceiptInput): string {
  return `${input.tenantId}:${input.clinicId}:${input.actorId}:${input.idempotencyKey}`;
}

export class InMemoryMedicationCandidateApplyReceiptRepository implements MedicationCandidateApplyReceiptRepository {
  readonly receipts = new Map<string, MedicationCandidateApplyReceipt>();

  async find(
    input: FindMedicationCandidateApplyReceiptInput,
  ): Promise<MedicationCandidateApplyReceipt | undefined> {
    const found = this.receipts.get(receiptKey(input));
    return found ? { ...found, draft: found.draft } : undefined;
  }

  async recordSucceeded(input: {
    receipt: Omit<
      MedicationCandidateApplyReceipt,
      "status" | "draftVersion"
    > & {
      status?: "SUCCEEDED";
      draftVersion: number;
    };
  }): Promise<MedicationCandidateApplyReceipt> {
    const stored: MedicationCandidateApplyReceipt = {
      ...input.receipt,
      status: "SUCCEEDED",
      draftVersion: input.receipt.draftVersion,
    };
    this.receipts.set(receiptKey(stored), stored);
    return stored;
  }

  async recordUnknown(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    idempotencyKey: string;
    payloadHash: string;
    encounterId: string;
    patientId: string;
    candidateId: string;
    correlationId: string;
  }): Promise<void> {
    const key = receiptKey(input);
    const existing = this.receipts.get(key);
    if (existing?.status === "SUCCEEDED") {
      return;
    }
    this.receipts.set(key, {
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      actorId: input.actorId,
      idempotencyKey: input.idempotencyKey,
      payloadHash: input.payloadHash,
      status: "OUTCOME_UNKNOWN",
      encounterId: input.encounterId,
      patientId: input.patientId,
      candidateId: input.candidateId,
      draftVersion: null,
      draft: null,
      correlationId: input.correlationId,
      createdAt: new Date().toISOString(),
    });
  }
}

export class InMemoryMedicationCandidateApplyWriter implements MedicationCandidateApplyWriter {
  constructor(
    private readonly ports: {
      receipts: MedicationCandidateApplyReceiptRepository;
      drafts: PrescriptionDraftRepository;
      audit: MedicationCandidateAuditRepository;
    },
  ) {}

  async commitApply(
    input: MedicationCandidateApplyCommitInput,
  ): Promise<MedicationCandidateApplyCommitResult> {
    const existing = await this.ports.receipts.find(input);
    const decision = decideMedicationCandidateApplyReceipt({
      existing,
      payloadHash: input.payloadHash,
    });
    if (decision.kind === "replay") {
      return { kind: "replay", receipt: decision.receipt };
    }
    if (decision.kind === "conflict") {
      throw new AppError(
        409,
        "MEDICATION_CANDIDATE_APPLY_IDEMPOTENCY_CONFLICT",
        "同一操作键已用于不同点选内容，不能重复写入处方草稿。",
        false,
      );
    }
    if (decision.kind === "unknown") {
      throw new AppError(
        503,
        "MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN",
        "原操作键的点选结果尚未核实，请按原键对账，不要换新键重试。",
        true,
      );
    }
    const draft = await this.ports.drafts.saveDraft(input.draftSave);
    await this.ports.audit.recordApply({
      ...input.applyAudit,
      draftVersion: draft.version,
    });
    const receipt = await this.ports.receipts.recordSucceeded({
      receipt: {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        actorId: input.actorId,
        idempotencyKey: input.idempotencyKey,
        payloadHash: input.payloadHash,
        encounterId: input.encounterId,
        patientId: input.patientId,
        candidateId: input.candidateId,
        draftVersion: draft.version,
        draft,
        correlationId: input.correlationId,
        createdAt: new Date().toISOString(),
      },
    });
    return { kind: "saved", draft, receipt };
  }
}
