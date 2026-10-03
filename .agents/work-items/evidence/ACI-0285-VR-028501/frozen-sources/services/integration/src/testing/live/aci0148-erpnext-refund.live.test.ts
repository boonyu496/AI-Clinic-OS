import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ErpNextRestBillingWriter,
  erpNextBillingOperationHash,
} from "../../adapters/erpnext/erpnext-rest-billing-writer.js";
import type {
  ErpBillingDocumentKind,
  ErpBillingIdentity,
  ErpPaymentEntryInput,
  ErpRefundEntryInput,
  ErpSalesInvoiceInput,
} from "../../ports/erpnext-billing-writer.js";

function loadErpnextLabEnv(): void {
  const file = resolve(process.cwd(), "../../.env.erpnext-lab");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    process.env[line.slice(0, separator)] = line.slice(separator + 1);
  }
}

loadErpnextLabEnv();

function liveEnabled(): boolean {
  return process.env.ACI0148_LIVE_ERPNEXT === "true";
}

function createLoopbackFetch(): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : String(input),
    );
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const body = typeof init?.body === "string" ? init.body : undefined;
    return await new Promise<Response>((resolveResponse, reject) => {
      const request = httpRequest(
        {
          host: "127.0.0.1",
          port: url.port || 80,
          path: `${url.pathname}${url.search}`,
          method: init?.method ?? "GET",
          headers,
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => {
            const responseHeaders = new Headers();
            for (const [key, value] of Object.entries(response.headers)) {
              if (typeof value === "string") responseHeaders.set(key, value);
              else if (Array.isArray(value)) {
                responseHeaders.set(key, value.join(", "));
              }
            }
            resolveResponse(
              new Response(Buffer.concat(chunks), {
                status: response.statusCode ?? 0,
                headers: responseHeaders,
              }),
            );
          });
        },
      );
      request.on("error", reject);
      init?.signal?.addEventListener("abort", () => request.destroy());
      if (body) request.write(body);
      request.end();
    });
  }) as typeof fetch;
}

function requireLab() {
  const adminPassword = process.env.ERPNEXT_LAB_ADMIN_PASSWORD;
  if (!adminPassword) {
    throw new Error(
      "ACI-0148 live test requires ERPNEXT_LAB_ADMIN_PASSWORD from untracked .env.erpnext-lab.",
    );
  }
  const port = process.env.ERPNEXT_LAB_HTTP_PORT ?? "8104";
  const siteHost = process.env.ERPNEXT_LAB_SITE ?? "lab.localhost";
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    siteHost,
    company: process.env.ERPNEXT_LAB_COMPANY ?? "AI Clinic Synthetic",
    receivableAccount:
      process.env.ERPNEXT_LAB_RECEIVABLE_ACCOUNT ?? "Debtors - ACS",
    incomeAccount: process.env.ERPNEXT_LAB_INCOME_ACCOUNT ?? "Sales - ACS",
    cashAccount: process.env.ERPNEXT_LAB_CASH_ACCOUNT ?? "Cash - ACS",
    apiKey: "aci0147lab",
    apiSecret: createHash("sha256")
      .update(`aci0147-api:${adminPassword}`)
      .digest("hex"),
    fetchImpl: createLoopbackFetch(),
  };
}

async function erpGet(
  lab: ReturnType<typeof requireLab>,
  path: string,
): Promise<unknown> {
  const response = await lab.fetchImpl(new URL(path, lab.baseUrl), {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `token ${lab.apiKey}:${lab.apiSecret}`,
      Host: lab.siteHost,
    },
  });
  if (!response.ok) {
    throw new Error(
      `ACI-0148 synthetic ERP read failed with HTTP ${response.status}`,
    );
  }
  return (await response.json()) as unknown;
}

async function documentCount(
  lab: ReturnType<typeof requireLab>,
  doctype: "Sales Invoice" | "Payment Entry",
  identity: ErpBillingIdentity,
  kind: ErpBillingDocumentKind,
): Promise<number> {
  const path =
    doctype === "Sales Invoice"
      ? "/api/resource/Sales%20Invoice"
      : "/api/resource/Payment%20Entry";
  const params = new URLSearchParams({
    fields: JSON.stringify(["name"]),
    filters: JSON.stringify([
      [
        doctype,
        "custom_ai_clinic_operation_hash",
        "=",
        erpNextBillingOperationHash({ ...identity, documentKind: kind }),
      ],
    ]),
    limit_page_length: "2",
  });
  const body = (await erpGet(lab, `${path}?${params}`)) as {
    data?: unknown[];
  };
  return body.data?.length ?? 0;
}

function invoice(key: string): ErpSalesInvoiceInput {
  return {
    scope: { tenantId: "tenant-lab", clinicId: "clinic-lab" },
    correlationId: randomUUID(),
    sourceEventId: `billing:tenant-lab:clinic-lab:${key}`,
    idempotencyKey: key,
    customerCode: "ACI0147-SYNTH-CUSTOMER",
    currency: "CNY",
    businessDate: "2026-09-09",
    lines: [
      {
        erpItemCode: "ACI0147-SYNTH-CONSULT",
        quantityDecimal: "1",
        unitAmountMinor: 10_000,
      },
    ],
  };
}

