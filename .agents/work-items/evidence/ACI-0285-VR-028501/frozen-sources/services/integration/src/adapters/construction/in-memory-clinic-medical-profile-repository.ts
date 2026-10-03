import type {
  ClinicMedicalProfileAuditInput,
  ClinicMedicalProfileOperationReceipt,
  ClinicMedicalProfileRecord,
  ClinicMedicalProfileScope,
  ClinicMedicalProfileWriteIntent,
} from "../../domain/clinic-medical-profile.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileConflictError,
  ClinicMedicalProfileIdempotencyConflictError,
  ClinicMedicalProfileIntentUnavailableError,
  ClinicMedicalProfileOutcomeUnknownError,
  ClinicMedicalProfileWritePendingError,
  type ClinicMedicalProfileRepository,
  type ClinicMedicalProfileSaveInput,
} from "../../ports/clinic-medical-profile-repository.js";

function clone(record: ClinicMedicalProfileRecord): ClinicMedicalProfileRecord {
  return { ...record };
}

function cloneReceipt(
  receipt: ClinicMedicalProfileOperationReceipt,
): ClinicMedicalProfileOperationReceipt {
  return { ...receipt };
}

function cloneIntent(
  intent: ClinicMedicalProfileWriteIntent,
): ClinicMedicalProfileWriteIntent {
  return { ...intent };
}

function keyOf(scope: ClinicMedicalProfileScope): string {
  return `${scope.tenantId}:${scope.clinicId}`;
}

function receiptKey(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  idempotencyKey: string;
}): string {
  return `${input.tenantId}:${input.clinicId}:${input.actorId}:${input.idempotencyKey}`;
}

function sameOperation(
  intent: ClinicMedicalProfileWriteIntent,
  input: ClinicMedicalProfileSaveInput,
): boolean {
  return (
    intent.actorId === input.audit.actorId &&
    intent.idempotencyKey === input.record.lastIdempotencyKey
  );
}

function recordFromReceipt(
  receipt: ClinicMedicalProfileOperationReceipt,
): ClinicMedicalProfileRecord {
  return {
    tenantId: receipt.tenantId,
    clinicId: receipt.clinicId,
    medicineType: receipt.medicineType,
    version: receipt.version,
    lastIdempotencyKey: receipt.idempotencyKey,
    lastCorrelationId: receipt.correlationId,
    createdAt: receipt.createdAt,
    updatedAt: receipt.createdAt,
    updatedBy: receipt.actorId,
  };
}

export class InMemoryClinicMedicalProfileRepository implements ClinicMedicalProfileRepository {
  readonly records = new Map<string, ClinicMedicalProfileRecord>();
  readonly audits: ClinicMedicalProfileAuditInput[] = [];
  readonly receipts = new Map<string, ClinicMedicalProfileOperationReceipt>();
  readonly intents = new Map<string, ClinicMedicalProfileWriteIntent>();
  failAudit = false;
  failCommitAfterWrite = false;
  persistUnknownWithoutWrite = false;
  failIntentInsert = false;
  failRememberUnknown = false;
  failClearIntent = false;

