import { describe, expect, it, vi } from "vitest";
import { ErpNextBillingWriteError } from "../../ports/erpnext-billing-writer.js";
import {
  ErpNextRestBillingWriter,
  erpNextBillingOperationHash,
  erpNextInvoicePayloadHash,
  erpNextPaymentPayloadHash,
  erpNextRefundPayloadHash,
  erpNextExpensePayloadHash,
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

const refundInput = {
  ...paymentInput,
  correlationId: "correlation-3",
  sourceEventId: "billing:tenant-a:clinic-a:refund-live-01",
  idempotencyKey: "refund-live-01",
  amountMinor: 2_000,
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
    payment_type: "Receive" as const,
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

function postedRefund(name: string) {
  return {
    name,
    docstatus: 1 as const,
    party: refundInput.customerCode,
    paid_amount: 20,
    payment_type: "Pay" as const,
    custom_ai_clinic_operation_hash: erpNextBillingOperationHash({
      ...refundInput,
      documentKind: "PAYMENT_REFUND",
    }),
    custom_ai_clinic_payload_hash: erpNextRefundPayloadHash(refundInput),
    custom_ai_clinic_tenant_id: "tenant-a",
    custom_ai_clinic_clinic_id: "clinic-a",
    custom_ai_clinic_mapping_version: "aci0147-billing-posting-v1",
  };
}

function cancelledInvoice(name: string) {
  return {
    ...postedInvoice(name, 0),
    docstatus: 2 as const,
  };
}

function writerWithExpense(fetchImpl: typeof fetch) {
  return new ErpNextRestBillingWriter({
    baseUrl: "http://lab.localhost:8000",
    siteHost: "lab.localhost",
    apiKey: "synthetic-key",
    apiSecret: "synthetic-secret",
    company: "AI Clinic Synthetic",
    receivableAccount: "Debtors - ACS",
    incomeAccount: "Sales - ACS",
    cashAccount: "Cash - ACS",
    expenseAccount: "Operating Expenses - ACS",
    fetchImpl,
  });
}

const expenseInput: ErpExpenseEntryInput = {
  scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
  correlationId: "corr-exp-1",
  sourceEventId: "evt-exp-1",
  idempotencyKey: "chg-exp-1",
  currency: "CNY",
  businessDate: "2026-09-09",
  amountMinor: 2500,
  modeOfPayment: "Cash",
  category: "OFFICE_SUPPLIES",
  payee: "晨光文具",
  description: "门诊处方纸",
};

function postedJournalEntry(name: string) {
  return {
    name,
    docstatus: 1 as const,
    total_debit: 25,
    user_remark: "[OFFICE_SUPPLIES] 晨光文具: 门诊处方纸",
    custom_ai_clinic_operation_hash: erpNextBillingOperationHash({
      ...expenseInput,
      documentKind: "EXPENSE_VOUCHER",
    }),
    custom_ai_clinic_payload_hash: erpNextExpensePayloadHash(expenseInput),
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

  it("creates and submits an allocated Pay Payment Entry refund", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00001", 60)] }),
      )
      .mockResolvedValueOnce(
        response(200, { data: { name: "ACC-PAY-2026-00021" } }),
      )
      .mockResolvedValueOnce(response(200, { data: { docstatus: 1 } }))
      .mockResolvedValueOnce(
        response(200, { data: [postedRefund("ACC-PAY-2026-00021")] }),
      );

    await expect(writer(fetchImpl).postRefund(refundInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "PAYMENT_REFUND",
      erpDocumentId: "ACC-PAY-2026-00021",
      paidMinor: 2_000,
    });

    const createBody = JSON.parse(
      String(fetchImpl.mock.calls[2]?.[1]?.body),
    ) as {
      payment_type: string;
      paid_from: string;
      paid_to: string;
      paid_amount: number;
      references: Array<Record<string, unknown>>;
    };
    expect(createBody).toMatchObject({
      payment_type: "Pay",
      paid_from: "Cash - ACS",
      paid_to: "Debtors - ACS",
      paid_amount: 20,
    });
    expect(createBody.references[0]).toMatchObject({
      reference_doctype: "Sales Invoice",
      reference_name: "ACC-SINV-2026-00001",
      allocated_amount: 20,
    });
  });

  it("rejects over-refund before creating a Payment Entry", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00001", 60)] }),
      );

    await expect(
      writer(fetchImpl).postRefund({ ...refundInput, amountMinor: 4_001 }),
    ).resolves.toEqual({
      outcome: "REJECTED",
      kind: "PAYMENT_REFUND",
      rejectionCode: "OVER_REFUND_FORBIDDEN",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns an existing submitted refund without creating a duplicate", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response(200, { data: [postedRefund("ACC-PAY-2026-00022")] }),
      );

    await expect(writer(fetchImpl).postRefund(refundInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "PAYMENT_REFUND",
      erpDocumentId: "ACC-PAY-2026-00022",
      paidMinor: 2_000,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns UNKNOWN after a refund timeout without claiming a mutation", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00001", 60)] }),
      )
      .mockRejectedValueOnce(new DOMException("aborted", "AbortError"));

    await expect(writer(fetchImpl).postRefund(refundInput)).resolves.toEqual({
      outcome: "UNKNOWN",
      kind: "PAYMENT_REFUND",
    });
  });

  it("cancels an unpaid submitted invoice and confirms docstatus 2", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00031")] }),
      )
      .mockResolvedValueOnce(response(200, { data: { docstatus: 2 } }))
      .mockResolvedValueOnce(
        response(200, { data: cancelledInvoice("ACC-SINV-2026-00031") }),
      );

    await expect(writer(fetchImpl).voidInvoice(invoiceInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: "ACC-SINV-2026-00031",
      grandTotalMinor: 10_000,
      outstandingMinor: 0,
      paidMinor: 0,
    });
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("method/cancel");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("rejects void while net paid remains, without calling cancel", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response(200, { data: [postedInvoice("ACC-SINV-2026-00032", 60)] }),
      );

    await expect(writer(fetchImpl).voidInvoice(invoiceInput)).resolves.toEqual({
      outcome: "REJECTED",
      kind: "SALES_INVOICE",
      rejectionCode: "VOID_REQUIRES_FULL_REFUND",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("replays an already-cancelled invoice without a second mutation", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response(200, { data: [cancelledInvoice("ACC-SINV-2026-00033")] }),
      );

    await expect(writer(fetchImpl).voidInvoice(invoiceInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: "ACC-SINV-2026-00033",
      grandTotalMinor: 10_000,
      outstandingMinor: 0,
      paidMinor: 0,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it("queries a submitted refund without creating or submitting a document", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response(200, { data: [postedRefund("ACC-PAY-2026-00025")] }),
      );

    await expect(writer(fetchImpl).queryRefund(refundInput)).resolves.toEqual({
      outcome: "POSTED",
      kind: "PAYMENT_REFUND",
      erpDocumentId: "ACC-PAY-2026-00025",
      paidMinor: 2_000,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  const dailyCloseQuery = {
    scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
    correlationId: "correlation-daily-close",
    businessDate: "2026-09-09",
    clinicTimezone: "Asia/Shanghai",
    currency: "CNY" as const,
  };

  it("returns READY zeros for an empty scoped business date without writing", async () => {
    // 注意：每次调用都构造新的 Response（body 只能消费一次）。
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => response(200, { data: [] }));

    await expect(
      writer(fetchImpl).queryDailyClose(dailyCloseQuery),
    ).resolves.toMatchObject({
      outcome: "READY",
      businessDate: "2026-09-09",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      dailyCloseContractVersion: "aci0293-daily-close-v2",
      postedChargeTotalMinor: 0,
      postedChargeCount: 0,
      voidedChargeCount: 0,
      voidedChargeTotalMinor: 0,
      receivedTotalMinor: 0,
      outstandingTotalMinor: 0,
      refundTotalMinor: 0,
      varianceMinor: 0,
      varianceAdjusted: false,
      cashReceivedMinor: 0,
      cashRefundMinor: 0,
      cashExpenseMinor: 0,
      netCashDrawerMinor: 0,
      byPaymentMethod: [
        {
          method: "CASH",
          receivedMinor: 0,
          refundMinor: 0,
          netMinor: 0,
        },
        {
          method: "EXTERNAL_CONFIRMED",
          receivedMinor: 0,
          refundMinor: 0,
          netMinor: 0,
        },
      ],
      byServiceItem: [],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("Sales%20Invoice");
  });

  it("aggregates posted invoice, cash receive and refund without mutating ERP", async () => {
    const listedInvoice = {
      ...postedInvoice("ACC-SINV-2026-00041", 80),
      posting_date: "2026-09-09",
    };
    const detailedInvoice = {
      ...listedInvoice,
      items: [
        {
          item_code: "ACI0147-SYNTH-CONSULT",
          item_name: "Synthetic consult",
          amount: 100,
        },
      ],
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [listedInvoice] }))
      .mockResolvedValueOnce(
        response(200, {
          data: [
            { ...postedPayment("ACC-PAY-2026-00041"), mode_of_payment: "Cash" },
            { ...postedRefund("ACC-PAY-2026-00042"), mode_of_payment: "Cash" },
          ],
        }),
      )
      .mockResolvedValueOnce(response(200, { data: detailedInvoice }))
      // 维度二（自然日口径）：当日无独立于发票的现金流水
      .mockResolvedValueOnce(response(200, { data: [] }));

    await expect(
      writer(fetchImpl).queryDailyClose(dailyCloseQuery),
    ).resolves.toEqual({
      outcome: "READY",
      businessDate: "2026-09-09",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      dailyCloseContractVersion: "aci0293-daily-close-v2",
      postedChargeTotalMinor: 10_000,
      postedChargeCount: 1,
      voidedChargeCount: 0,
      voidedChargeTotalMinor: 0,
      receivedTotalMinor: 2_000,
      outstandingTotalMinor: 8_000,
      refundTotalMinor: 2_000,
      varianceMinor: 0,
      varianceAdjusted: false,
      cashReceivedMinor: 0,
      cashRefundMinor: 0,
      cashExpenseMinor: 0,
      netCashDrawerMinor: 0,
      byPaymentMethod: [
        {
          method: "CASH",
          receivedMinor: 4_000,
          refundMinor: 2_000,
          netMinor: 2_000,
        },
        {
          method: "EXTERNAL_CONFIRMED",
          receivedMinor: 0,
          refundMinor: 0,
          netMinor: 0,
        },
      ],
      byServiceItem: [
        {
          erpItemCode: "ACI0147-SYNTH-CONSULT",
          serviceName: "Synthetic consult",
          postedChargeTotalMinor: 10_000,
          postedChargeCount: 1,
        },
      ],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(
      fetchImpl.mock.calls.every((call) => call[1]?.method === "GET"),
    ).toBe(true);
  });

  it("counts voided invoices separately from posted totals", async () => {
    const listedPosted = {
      ...postedInvoice("ACC-SINV-2026-00051"),
      posting_date: "2026-09-09",
    };
    const listedVoided = {
      ...cancelledInvoice("ACC-SINV-2026-00052"),
      posting_date: "2026-09-09",
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response(200, { data: [listedPosted, listedVoided] }),
      )
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, {
          data: {
            ...listedPosted,
            items: [
              {
                item_code: "ACI0147-SYNTH-CONSULT",
                item_name: "Synthetic consult",
                amount: 100,
              },
            ],
          },
        }),
      )
      // 维度二（自然日口径）：当日无现金流水
      .mockResolvedValueOnce(response(200, { data: [] }));

    await expect(
      writer(fetchImpl).queryDailyClose(dailyCloseQuery),
    ).resolves.toMatchObject({
      outcome: "READY",
      postedChargeTotalMinor: 10_000,
      postedChargeCount: 1,
      voidedChargeCount: 1,
      voidedChargeTotalMinor: 10_000,
      receivedTotalMinor: 0,
      outstandingTotalMinor: 10_000,
      refundTotalMinor: 0,
      varianceAdjusted: false,
    });
  });

  it("aggregates natural-date cash flow by posting_date across business days", async () => {
    // VR-029303 修复 #4：T 日开具发票、T+1 日发生现金付款/支出 → 查询 T+1 日结时，
    // 维度一（业务日）为空，维度二（自然日）按 posting_date 正确归集现金流量。
    const closeQueryT1 = { ...dailyCloseQuery, businessDate: "2026-09-10" };
    const fetchImpl = vi
      .fn<typeof fetch>()
      // 维度一：T+1 无业务日发票
      .mockResolvedValueOnce(response(200, { data: [] }))
      // 维度二：T+1 posting_date 的现金收付
      .mockResolvedValueOnce(
        response(200, {
          data: [
            { ...postedPayment("ACC-PAY-2026-00071"), mode_of_payment: "Cash" },
          ],
        }),
      )
      // 维度二：T+1 posting_date 的现金支出凭证
      .mockResolvedValueOnce(
        response(200, { data: [postedJournalEntry("ACC-JV-2026-00071")] }),
      );

    const result =
      await writerWithExpense(fetchImpl).queryDailyClose(closeQueryT1);
    expect(result).toMatchObject({
      outcome: "READY",
      businessDate: "2026-09-10",
      postedChargeTotalMinor: 0,
      postedChargeCount: 0,
      cashReceivedMinor: 4_000,
      cashRefundMinor: 0,
      cashExpenseMinor: 2_500,
      // 4000 - 0 - 2500
      netCashDrawerMinor: 1_500,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("Payment%20Entry");
    expect(String(fetchImpl.mock.calls[2]?.[0])).toContain("Journal%20Entry");
  });

  it("reconciles a raced Journal Entry after a 4xx expense create via findExpense", async () => {
    // VR-029303 修复 #5：支出创建返回 4xx 但 ERP 侧已落账时，
    // 必须按 Journal Entry（findExpense）核对，不得误查 Payment Entry 导致误判 REJECTED。
    const raced = postedJournalEntry("ACC-JV-2026-00081");
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(response(400, { message: "Bad request" }))
      .mockResolvedValueOnce(response(200, { data: [raced] }));

    await expect(
      writerWithExpense(fetchImpl).postExpense(expenseInput),
    ).resolves.toEqual({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "ACC-JV-2026-00081",
      paidMinor: 2_500,
      grandTotalMinor: 2_500,
    });
    // 第三次调用必须是 Journal Entry 查询（而非 Payment Entry）
    expect(String(fetchImpl.mock.calls[2]?.[0])).toContain("Journal%20Entry");
    expect(String(fetchImpl.mock.calls[2]?.[0])).not.toContain(
      "Payment%20Entry",
    );
  });

  it("fails closed when a listed invoice belongs to another tenant", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      response(200, {
        data: [
          {
            ...postedInvoice("ACC-SINV-2026-00061"),
            custom_ai_clinic_tenant_id: "tenant-b",
            posting_date: "2026-09-09",
          },
        ],
      }),
    );

    await expect(
      writer(fetchImpl).queryDailyClose(dailyCloseQuery),
    ).rejects.toEqual(
      new ErpNextBillingWriteError(
        "ERPNEXT_BILLING_WRITE_INVALID_RESPONSE",
        false,
      ),
    );
  });

  it("returns UNKNOWN after a daily-close timeout without fabricating totals", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));

    await expect(
      writer(fetchImpl).queryDailyClose(dailyCloseQuery),
    ).resolves.toEqual({ outcome: "UNKNOWN" });
  });
  it("fails closed when expenseAccount is not configured on postExpense, queryExpense, voidExpense", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const unconfiguredWriter = writer(fetchImpl);
    await expect(unconfiguredWriter.postExpense(expenseInput)).rejects.toEqual(
      new ErpNextBillingWriteError("ERPNEXT_BILLING_WRITE_UNAVAILABLE", false),
    );
    await expect(unconfiguredWriter.queryExpense(expenseInput)).rejects.toEqual(
      new ErpNextBillingWriteError("ERPNEXT_BILLING_WRITE_UNAVAILABLE", false),
    );
    await expect(unconfiguredWriter.voidExpense(expenseInput)).rejects.toEqual(
      new ErpNextBillingWriteError("ERPNEXT_BILLING_WRITE_UNAVAILABLE", false),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("creates and submits a Journal Entry for postExpense and confirms docstatus 1", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(200, { data: [] }))
      .mockResolvedValueOnce(
        response(200, { data: { name: "ACC-JV-2026-00001" } }),
      )
      .mockResolvedValueOnce(response(200, {}))
      .mockResolvedValueOnce(
        response(200, { data: [postedJournalEntry("ACC-JV-2026-00001")] }),
      );

    const receipt =
      await writerWithExpense(fetchImpl).postExpense(expenseInput);
    expect(receipt).toEqual({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "ACC-JV-2026-00001",
      paidMinor: 2500,
      grandTotalMinor: 2500,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(fetchImpl.mock.calls[1]?.[1]?.method).toBe("POST");
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("Journal%20Entry");
    const sentBody = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
    expect(sentBody.voucher_type).toBe("Journal Entry");
    expect(sentBody.accounts).toHaveLength(2);
    expect(sentBody.accounts[0].account).toBe("Operating Expenses - ACS");
    expect(sentBody.accounts[0].debit_in_account_currency).toBe(25);
    expect(sentBody.accounts[1].account).toBe("Cash - ACS");
    expect(sentBody.accounts[1].credit_in_account_currency).toBe(25);
  });

  it("returns existing submitted Journal Entry on idempotent replay without duplicate create", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response(200, { data: [postedJournalEntry("ACC-JV-2026-00001")] }),
      );

    const receipt =
      await writerWithExpense(fetchImpl).postExpense(expenseInput);
    expect(receipt).toEqual({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "ACC-JV-2026-00001",
      paidMinor: 2500,
      grandTotalMinor: 2500,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it("cancels a submitted Journal Entry for voidExpense and confirms docstatus 2", async () => {
    const cancelledEntry = {
      ...postedJournalEntry("ACC-JV-2026-00001"),
      docstatus: 2 as const,
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response(200, { data: [postedJournalEntry("ACC-JV-2026-00001")] }),
      )
      .mockResolvedValueOnce(response(200, {}))
      .mockResolvedValueOnce(response(200, { data: cancelledEntry }));

    const receipt =
      await writerWithExpense(fetchImpl).voidExpense(expenseInput);
    expect(receipt).toEqual({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "ACC-JV-2026-00001",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("method/cancel");
  });

  it("queries a submitted Journal Entry via queryExpense without creating documents", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response(200, { data: [postedJournalEntry("ACC-JV-2026-00001")] }),
      );

    const receipt =
      await writerWithExpense(fetchImpl).queryExpense(expenseInput);
    expect(receipt).toEqual({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "ACC-JV-2026-00001",
      paidMinor: 2500,
      grandTotalMinor: 2500,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
