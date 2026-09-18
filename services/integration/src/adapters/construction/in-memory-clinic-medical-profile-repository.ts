import type {
  ClinicMedicalProfileAuditInput,
  ClinicMedicalProfileOperationReceipt,
  ClinicMedicalProfileRecord,
  ClinicMedicalProfileScope,
} from "../../domain/clinic-medical-profile.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileConflictError,
  ClinicMedicalProfileIdempotencyConflictError,
  ClinicMedicalProfileOutcomeUnknownError,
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

export class InMemoryClinicMedicalProfileRepository implements ClinicMedicalProfileRepository {
  readonly records = new Map<string, ClinicMedicalProfileRecord>();
  readonly audits: ClinicMedicalProfileAuditInput[] = [];
  readonly receipts = new Map<string, ClinicMedicalProfileOperationReceipt>();
  failAudit = false;
  failCommitAfterWrite = false;
  persistUnknownWithoutWrite = false;

  async find(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileRecord | null> {
    const found = this.records.get(keyOf(scope));
    return found ? clone(found) : null;
  }

  async findReceipt(input: {
    scope: ClinicMedicalProfileScope;
    actorId: string;
    idempotencyKey: string;
  }): Promise<ClinicMedicalProfileOperationReceipt | null> {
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

  async saveWithAudit(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<ClinicMedicalProfileRecord> {
    if (!input.clinicExists) {
      throw new ClinicMedicalProfileClinicMissingError();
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
      const replayed = this.records.get(keyOf(input.record));
      if (replayed && replayed.version === existingReceipt.version) {
        return clone(replayed);
      }
      return {
        tenantId: existingReceipt.tenantId,
        clinicId: existingReceipt.clinicId,
        medicineType: existingReceipt.medicineType,
        version: existingReceipt.version,
        lastIdempotencyKey: existingReceipt.idempotencyKey,
        lastCorrelationId: existingReceipt.correlationId,
        createdAt: existingReceipt.createdAt,
        updatedAt: existingReceipt.createdAt,
        updatedBy: existingReceipt.actorId,
      };
    }
    const current = this.records.get(keyOf(input.record));
    if ((current?.version ?? 0) !== input.expectedVersion) {
      throw new ClinicMedicalProfileConflictError();
    }
    if (this.failAudit) {
      throw new ClinicMedicalProfileAuditWriteError();
    }
    if (this.persistUnknownWithoutWrite) {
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
          status: "OUTCOME_UNKNOWN",
          medicineType: input.record.medicineType,
          version: input.record.version,
          correlationId: input.audit.correlationId,
          resourceHash: input.audit.resourceHash,
          createdAt: input.record.updatedAt,
        },
      );
      throw new ClinicMedicalProfileOutcomeUnknownError();
    }
    this.records.set(keyOf(input.record), clone(input.record));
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
      throw new ClinicMedicalProfileOutcomeUnknownError();
    }
    return clone(input.record);
  }
}
