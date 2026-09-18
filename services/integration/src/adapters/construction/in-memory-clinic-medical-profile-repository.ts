import type {
  ClinicMedicalProfileAuditInput,
  ClinicMedicalProfileRecord,
  ClinicMedicalProfileScope,
} from "../../domain/clinic-medical-profile.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileConflictError,
  type ClinicMedicalProfileRepository,
} from "../../ports/clinic-medical-profile-repository.js";

function clone(
  record: ClinicMedicalProfileRecord,
): ClinicMedicalProfileRecord {
  return { ...record };
}

function keyOf(scope: ClinicMedicalProfileScope): string {
  return `${scope.tenantId}:${scope.clinicId}`;
}

export class InMemoryClinicMedicalProfileRepository implements ClinicMedicalProfileRepository {
  readonly records = new Map<string, ClinicMedicalProfileRecord>();
  readonly audits: ClinicMedicalProfileAuditInput[] = [];
  failAudit = false;

  async find(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileRecord | null> {
    const found = this.records.get(keyOf(scope));
    return found ? clone(found) : null;
  }

  async saveWithAudit(input: {
    record: ClinicMedicalProfileRecord;
    previousVersion: number | null;
    audit: ClinicMedicalProfileAuditInput;
    expectedVersion: number;
    clinicExists: boolean;
  }): Promise<ClinicMedicalProfileRecord> {
    if (!input.clinicExists) {
      throw new ClinicMedicalProfileClinicMissingError();
    }
    const current = this.records.get(keyOf(input.record));
    if (
      current &&
      current.lastIdempotencyKey === input.record.lastIdempotencyKey
    ) {
      return clone(current);
    }
    if ((current?.version ?? 0) !== input.expectedVersion) {
      throw new ClinicMedicalProfileConflictError();
    }
    if (this.failAudit) {
      throw new ClinicMedicalProfileAuditWriteError();
    }
    this.records.set(keyOf(input.record), clone(input.record));
    this.audits.push({ ...input.audit });
    return clone(input.record);
  }
}
