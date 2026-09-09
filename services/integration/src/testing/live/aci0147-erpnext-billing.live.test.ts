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
  ErpBillingIdentity,
  ErpPaymentEntryInput,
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
  return process.env.ACI0147_LIVE_ERPNEXT === "true";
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
      "ACI-0147 live test requires ERPNEXT_LAB_ADMIN_PASSWORD from untracked .env.erpnext-lab.",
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
      `ACI-0147 synthetic ERP read failed with HTTP ${response.status}`,
    );
  }
  return (await response.json()) as unknown;
}

async function documentCount(
  lab: ReturnType<typeof requireLab>,
  doctype: "Sales Invoice" | "Payment Entry",
  identity: ErpBillingIdentity,
  kind: "SALES_INVOICE" | "PAYMENT_ENTRY",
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

describe.skipIf(!liveEnabled())(
  "ACI-0147 ERPNext synthetic billing posting",
  () => {
    it("posts invoice, partial payment, replay, reconcile, conflict and overpay", async () => {
      const lab = requireLab();
      const writer = new ErpNextRestBillingWriter(lab);
      const invoiceInput = invoice(`invoice-${randomUUID()}`);

      const postedInvoice = await writer.postInvoice(invoiceInput);
      expect(postedInvoice).toMatchObject({
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        grandTotalMinor: 10_000,
        outstandingMinor: 10_000,
        paidMinor: 0,
      });

      await expect(writer.postInvoice(invoiceInput)).resolves.toEqual(
        postedInvoice,
      );
      expect(
        await documentCount(
          lab,
          "Sales Invoice",
          invoiceInput,
          "SALES_INVOICE",
        ),
      ).toBe(1);
      await expect(writer.queryInvoice(invoiceInput)).resolves.toEqual(
        postedInvoice,
      );

      const paymentInput = payment(
        `payment-${randomUUID()}`,
        invoiceInput,
        4_000,
      );
      const postedPayment = await writer.postPayment(paymentInput);
      expect(postedPayment).toMatchObject({
        outcome: "POSTED",
        kind: "PAYMENT_ENTRY",
        paidMinor: 4_000,
      });
      await expect(writer.postPayment(paymentInput)).resolves.toEqual(
        postedPayment,
      );
      expect(
        await documentCount(
          lab,
          "Payment Entry",
          paymentInput,
          "PAYMENT_ENTRY",
        ),
      ).toBe(1);

      await expect(writer.queryInvoice(invoiceInput)).resolves.toMatchObject({
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        grandTotalMinor: 10_000,
        outstandingMinor: 6_000,
        paidMinor: 4_000,
      });

      await expect(
        writer.postInvoice({
          ...invoiceInput,
          lines: [{ ...invoiceInput.lines[0]!, unitAmountMinor: 8_000 }],
        }),
      ).resolves.toEqual({
        outcome: "REJECTED",
        kind: "SALES_INVOICE",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      });

      const overpay = await writer.postPayment(
        payment(`overpay-${randomUUID()}`, invoiceInput, 6_001),
      );
      expect(overpay).toEqual({
        outcome: "REJECTED",
        kind: "PAYMENT_ENTRY",
        rejectionCode: "OVERPAY_FORBIDDEN",
      });
      await expect(writer.queryInvoice(invoiceInput)).resolves.toMatchObject({
        outstandingMinor: 6_000,
        paidMinor: 4_000,
      });
    }, 45_000);
  },
);