  async find(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileRecord | null> {
    const found = this.records.get(keyOf(scope));
    return found ? clone(found) : null;
  }

  async findPendingWrite(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileWriteIntent | null> {
    const found = this.intents.get(keyOf(scope));
    return found ? cloneIntent(found) : null;
  }

  async findReceipt(input: {
    scope: ClinicMedicalProfileScope;
    actorId?: string;
    idempotencyKey: string;
  }): Promise<ClinicMedicalProfileOperationReceipt | null> {
    if (input.actorId) {
      const found = this.receipts.get(
        receiptKey({
          tenantId: input.scope.tenantId,
          clinicId: input.scope.clinicId,
          actorId: input.actorId,
          idempotencyKey: input.idempotencyKey,
        }),
      );
      return found ? cloneReceipt(found) : null;
    }
    for (const receipt of this.receipts.values()) {
      if (
        receipt.tenantId === input.scope.tenantId &&
        receipt.clinicId === input.scope.clinicId &&
        receipt.idempotencyKey === input.idempotencyKey
      ) {
        return cloneReceipt(receipt);
      }
    }
    return null;
  }

  async saveWithAudit(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<ClinicMedicalProfileRecord> {
    if (!input.clinicExists) {
      throw new ClinicMedicalProfileClinicMissingError();
    }
    const scopeKey = keyOf(input.record);
    const pending = this.intents.get(scopeKey);
    if (pending) {
      if (!sameOperation(pending, input)) {
        throw new ClinicMedicalProfileWritePendingError(
          "clinic medical profile has an unresolved write",
          cloneIntent(pending),
        );
      }
      if (pending.payloadHash !== input.payloadHash) {
        throw new ClinicMedicalProfileIdempotencyConflictError();
      }
      const pendingReceipt = await this.findReceipt({
        scope: input.record,
        actorId: input.audit.actorId,
        idempotencyKey: input.record.lastIdempotencyKey,
      });
      if (pendingReceipt?.status === "SUCCEEDED") {
        return recordFromReceipt(pendingReceipt);
      }
      throw new ClinicMedicalProfileOutcomeUnknownError();
    }

    const existingReceipt = await this.findReceipt({
      scope: input.record,
      actorId: input.audit.actorId,
      idempotencyKey: input.record.lastIdempotencyKey,
    });
    if (existingReceipt) {
      if (existingReceipt.payloadHash !== input.payloadHash) {
        throw new ClinicMedicalProfileIdempotencyConflictError();
      }
      if (existingReceipt.status === "OUTCOME_UNKNOWN") {
        throw new ClinicMedicalProfileOutcomeUnknownError();
      }
      const replayed = this.records.get(scopeKey);
      if (replayed && replayed.version === existingReceipt.version) {
        return clone(replayed);
      }
      return recordFromReceipt(existingReceipt);
    }

    if (this.failIntentInsert) {
      throw new ClinicMedicalProfileIntentUnavailableError();
    }
    this.intents.set(scopeKey, {
      tenantId: input.record.tenantId,
      clinicId: input.record.clinicId,
      actorId: input.audit.actorId,
      idempotencyKey: input.record.lastIdempotencyKey,
      payloadHash: input.payloadHash,
      status: "IN_PROGRESS",
      medicineType: input.record.medicineType,
      expectedVersion: input.expectedVersion,
      correlationId: input.audit.correlationId,
      createdAt: input.record.updatedAt,
      updatedAt: input.record.updatedAt,
    });

    const current = this.records.get(scopeKey);
    if ((current?.version ?? 0) !== input.expectedVersion) {
      this.intents.delete(scopeKey);
      throw new ClinicMedicalProfileConflictError();
    }
    if (this.failAudit) {
      this.intents.delete(scopeKey);
      throw new ClinicMedicalProfileAuditWriteError();
    }
    if (this.persistUnknownWithoutWrite) {
      this.rememberUnknown(input);
      throw new ClinicMedicalProfileOutcomeUnknownError();
    }

    this.records.set(scopeKey, clone(input.record));
    this.audits.push({ ...input.audit });
    this.receipts.set(
      receiptKey({
        tenantId: input.record.tenantId,
        clinicId: input.record.clinicId,
        actorId: input.audit.actorId,
        idempotencyKey: input.record.lastIdempotencyKey,
      }),
      {
        tenantId: input.record.tenantId,
        clinicId: input.record.clinicId,
        actorId: input.audit.actorId,
        idempotencyKey: input.record.lastIdempotencyKey,
        payloadHash: input.payloadHash,
        status: "SUCCEEDED",
        medicineType: input.record.medicineType,
        version: input.record.version,
        correlationId: input.audit.correlationId,
        resourceHash: input.audit.resourceHash,
        createdAt: input.record.updatedAt,
      },
    );
    if (this.failCommitAfterWrite) {
      this.rememberUnknown(input);
      throw new ClinicMedicalProfileOutcomeUnknownError();
    }
    if (!this.failClearIntent) {
      this.intents.delete(scopeKey);
    }
    return clone(input.record);
  }

  private rememberUnknown(input: ClinicMedicalProfileSaveInput): void {
    if (this.failRememberUnknown) {
      return;
    }
    const scopeKey = keyOf(input.record);
    const intent = this.intents.get(scopeKey);
    if (intent) {
      intent.status = "OUTCOME_UNKNOWN";
      intent.updatedAt = input.record.updatedAt;
    }
    const key = receiptKey({
      tenantId: input.record.tenantId,
      clinicId: input.record.clinicId,
      actorId: input.audit.actorId,
      idempotencyKey: input.record.lastIdempotencyKey,
    });
    if (!this.receipts.has(key)) {
      this.receipts.set(key, {
        tenantId: input.record.tenantId,
        clinicId: input.record.clinicId,
        actorId: input.audit.actorId,
        idempotencyKey: input.record.lastIdempotencyKey,
        payloadHash: input.payloadHash,
        status: "OUTCOME_UNKNOWN",
        medicineType: input.record.medicineType,
        version: input.record.version,
        correlationId: input.audit.correlationId,
        resourceHash: input.audit.resourceHash,
        createdAt: input.record.updatedAt,
      });
    }
  }
}
