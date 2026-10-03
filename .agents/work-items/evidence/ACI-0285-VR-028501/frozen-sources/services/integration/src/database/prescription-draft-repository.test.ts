import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { prescriptionContentHash } from "../domain/prescription.js";
import type { AppError } from "../errors.js";
import type { SignPrescriptionDraftInput } from "../ports/prescription-draft-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPrescriptionDraftRepository } from "./prescription-draft-repository.js";

const input: SignPrescriptionDraftInput = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  encounterId: "encounter-1",
  patientId: "patient-1",
  actorId: "doctor-1",
  idempotencyKey: "sign-key-1",
  sign: {
    acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
    acknowledgmentText: "已知晓",
  },
  medicationRequestIds: ["mr-1"],
  correlationId: "retry-1",
};

function database(
  overrides: Record<string, unknown>,
): TransactionalSqlExecutor {
  const query = vi.fn().mockResolvedValue({
    rows: [
      {
        status: "SIGNED",
        idempotency_key_hash: createHash("sha256")
          .update(`prescription-sign:${input.idempotencyKey}`)
          .digest("hex"),
        signed_by: input.actorId,
        sign_acknowledgment_code: input.sign.acknowledgmentCode,
        sign_acknowledgment_text: input.sign.acknowledgmentText,
        ...overrides,
      },
    ],
  });
  return { query, transaction: async (work) => work({ query } as SqlExecutor) };
}

describe("PostgresPrescriptionDraftRepository signed replay", () => {
  it("rejects the original key when another clinician attempts to reuse it", async () => {
    const repository = new PostgresPrescriptionDraftRepository(
      database({ signed_by: "doctor-2" }),
    );

    await expect(repository.signDraft(input)).rejects.toMatchObject<AppError>({
      code: "IDEMPOTENCY_KEY_REUSED",
      statusCode: 409,
    });
  });

  it("rejects changed safety acknowledgment under the original key", async () => {
    const repository = new PostgresPrescriptionDraftRepository(
      database({ sign_acknowledgment_text: "不同确认内容" }),
    );

    await expect(repository.signDraft(input)).rejects.toMatchObject<AppError>({
      code: "IDEMPOTENCY_KEY_REUSED",
      statusCode: 409,
    });
  });
});

describe("PostgresPrescriptionDraftRepository sign reservation", () => {
  it("freezes the draft and rejects changed keys or incomplete formal line recovery", async () => {
    const line = {
      lineId: "line-1",
      catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      drugCode: "AMOX",
      drugDisplayName: "阿莫西林",
      allergenCodes: [],
      doseAmount: "500",
      doseUnit: "mg",
      doseUnitLabel: "毫克",
      route: "oral",
      routeLabel: "口服",
      frequency: "tid",
      frequencyLabel: "每日三次",
      durationDays: "5",
      totalQuantity: "21",
      dispensingUnit: "capsule",
      dispensingUnitLabel: "胶囊",
    };
    const contentHash = prescriptionContentHash([line]);
    const row = {
      id: "rx-1",
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      status: "DRAFT",
      version: 1,
      author_id: input.actorId,
      lines_json: [line],
      content_hash: contentHash,
      source_type: "manual",
      original_ai_snapshot_hash: null,
      copied_from_json: null,
      safety_overall_outcome: "PASSED",
      safety_content_hash: contentHash,
      safety_result_hash: "safety-result-1",
      safety_rule_pack_id: "pack-1",
      safety_rule_pack_version: "v1",
      safety_rule_pack_content_hash: "pack-hash-1",
      safety_evaluated_at: "2026-09-25T00:00:00Z",
      safety_snapshot_hash: null,
      safety_snapshot_json: null,
      signed_at: null,
      signed_by: null,
      sign_acknowledgment_code: null,
      sign_acknowledgment_text: null,
      medication_request_ids: null,
      sign_intent_key_hash: null,
      sign_intent_payload_hash: null,
      sign_intent_actor_id: null,
      idempotency_key_hash: "original-draft-key",
      decline_reason_code: null,
      decline_reason_detail: null,
      updated_at: "2026-09-25T00:00:00Z",
    };
    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes("SET sign_intent_key_hash")) {
        row.sign_intent_key_hash = params?.[4] as null;
        row.sign_intent_payload_hash = params?.[5] as null;
        row.sign_intent_actor_id = params?.[6] as null;
        return { rows: [row] };
      }
      return { rows: [row] };
    });
    const db = {
      query,
      transaction: async <T>(work: (tx: SqlExecutor) => Promise<T>) =>
        work({ query }),
    };
    const repository = new PostgresPrescriptionDraftRepository(db);
    const reservation = {
      context: input.context,
      encounterId: input.encounterId,
      patientId: input.patientId,
      actorId: input.actorId,
      idempotencyKey: input.idempotencyKey,
      expectedVersion: 1,
      expectedContentHash: contentHash,
      expectedSafetyResultHash: "safety-result-1",
      sign: input.sign,
      correlationId: input.correlationId,
    };
    await repository.reserveSign(reservation);
    await repository.reserveSign(reservation);
    await expect(
      repository.reserveSign({ ...reservation, idempotencyKey: "changed-key" }),
    ).rejects.toMatchObject<AppError>({
      code: "IDEMPOTENCY_KEY_REUSED",
      statusCode: 409,
    });
    await expect(
      repository.declineDraft({
        context: input.context,
        encounterId: input.encounterId,
        patientId: input.patientId,
        actorId: input.actorId,
        idempotencyKey: "decline-1",
        decline: { reasonCode: "OTHER_REQUIRES_TEXT", reasonDetail: "test" },
        correlationId: "decline-1",
      }),
    ).rejects.toMatchObject<AppError>({
      code: "PRESCRIPTION_SIGN_IN_PROGRESS",
      statusCode: 409,
    });
    await expect(
      repository.signDraft({ ...input, medicationRequestIds: [] }),
    ).rejects.toMatchObject<AppError>({
      code: "PRESCRIPTION_FORMAL_SYNC_INCOMPLETE",
      statusCode: 502,
    });
    expect(row.status).toBe("DRAFT");
  });
});
