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
  ErpDailyCloseQueryInput,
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
  return process.env.ACI0149_LIVE_ERPNEXT === "true";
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
      "ACI-0149 live test requires ERPNEXT_LAB_ADMIN_PASSWORD from untracked .env.erpnext-lab.",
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
      `ACI-0149 synthetic ERP read failed with HTTP ${response.status}`,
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

function invoice(
  key: string,
  scope: ErpSalesInvoiceInput["scope"],
): ErpSalesInvoiceInput {
  return {
    scope,
    correlationId: randomUUID(),
    sourceEventId: `billing:${scope.tenantId}:${scope.clinicId}:${key}`,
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
    sourceEventId: `billing:${invoiceInput.scope.tenantId}:${invoiceInput.scope.clinicId}:${key}`,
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

function dailyCloseQuery(
  scope: ErpSalesInvoiceInput["scope"],
  businessDate: string,
): ErpDailyCloseQueryInput {
  return {
    scope,
    correlationId: randomUUID(),
    businessDate,
    clinicTimezone: "Asia/Shanghai",
    currency: "CNY",
  };
}

describe.skipIf(!liveEnabled())(
  "ACI-0149 ERPNext synthetic daily close aggregation",
  () => {
    it("aggregates posted invoice, payment and refund without a second mutation", async () => {
      const lab = requireLab();
      const billingWriter = new ErpNextRestBillingWriter(lab);
      const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
      const scope = {
        tenantId: `tenant${suffix}`,
        clinicId: `clinic${suffix}`,
      };

      await expect(
        billingWriter.queryDailyClose(dailyCloseQuery(scope, "2026-01-01")),
      ).resolves.toMatchObject({
        outcome: "READY",
        postedChargeCount: 0,
        postedChargeTotalMinor: 0,
        receivedTotalMinor: 0,
        outstandingTotalMinor: 0,
        refundTotalMinor: 0,
        varianceMinor: 0,
        varianceAdjusted: false,
      });

      const paidInvoice = invoice(`invoice-${randomUUID()}`, scope);
      await expect(
        billingWriter.postInvoice(paidInvoice),
      ).resolves.toMatchObject({
        outcome: "POSTED",
        grandTotalMinor: 10_000,
        outstandingMinor: 10_000,
      });
      await expect(
        billingWriter.postPayment(
          payment(`payment-${randomUUID()}`, paidInvoice, 4_000),
        ),
      ).resolves.toMatchObject({ outcome: "POSTED", paidMinor: 4_000 });
      await expect(
        billingWriter.postRefund(
          refund(`refund-${randomUUID()}`, paidInvoice, 2_000),
        ),
      ).resolves.toMatchObject({ outcome: "POSTED", paidMinor: 2_000 });

      const closeQuery = dailyCloseQuery(scope, "2026-09-09");
      const summary = await billingWriter.queryDailyClose(closeQuery);
      expect(summary).toMatchObject({
        outcome: "READY",
        postedChargeTotalMinor: 10_000,
        postedChargeCount: 1,
        voidedChargeCount: 0,
        receivedTotalMinor: 2_000,
        outstandingTotalMinor: 8_000,
        refundTotalMinor: 2_000,
        varianceMinor: 0,
        varianceAdjusted: false,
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
      });
      await expect(billingWriter.queryDailyClose(closeQuery)).resolves.toEqual(
        summary,
      );
      expect(
        await documentCount(lab, "Sales Invoice", paidInvoice, "SALES_INVOICE"),
      ).toBe(1);

      const otherScope = {
        tenantId: `tenant${suffix}x`,
        clinicId: `clinic${suffix}x`,
      };
      await expect(
        billingWriter.postInvoice(invoice(`other-${randomUUID()}`, otherScope)),
      ).resolves.toMatchObject({ outcome: "POSTED" });
      await expect(billingWriter.queryDailyClose(closeQuery)).resolves.toEqual(
        summary,
      );

      const unpaid = invoice(`unpaid-${randomUUID()}`, scope);
      await expect(billingWriter.postInvoice(unpaid)).resolves.toMatchObject({
        outcome: "POSTED",
        paidMinor: 0,
      });
      await expect(billingWriter.voidInvoice(unpaid)).resolves.toMatchObject({
        outcome: "POSTED",
      });
      await expect(
        billingWriter.queryDailyClose(closeQuery),
      ).resolves.toMatchObject({
        outcome: "READY",
        postedChargeCount: 1,
        postedChargeTotalMinor: 10_000,
        voidedChargeCount: 1,
        voidedChargeTotalMinor: 10_000,
        receivedTotalMinor: 2_000,
        outstandingTotalMinor: 8_000,
        refundTotalMinor: 2_000,
        varianceAdjusted: false,
      });
    }, 90_000);
  },
);
