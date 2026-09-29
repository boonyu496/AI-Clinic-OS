import { createHash, randomUUID } from "node:crypto";
import {
  dispenseVerificationEvidenceHash,
  type DispenseVerificationRecord,
} from "../../domain/dispensing.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../../ports/clinical-record-audit-repository.js";
import type {
  DispenseVerificationRepository,
  FindDispenseVerificationByIdempotencyInput,
  FindDispenseVerificationInput,
  SaveDispenseVerificationInput,
  UpdateDispenseVerificationStockInput,
} from "../../ports/dispense-verification-repository.js";
import { DispenseAuditWriteError } from "../../ports/dispense-verification-repository.js";

function scopeKey(tenantId: string, clinicId: string, part: string): string {
  return `${tenantId}:${clinicId}:${part}`;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export class InMemoryDispenseVerificationRepository implements DispenseVerificationRepository {
  private readonly byEncounter = new Map<string, DispenseVerificationRecord>();
  private readonly byIdempotency = new Map<
    string,
    DispenseVerificationRecord
  >();

  async findByEncounter(
    input: FindDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord | undefined> {
    return this.byEncounter.get(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
      ),
    );
  }

  async findByIdempotencyKey(
    input: FindDispenseVerificationByIdempotencyInput,
  ): Promise<DispenseVerificationRecord | undefined> {
    return this.byIdempotency.get(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        hashKey(input.idempotencyKey),
      ),
    );
  }

  async save(
    input: SaveDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord> {
    const record: DispenseVerificationRecord = {
      id: randomUUID(),
      ...input.record,
    };
    this.byEncounter.set(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
      ),
      record,
    );
    this.byIdempotency.set(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        hashKey(input.idempotencyKey),
      ),
      record,
    );
    return record;
  }

  async saveWithAudit(
    input: SaveDispenseVerificationInput,
    auditInput: ClinicalRecordAuditInput,
    audit: ClinicalRecordAuditRepository,
  ): Promise<DispenseVerificationRecord> {
    const encounterKey = scopeKey(
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
    );
    const idempotencyKey = scopeKey(
      input.context.tenantId,
      input.context.clinicId,
      hashKey(input.idempotencyKey),
    );
    const previousEncounter = this.byEncounter.get(encounterKey);
    const previousIdempotency = this.byIdempotency.get(idempotencyKey);
    const saved = await this.save(input);
    try {
      await audit.append({
        ...auditInput,
        resourceId: saved.id,
        protectedSnapshotHash: dispenseVerificationEvidenceHash(saved),
      });
      return saved;
    } catch {
      if (previousEncounter)
        this.byEncounter.set(encounterKey, previousEncounter);
      else this.byEncounter.delete(encounterKey);
      if (previousIdempotency)
        this.byIdempotency.set(idempotencyKey, previousIdempotency);
      else this.byIdempotency.delete(idempotencyKey);
      throw new DispenseAuditWriteError();
    }
  }

  async updateStockFlags(
    input: UpdateDispenseVerificationStockInput,
  ): Promise<DispenseVerificationRecord> {
    const current = await this.findByEncounter(input);
    if (!current) {
      throw new Error("DISPENSE_VERIFICATION_NOT_FOUND");
    }
    const updated: DispenseVerificationRecord = {
      ...current,
      stockPostingStatus: input.stockPostingStatus,
      stockMutated: input.stockMutated,
    };
    this.byEncounter.set(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
      ),
      updated,
    );
    for (const [key, row] of this.byIdempotency) {
      if (row.id === updated.id) this.byIdempotency.set(key, updated);
    }
    return updated;
  }
}
