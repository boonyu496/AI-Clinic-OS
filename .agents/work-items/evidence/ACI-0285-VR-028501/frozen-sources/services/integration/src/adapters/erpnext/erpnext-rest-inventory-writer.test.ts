import { describe, expect, it, vi } from "vitest";
import { ErpNextInventoryWriteError } from "../../ports/erpnext-inventory-writer.js";
import {
  ErpNextRestInventoryWriter,
  erpNextMovementOperationHash,
  erpNextMovementPayloadHash,
} from "./erpnext-rest-inventory-writer.js";

const input = {
  scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
  correlationId: "correlation-1",
  sourceEventId: "stock:tenant-a:clinic-a:stock-live-01",
  idempotencyKey: "stock-live-01",
  operation: "DEDUCT" as const,
  lines: [
    {
      erpItemCode: "SYNTH-DRUG-A",
      batchId: "BATCH-A",
      warehouseCode: "Stores - ACS",
      expiryDate: "2026-12-01",
      baseQuantity: "3",
      baseStockUnit: "Nos",
    },
  ],
};

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function writer(fetchImpl: typeof fetch) {
  return new ErpNextRestInventoryWriter({
    baseUrl: "http://127.0.0.1:8104",
    siteHost: "lab.localhost",
    apiKey: "synthetic-key",
    apiSecret: "synthetic-secret",
    company: "AI Clinic Synthetic",
    fetchImpl,
  });
}

