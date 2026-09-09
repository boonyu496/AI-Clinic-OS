import { describe, expect, it, vi } from "vitest";
import { ErpNextBillingWriteError } from "../../ports/erpnext-billing-writer.js";
import {
  ErpNextRestBillingWriter,
  erpNextBillingOperationHash,
  erpNextInvoicePayloadHash,
  erpNextPaymentPayloadHash,
  minorUnitsToYuanString,
} from "./erpnext-rest-billing-writer.js";

const invoiceInput = {
  scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
  correlationId: "correlation-1",
  sourceEventId: "billing:tenant-a:clinic-a:invoice-live-01",
  idempotencyKey: "invoice-live-01",
  customerCode: "ACI0147-SYNTH-CUSTOMER",
  currency: "CNY" as const,
  businessDate: "2026-09-09",
  lines: [
    {
      erpItemCode: "ACI0147-SYNTH-CONSULT",
      quantityDecimal: "1",
      unitAmountMinor: 10_000,
    },
  ],
};

const paymentInput = {
  scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
  correlationId: "correlation-2",
  sourceEventId: "billing:tenant-a:clinic-a:payment-live-01",
  idempotencyKey: "payment-live-01",
  customerCode: "ACI0147-SYNTH-CUSTOMER",
  currency: "CNY" as const,
  businessDate: "2026-09-09",
  amountMinor: 4_000,
  modeOfPayment: "Cash" as const,
  invoiceSourceEventId: invoiceInput.sourceEventId,
  invoiceIdempotencyKey: invoiceInput.idempotencyKey,
};

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function writer(fetchImpl: typeof fetch) {
  return new ErpNextRestBillingWriter({
    baseUrl: "http://127.0.0.1:8104",
    siteHost: "lab.localhost",
    apiKey: "synthetic-key",
    apiSecret: "synthetic-secret",
    company: "AI Clinic Synthetic",
    receivableAccount: "Debtors - ACS",
    incomeAccount: "Sales - ACS",
    cashAccount: "Cash - ACS",
    fetchImpl,
  });
}

function postedInvoice(name: string, outstanding = 100) {
  return {
    name,
    docstatus: 1 as const,
    customer: invoiceInput.customerCode,
    currency: "CNY",
    grand_total: 100,
    outstanding_amount: outstanding,
    custom_ai_clinic_operation_hash: erpNextBillingOperationHash({
      ...invoiceInput,
      documentKind: "SALES_INVOICE",
    }),
    custom_ai_clinic_payload_hash: erpNextInvoicePayloadHash(invoiceInput),
    custom_ai_clinic_tenant_id: "tenant-a",
    custom_ai_clinic_clinic_id: "clinic-a",
    custom_ai_clinic_mapping_version: "aci0147-billing-posting-v1",
  };
}

function postedPayment(name: string) {
  return {
    name,
    docstatus: 1 as const,
    party: paymentInput.customerCode,
    paid_amount: 40,
    custom_ai_clinic_operation_hash: erpNextBillingOperationHash({
      ...paymentInput,
      documentKind: "PAYMENT_ENTRY",
    }),
    custom_ai_clinic_payload_hash: erpNextPaymentPayloadHash(paymentInput),
    custom_ai_clinic_tenant_id: "tenant-a",
    custom_ai_clinic_clinic_id: "clinic-a",
    custom_ai_clinic_mapping_version: "aci0147-billing-posting-v1",
  };
}

