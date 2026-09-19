import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresMedicationCandidateStore } from "../database/medication-candidate-store.js";
import {
  PostgresSqlDatabase,
  SqlTransactionCommitUnknownError,
  type TransactionalSqlExecutor,
} from "../database/encounter-note-repository.js";
import { l4MedicationCandidateAppliedEvent } from "../ports/medication-candidate-audit-repository.js";
import type { SavePrescriptionDraftInput } from "../ports/prescription-draft-repository.js";
import type { MedicationCandidateItem } from "../domain/medication-candidates.js";
import { medicationCandidateApplyPayloadHash } from "../domain/medication-candidate-apply.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

const tenantId = "ten_aci0241";
const clinicId = "cli_aci0241";
const encounterId = "encounter-aci0241";
const patientId = "patient-aci0241";
const actorId = "doctor-aci0241";

const candidate: MedicationCandidateItem = {
  candidateId: "l4:para",
  kind: "WESTERN_DRUG",
  code: "PARACETAMOL",
  displayName: "对乙酰氨基酚",
  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  selectable: true,
  evidence: [],
  safety: {
    l4Overall: "PASS",
    l4SafetyPassed: false,
    engine: "western",
    overallOutcome: "PASS",
    findings: [],
  },
} as MedicationCandidateItem;

const line = {
  lineId: "l4-l4:para",
  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  drugCode: "PARACETAMOL",
  drugDisplayName: "对乙酰氨基酚片",
  allergenCodes: [] as string[],
  doseAmount: "500",
  doseUnit: "mg" as const,
  route: "oral" as const,
  frequency: "tid" as const,
  durationDays: "3",
  totalQuantity: "1",
  dispensingUnit: "tablet" as const,
  doseUnitLabel: "毫克",
  routeLabel: "口服",
  frequencyLabel: "每日三次",
  dispensingUnitLabel: "片",
};

function draftSave(idempotencyKey: string): SavePrescriptionDraftInput {
  return {
    context: { tenantId, clinicId },
    encounterId,
    patientId,
    authorId: actorId,
    idempotencyKey,
    correlationId: "corr-aci0241",
    draft: {
      lines: [line],
      sourceType: "AI_GENERATED",
    },
  };
}

function failApplyAudit(
  database: TransactionalSqlExecutor,
): TransactionalSqlExecutor {
  return {
    query: (text, values) => database.query(text, values),
    transaction: (work) =>
      database.transaction((transaction) =>
        work({
          query: (text, values) => {
            if (
              String(text).includes("INSERT INTO medication_candidate_audit") &&
              String(values?.[1]).includes(l4MedicationCandidateAppliedEvent)
            ) {
              throw new Error("synthetic L4 apply audit failure");
            }
            return transaction.query(text, values);
          },
        }),
      ),
  };
}

