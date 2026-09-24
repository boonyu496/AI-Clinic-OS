import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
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
