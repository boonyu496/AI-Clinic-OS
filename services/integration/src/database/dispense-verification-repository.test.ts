import { describe, expect, it, vi } from "vitest";
import { PostgresDispenseVerificationRepository } from "./dispense-verification-repository.js";

const context = { tenantId: "tenant-lab", clinicId: "clinic-lab" };

const record = {
  encounterId: "enc-1",
  patientId: "pat-1",
  prescriptionDraftId: "rx-1",
  prescriptionVersion: 1,
  verificationKind: "SELF_DISPENSE_VERIFIED" as const,
  actorId: "doctor-1",
  actorRole: "DOCTOR" as const,
  lines: [
    {
      lineId: "line-1",
      drugCode: "DRUG-A",
      drugDisplayName: "合成药品A",
      erpItemCode: "ACI0146-SYNTH-DRUG",
      requestedQuantity: "1",
      requestedUnit: "Nos",
      selectedBatchId: "ACI0146-SYNTH-BATCH",
      selectedExpiryDate: "2027-12-31",
      actualBaseQuantity: "1",
      fefoAllocationIdentity: {
        sourceVersion: "erp-synthetic-v1",
        validUntil: "2026-09-10T16:00:00.000Z",
        asOfDate: "2026-09-10",
        batchId: "ACI0146-SYNTH-BATCH",
        batchNumber: "ACI0146-SYNTH-BATCH",
        warehouseCode: "Stores - ACS",
        expiryDate: "2027-12-31",
        allocatedBaseQuantity: "1",
        baseStockUnit: "Nos",
        conversionTableVersion: "synthetic-uom-v1",
      },
    },
  ],
  payloadHash: "a".repeat(64),
  stockPostingStatus: "NOT_POSTED" as const,
  stockMutated: false,
  verifiedAt: "2026-09-10T15:00:00.000Z",
};

describe("PostgresDispenseVerificationRepository", () => {
  it("loads a verification only for the requested tenant, clinic, encounter and patient", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          record_json: {
            id: "11111111-1111-4111-8111-111111111111",
            ...record,
          },
        },
      ],
    });
    const repository = new PostgresDispenseVerificationRepository({ query });
    const found = await repository.findByEncounter({
      context,
      encounterId: "enc-1",
      patientId: "pat-1",
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("dispense_verification"),
      ["tenant-lab", "clinic-lab", "enc-1", "pat-1"],
    );
    expect(found?.verificationKind).toBe("SELF_DISPENSE_VERIFIED");
    expect(found?.stockMutated).toBe(false);
    expect(JSON.stringify(found)).not.toMatch(/SOAP|identityNumber/);
  });

  it("hashes the idempotency key inside tenant and clinic scope", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresDispenseVerificationRepository({ query });
    await repository.findByIdempotencyKey({
      context,
      idempotencyKey: "dispense-1",
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("idempotency_key_hash"),
      ["tenant-lab", "clinic-lab", expect.stringMatching(/^[a-f0-9]{64}$/)],
    );
  });
});