describe("ErpNextRestBillingWriter", () => {
  it("creates and submits one scoped Sales Invoice, then confirms docstatus 1", async () => {
    const operationHash = erpNextBillingOperationHash({
      ...invoiceInput,
      documentKind: "SALES_INVOICE",
    });
    const payloadHash = erpNextInvoicePayloadHash(invoiceInput);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: { name: "ACC-SINV-2026-00001" } }),
      )
      .mockResolvedValueOnce(response(200, { data: { docstatus: 1 } }))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00001")] }),
      );

    await expect(writer(fetchImpl).postInvoice(invoiceInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: "ACC-SINV-2026-00001",
      grandTotalMinor: 10_000,
      outstandingMinor: 10_000,
      paidMinor: 0,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    const createBody = JSON.parse(
      String(fetchImpl.mock.calls[1]?.[1]?.body),
    ) as {
      customer: string;
      debit_to: string;
      custom_ai_clinic_operation_hash: string;
      custom_ai_clinic_payload_hash: string;
      items: Array<Record<string, unknown>>;
    };
    expect(createBody).toMatchObject({
      customer: "ACI0147-SYNTH-CUSTOMER",
      debit_to: "Debtors - ACS",
      custom_ai_clinic_operation_hash: operationHash,
      custom_ai_clinic_payload_hash: payloadHash,
    });
    expect(createBody.items[0]).toMatchObject({
      item_code: "ACI0147-SYNTH-CONSULT",
      qty: "1",
      rate: 100,
      income_account: "Sales - ACS",
    });
    expect(minorUnitsToYuanString(10_000)).toBe("100.00");
  });

  it("returns an existing submitted invoice without creating a duplicate", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00002")] }),
      );

    await expect(writer(fetchImpl).postInvoice(invoiceInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: "ACC-SINV-2026-00002",
      grandTotalMinor: 10_000,
      outstandingMinor: 10_000,
      paidMinor: 0,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects invoice idempotency reuse when the stored payload hash differs", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      response(200, {
        data: [
          {
            ...postedInvoice("ACC-SINV-2026-00003"),
            custom_ai_clinic_payload_hash: "f".repeat(64),
          },
        ],
      }),
    );

    await expect(writer(fetchImpl).postInvoice(invoiceInput)).resolves.toEqual({
      outcome: "REJECTED",
      kind: "SALES_INVOICE",
      rejectionCode: "IDEMPOTENCY_CONFLICT",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns UNKNOWN after a timeout without claiming an invoice mutation", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockRejectedValueOnce(new DOMException("aborted", "AbortError"));

    await expect(writer(fetchImpl).postInvoice(invoiceInput)).resolves.toEqual({
      outcome: "UNKNOWN",
      kind: "SALES_INVOICE",
    });
  });

  it("reconciles a submitted invoice after a timeout-after-success", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: { name: "ACC-SINV-2026-00006" } }),
      )
      .mockRejectedValueOnce(new DOMException("aborted", "AbortError"))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00006")] }),
      );
    const billingWriter = writer(fetchImpl);

    await expect(billingWriter.postInvoice(invoiceInput)).resolves.toEqual({
      outcome: "UNKNOWN",
      kind: "SALES_INVOICE",
    });
    await expect(billingWriter.queryInvoice(invoiceInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: "ACC-SINV-2026-00006",
      grandTotalMinor: 10_000,
      outstandingMinor: 10_000,
      paidMinor: 0,
    });
  });

  it("creates and submits an allocated Payment Entry against a posted invoice", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00001")] }),
      )
      .mockResolvedValueOnce(
        response(200, { data: { name: "ACC-PAY-2026-00001" } }),
      )
      .mockResolvedValueOnce(response(200, { data: { docstatus: 1 } }))
      .mockResolvedValueOnce(
        response(200, { data: [postedPayment("ACC-PAY-2026-00001")] }),
      );

    await expect(writer(fetchImpl).postPayment(paymentInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "PAYMENT_ENTRY",
      erpDocumentId: "ACC-PAY-2026-00001",
      paidMinor: 4_000,
    });

    const createBody = JSON.parse(
      String(fetchImpl.mock.calls[2]?.[1]?.body),
    ) as {
      payment_type: string;
      paid_amount: number;
      references: Array<Record<string, unknown>>;
    };
    expect(createBody).toMatchObject({
      payment_type: "Receive",
      paid_amount: 40,
    });
    expect(createBody.references[0]).toMatchObject({
      reference_doctype: "Sales Invoice",
      reference_name: "ACC-SINV-2026-00001",
      allocated_amount: 40,
    });
  });

  it("rejects overpay before creating a Payment Entry", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00001", 40)] }),
      );

    await expect(
      writer(fetchImpl).postPayment({ ...paymentInput, amountMinor: 4_001 }),
    ).resolves.toEqual({
      outcome: "REJECTED",
      kind: "PAYMENT_ENTRY",
      rejectionCode: "OVERPAY_FORBIDDEN",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("maps ERP over-allocation without exposing the exception body", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00001")] }),
      )
      .mockResolvedValueOnce(
        response(417, {
          exc_type: "ValidationError",
          message: "Allocated Amount cannot be greater than Outstanding Amount",
          exc: "sensitive ERP stack",
        }),
      )
      .mockResolvedValueOnce(response(200, { data: [] }));

    await expect(writer(fetchImpl).postPayment(paymentInput)).resolves.toEqual({
      outcome: "REJECTED",
      kind: "PAYMENT_ENTRY",
      rejectionCode: "OVERPAY_FORBIDDEN",
    });
  });

  it("fails closed when ERP returns a cross-scope invoice", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      response(200, {
        data: [
          {
            ...postedInvoice("ACC-SINV-2026-00004"),
            custom_ai_clinic_tenant_id: "tenant-b",
          },
        ],
      }),
    );

    await expect(writer(fetchImpl).postInvoice(invoiceInput)).rejects.toEqual(
      new ErpNextBillingWriteError(
        "ERPNEXT_BILLING_WRITE_INVALID_RESPONSE",
        false,
      ),
    );
  });

  it("queries a submitted payment without creating or submitting a document", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response(200, { data: [postedPayment("ACC-PAY-2026-00005")] }),
      );

    await expect(writer(fetchImpl).queryPayment(paymentInput)).resolves.toEqual(
      {
        outcome: "POSTED",
        kind: "PAYMENT_ENTRY",
        erpDocumentId: "ACC-PAY-2026-00005",
        paidMinor: 4_000,
      },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("GET");
  });
});