describe("ErpNextRestInventoryWriter", () => {
  it("creates and submits one scoped Material Issue, then confirms docstatus 1", async () => {
    const operationHash = erpNextMovementOperationHash(input);
    const payloadHash = erpNextMovementPayloadHash(input);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: { name: "MAT-STE-2026-00001" } }),
      )
      .mockResolvedValueOnce(response(200, { data: { docstatus: 1 } }))
      .mockResolvedValueOnce(
        response(200, {
          data: [
            {
              name: "MAT-STE-2026-00001",
              docstatus: 1,
              purpose: "Material Issue",
              custom_ai_clinic_operation_hash: operationHash,
              custom_ai_clinic_payload_hash: payloadHash,
              custom_ai_clinic_tenant_id: "tenant-a",
              custom_ai_clinic_clinic_id: "clinic-a",
              custom_ai_clinic_mapping_version: "aci0127-stock-posting-v1",
            },
          ],
        }),
      );

    await expect(writer(fetchImpl).postMovement(input)).resolves.toEqual({
      outcome: "POSTED",
      erpDocumentId: "MAT-STE-2026-00001",
    });

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    const createCall = fetchImpl.mock.calls[1];
    expect(String(createCall?.[0])).toContain("/api/resource/Stock%20Entry");
    const createBody = JSON.parse(String(createCall?.[1]?.body)) as {
      purpose: string;
      stock_entry_type: string;
      custom_ai_clinic_operation_hash: string;
      custom_ai_clinic_payload_hash: string;
      items: Array<Record<string, unknown>>;
    };
    expect(createBody).toMatchObject({
      purpose: "Material Issue",
      stock_entry_type: "Material Issue",
      custom_ai_clinic_operation_hash: operationHash,
      custom_ai_clinic_payload_hash: payloadHash,
    });
    expect(createBody.items[0]).toMatchObject({
      item_code: "SYNTH-DRUG-A",
      s_warehouse: "Stores - ACS",
      batch_no: "BATCH-A",
      qty: "3",
      uom: "Nos",
      stock_uom: "Nos",
      conversion_factor: 1,
      use_serial_batch_fields: 1,
    });
  });

  it("returns an existing submitted document without creating a duplicate", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      response(200, {
        data: [
          {
            name: "MAT-STE-2026-00002",
            docstatus: 1,
            purpose: "Material Issue",
            custom_ai_clinic_operation_hash:
              erpNextMovementOperationHash(input),
            custom_ai_clinic_payload_hash: erpNextMovementPayloadHash(input),
            custom_ai_clinic_tenant_id: "tenant-a",
            custom_ai_clinic_clinic_id: "clinic-a",
            custom_ai_clinic_mapping_version: "aci0127-stock-posting-v1",
          },
        ],
      }),
    );

    await expect(writer(fetchImpl).postMovement(input)).resolves.toEqual({
      outcome: "POSTED",
      erpDocumentId: "MAT-STE-2026-00002",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects idempotency reuse when the stored payload hash differs", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      response(200, {
        data: [
          {
            name: "MAT-STE-2026-00003",
            docstatus: 1,
            purpose: "Material Issue",
            custom_ai_clinic_operation_hash:
              erpNextMovementOperationHash(input),
            custom_ai_clinic_payload_hash: "f".repeat(64),
            custom_ai_clinic_tenant_id: "tenant-a",
            custom_ai_clinic_clinic_id: "clinic-a",
            custom_ai_clinic_mapping_version: "aci0127-stock-posting-v1",
          },
        ],
      }),
    );

    await expect(writer(fetchImpl).postMovement(input)).resolves.toEqual({
      outcome: "REJECTED",
      rejectionCode: "IDEMPOTENCY_CONFLICT",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns UNKNOWN after a timeout without claiming a stock mutation", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockRejectedValueOnce(new DOMException("aborted", "AbortError"));

    await expect(writer(fetchImpl).postMovement(input)).resolves.toEqual({
      outcome: "UNKNOWN",
    });
  });

  it("reconciles a submitted document after a timeout-after-success", async () => {
    const operationHash = erpNextMovementOperationHash(input);
    const payloadHash = erpNextMovementPayloadHash(input);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: { name: "MAT-STE-2026-00006" } }),
      )
      .mockRejectedValueOnce(new DOMException("aborted", "AbortError"))
      .mockResolvedValueOnce(
        response(200, {
          data: [
            {
              name: "MAT-STE-2026-00006",
              docstatus: 1,
              purpose: "Material Issue",
              custom_ai_clinic_operation_hash: operationHash,
              custom_ai_clinic_payload_hash: payloadHash,
              custom_ai_clinic_tenant_id: "tenant-a",
              custom_ai_clinic_clinic_id: "clinic-a",
              custom_ai_clinic_mapping_version: "aci0127-stock-posting-v1",
            },
          ],
        }),
      );
    const inventoryWriter = writer(fetchImpl);

    await expect(inventoryWriter.postMovement(input)).resolves.toEqual({
      outcome: "UNKNOWN",
    });
    await expect(
      inventoryWriter.queryMovement({
        scope: input.scope,
        correlationId: "correlation-reconcile",
        sourceEventId: input.sourceEventId,
        idempotencyKey: input.idempotencyKey,
      }),
    ).resolves.toEqual({
      outcome: "POSTED",
      erpDocumentId: "MAT-STE-2026-00006",
    });
  });

  it("maps a negative-stock rejection without exposing the ERP exception body", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(417, {
          exc_type: "NegativeStockError",
          exc: "sensitive ERP stack",
        }),
      )
      .mockResolvedValueOnce(response(200, { data: [] }));

    await expect(writer(fetchImpl).postMovement(input)).resolves.toEqual({
      outcome: "REJECTED",
      rejectionCode: "NEGATIVE_STOCK_FORBIDDEN",
    });
  });

  it("maps Frappe v2 nested batch-negative-stock errors", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(417, {
          errors: [
            {
              exception:
                "erpnext.stock.doctype.serial_and_batch_bundle.serial_and_batch_bundle.BatchNegativeStockError",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(response(200, { data: [] }));

    await expect(writer(fetchImpl).postMovement(input)).resolves.toEqual({
      outcome: "REJECTED",
      rejectionCode: "NEGATIVE_STOCK_FORBIDDEN",
    });
  });

  it("fails closed when ERP returns a cross-scope document", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      response(200, {
        data: [
          {
            name: "MAT-STE-2026-00004",
            docstatus: 1,
            purpose: "Material Issue",
            custom_ai_clinic_operation_hash:
              erpNextMovementOperationHash(input),
            custom_ai_clinic_payload_hash: erpNextMovementPayloadHash(input),
            custom_ai_clinic_tenant_id: "tenant-b",
            custom_ai_clinic_clinic_id: "clinic-a",
            custom_ai_clinic_mapping_version: "aci0127-stock-posting-v1",
          },
        ],
      }),
    );

    await expect(writer(fetchImpl).postMovement(input)).rejects.toEqual(
      new ErpNextInventoryWriteError(
        "ERPNEXT_INVENTORY_WRITE_INVALID_RESPONSE",
        false,
      ),
    );
  });

  it("queries a submitted movement without creating or submitting a document", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      response(200, {
        data: [
          {
            name: "MAT-STE-2026-00005",
            docstatus: 1,
            purpose: "Material Receipt",
            custom_ai_clinic_operation_hash:
              erpNextMovementOperationHash(input),
            custom_ai_clinic_payload_hash: erpNextMovementPayloadHash({
              ...input,
              operation: "RETURN",
            }),
            custom_ai_clinic_tenant_id: "tenant-a",
            custom_ai_clinic_clinic_id: "clinic-a",
            custom_ai_clinic_mapping_version: "aci0127-stock-posting-v1",
          },
        ],
      }),
    );

    await expect(
      writer(fetchImpl).queryMovement({
        scope: input.scope,
        correlationId: "correlation-2",
        sourceEventId: input.sourceEventId,
        idempotencyKey: input.idempotencyKey,
      }),
    ).resolves.toEqual({
      outcome: "POSTED",
      erpDocumentId: "MAT-STE-2026-00005",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("GET");
  });
});