describeWithPostgres("ACI-0241 Postgres L4 run/audit/apply receipts", () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  const database = new PostgresSqlDatabase(pool);

  async function resetScope() {
    await database.query(
      `DELETE FROM medication_candidate_apply_receipt
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM medication_candidate_audit
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM medication_candidate_run
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM prescription_draft
        WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3`,
      [tenantId, clinicId, encounterId],
    );
  }

  beforeEach(async () => {
    await resetScope();
  });

  afterAll(async () => {
    await resetScope();
    await pool.end();
  });

  it("recovers a saved candidate after constructing a new adapter", async () => {
    const first = new PostgresMedicationCandidateStore(database);
    await first.save({
      runId: randomUUID(),
      tenantId,
      clinicId,
      encounterId,
      patientId,
      createdAt: new Date().toISOString(),
      candidates: [candidate],
    });
    const restarted = new PostgresMedicationCandidateStore(database);
    const found = await restarted.findCandidate({
      tenantId,
      clinicId,
      encounterId,
      candidateId: candidate.candidateId,
    });
    expect(found?.candidateId).toBe("l4:para");
  });

  it("replays the same apply key and rolls back draft when apply audit fails", async () => {
    const store = new PostgresMedicationCandidateStore(database);
    const payloadHash = medicationCandidateApplyPayloadHash({
      encounterId,
      candidateId: candidate.candidateId,
      expectedVersion: 0,
    });
    const first = await store.commitApply({
      tenantId,
      clinicId,
      actorId,
      idempotencyKey: "l4-apply-aci0241",
      payloadHash,
      encounterId,
      patientId,
      candidateId: candidate.candidateId,
      correlationId: "corr-aci0241",
      draftSave: draftSave("l4-apply-aci0241"),
      applyAudit: {
        event: l4MedicationCandidateAppliedEvent,
        tenantId,
        clinicId,
        patientId,
        encounterId,
        actorId,
        actorRole: "DOCTOR",
        correlationId: "corr-aci0241",
        candidateId: candidate.candidateId,
        idempotencyKey: "l4-apply-aci0241",
        payloadHash,
        draftVersion: 0,
      },
    });
    expect(first.kind).toBe("saved");
    const replay = await store.commitApply({
      tenantId,
      clinicId,
      actorId,
      idempotencyKey: "l4-apply-aci0241",
      payloadHash,
      encounterId,
      patientId,
      candidateId: candidate.candidateId,
      correlationId: "corr-aci0241-replay",
      draftSave: draftSave("l4-apply-aci0241"),
      applyAudit: {
        event: l4MedicationCandidateAppliedEvent,
        tenantId,
        clinicId,
        patientId,
        encounterId,
        actorId,
        actorRole: "DOCTOR",
        correlationId: "corr-aci0241-replay",
        candidateId: candidate.candidateId,
        idempotencyKey: "l4-apply-aci0241",
        payloadHash,
        draftVersion: 0,
      },
    });
    expect(replay.kind).toBe("replay");

    await resetScope();
    const failing = new PostgresMedicationCandidateStore(
      failApplyAudit(database),
    );
    await expect(
      failing.commitApply({
        tenantId,
        clinicId,
        actorId,
        idempotencyKey: "l4-apply-aci0241-fail",
        payloadHash,
        encounterId,
        patientId,
        candidateId: candidate.candidateId,
        correlationId: "corr-aci0241-fail",
        draftSave: draftSave("l4-apply-aci0241-fail"),
        applyAudit: {
          event: l4MedicationCandidateAppliedEvent,
          tenantId,
          clinicId,
          patientId,
          encounterId,
          actorId,
          actorRole: "DOCTOR",
          correlationId: "corr-aci0241-fail",
          candidateId: candidate.candidateId,
          idempotencyKey: "l4-apply-aci0241-fail",
          payloadHash,
          draftVersion: 0,
        },
      }),
    ).rejects.toThrow(/synthetic L4 apply audit failure/);
    const leftover = await database.query<{ id: string }>(
      `SELECT id FROM prescription_draft
        WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3`,
      [tenantId, clinicId, encounterId],
    );
    expect(leftover.rows).toEqual([]);
  });

  it("records OUTCOME_UNKNOWN after a lost COMMIT ack and keeps the original key", async () => {
    const payloadHash = medicationCandidateApplyPayloadHash({
      encounterId,
      candidateId: candidate.candidateId,
      expectedVersion: 0,
    });
    const unknownDb: TransactionalSqlExecutor = {
      query: (text, values) => database.query(text, values),
      transaction: async () => {
        throw new SqlTransactionCommitUnknownError("synthetic lost commit ack");
      },
    };
    const store = new PostgresMedicationCandidateStore(unknownDb);
    await expect(
      store.commitApply({
        tenantId,
        clinicId,
        actorId,
        idempotencyKey: "l4-apply-aci0241-unknown",
        payloadHash,
        encounterId,
        patientId,
        candidateId: candidate.candidateId,
        correlationId: "corr-aci0241-unknown",
        draftSave: draftSave("l4-apply-aci0241-unknown"),
        applyAudit: {
          event: l4MedicationCandidateAppliedEvent,
          tenantId,
          clinicId,
          patientId,
          encounterId,
          actorId,
          actorRole: "DOCTOR",
          correlationId: "corr-aci0241-unknown",
          candidateId: candidate.candidateId,
          idempotencyKey: "l4-apply-aci0241-unknown",
          payloadHash,
          draftVersion: 0,
        },
      }),
    ).rejects.toMatchObject({
      code: "MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN",
      statusCode: 503,
    });
    const durable = new PostgresMedicationCandidateStore(database);
    const receipt = await durable.find({
      tenantId,
      clinicId,
      actorId,
      idempotencyKey: "l4-apply-aci0241-unknown",
    });
    expect(receipt?.status).toBe("OUTCOME_UNKNOWN");
    expect(receipt?.payloadHash).toBe(payloadHash);
    await expect(
      durable.commitApply({
        tenantId,
        clinicId,
        actorId,
        idempotencyKey: "l4-apply-aci0241-unknown",
        payloadHash,
        encounterId,
        patientId,
        candidateId: candidate.candidateId,
        correlationId: "corr-aci0241-unknown-retry",
        draftSave: draftSave("l4-apply-aci0241-unknown"),
        applyAudit: {
          event: l4MedicationCandidateAppliedEvent,
          tenantId,
          clinicId,
          patientId,
          encounterId,
          actorId,
          actorRole: "DOCTOR",
          correlationId: "corr-aci0241-unknown-retry",
          candidateId: candidate.candidateId,
          idempotencyKey: "l4-apply-aci0241-unknown",
          payloadHash,
          draftVersion: 0,
        },
      }),
    ).rejects.toMatchObject({
      code: "MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN",
    });
  });
});