function payment(
  key: string,
  invoiceInput: ErpSalesInvoiceInput,
  amountMinor: number,
): ErpPaymentEntryInput {
  return {
    scope: invoiceInput.scope,
    correlationId: randomUUID(),
    sourceEventId: `billing:tenant-lab:clinic-lab:${key}`,
    idempotencyKey: key,
    customerCode: invoiceInput.customerCode,
    currency: "CNY",
    businessDate: invoiceInput.businessDate,
    amountMinor,
    modeOfPayment: "Cash",
    invoiceSourceEventId: invoiceInput.sourceEventId,
    invoiceIdempotencyKey: invoiceInput.idempotencyKey,
  };
}

function refund(
  key: string,
  invoiceInput: ErpSalesInvoiceInput,
  amountMinor: number,
): ErpRefundEntryInput {
  return payment(key, invoiceInput, amountMinor);
}

describe.skipIf(!liveEnabled())(
  "ACI-0148 ERPNext synthetic billing refund and void",
  () => {
    it("posts partial refund, rejects over-refund, voids unpaid invoice and blocks paid void", async () => {
      const lab = requireLab();
      const writer = new ErpNextRestBillingWriter(lab);
      const paidInvoice = invoice(`invoice-${randomUUID()}`);

      await expect(writer.postInvoice(paidInvoice)).resolves.toMatchObject({
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        grandTotalMinor: 10_000,
        outstandingMinor: 10_000,
        paidMinor: 0,
      });

      const paymentInput = payment(
        `payment-${randomUUID()}`,
        paidInvoice,
        4_000,
      );
      await expect(writer.postPayment(paymentInput)).resolves.toMatchObject({
        outcome: "POSTED",
        kind: "PAYMENT_ENTRY",
        paidMinor: 4_000,
      });

      const refundInput = refund(`refund-${randomUUID()}`, paidInvoice, 2_000);
      const postedRefund = await writer.postRefund(refundInput);
      expect(postedRefund).toMatchObject({
        outcome: "POSTED",
        kind: "PAYMENT_REFUND",
        paidMinor: 2_000,
      });
      await expect(writer.postRefund(refundInput)).resolves.toEqual(
        postedRefund,
      );
      expect(
        await documentCount(
          lab,
          "Payment Entry",
          refundInput,
          "PAYMENT_REFUND",
        ),
      ).toBe(1);
      await expect(writer.queryRefund(refundInput)).resolves.toEqual(
        postedRefund,
      );
      await expect(writer.queryInvoice(paidInvoice)).resolves.toMatchObject({
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        grandTotalMinor: 10_000,
        outstandingMinor: 8_000,
        paidMinor: 2_000,
      });

      await expect(
        writer.postRefund({ ...refundInput, amountMinor: 2_001 }),
      ).resolves.toEqual({
        outcome: "REJECTED",
        kind: "PAYMENT_REFUND",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      });
      await expect(
        writer.postRefund(
          refund(`over-refund-${randomUUID()}`, paidInvoice, 2_001),
        ),
      ).resolves.toEqual({
        outcome: "REJECTED",
        kind: "PAYMENT_REFUND",
        rejectionCode: "OVER_REFUND_FORBIDDEN",
      });
      await expect(writer.queryInvoice(paidInvoice)).resolves.toMatchObject({
        outstandingMinor: 8_000,
        paidMinor: 2_000,
      });

      await expect(writer.voidInvoice(paidInvoice)).resolves.toEqual({
        outcome: "REJECTED",
        kind: "SALES_INVOICE",
        rejectionCode: "VOID_REQUIRES_FULL_REFUND",
      });

      const remainder = refund(
        `refund-rest-${randomUUID()}`,
        paidInvoice,
        2_000,
      );
      await expect(writer.postRefund(remainder)).resolves.toMatchObject({
        outcome: "POSTED",
        kind: "PAYMENT_REFUND",
        paidMinor: 2_000,
      });
      await expect(writer.queryInvoice(paidInvoice)).resolves.toMatchObject({
        outstandingMinor: 10_000,
        paidMinor: 0,
      });

      const voided = await writer.voidInvoice(paidInvoice);
      expect(voided).toMatchObject({
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        erpDocumentId: expect.any(String),
        paidMinor: 0,
      });
      await expect(writer.voidInvoice(paidInvoice)).resolves.toMatchObject({
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        erpDocumentId: voided.erpDocumentId,
      });
      expect(
        await documentCount(lab, "Sales Invoice", paidInvoice, "SALES_INVOICE"),
      ).toBe(1);

      const unpaidInvoice = invoice(`unpaid-${randomUUID()}`);
      await expect(writer.postInvoice(unpaidInvoice)).resolves.toMatchObject({
        outcome: "POSTED",
        paidMinor: 0,
      });
      await expect(writer.voidInvoice(unpaidInvoice)).resolves.toMatchObject({
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        paidMinor: 0,
      });
    }, 90_000);
  },
);
