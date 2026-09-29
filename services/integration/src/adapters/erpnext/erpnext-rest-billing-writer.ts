import { createHash } from "node:crypto";
import { z } from "zod";
import {
  erpNextBillingMappingVersion,
  erpNextDailyCloseContractVersion,
  ErpNextBillingWriteError,
  type ErpBillingDocumentKind,
  type ErpBillingIdentity,
  type ErpBillingQueryInput,
  type ErpBillingReceipt,
  type ErpBillingRejectionCode,
  type ErpDailyClosePaymentMethod,
  type ErpDailyCloseQueryInput,
  type ErpDailyCloseResult,
  type ErpExpenseEntryInput,
  type ErpNextBillingWriter,
  type ErpPaymentEntryInput,
  type ErpRefundEntryInput,
  type ErpSalesInvoiceInput,
} from "../../ports/erpnext-billing-writer.js";

const SALES_INVOICE_PATH = "/api/resource/Sales%20Invoice";
const PAYMENT_ENTRY_PATH = "/api/resource/Payment%20Entry";
const JOURNAL_ENTRY_PATH = "/api/resource/Journal%20Entry";
const MAPPING_VERSION = erpNextBillingMappingVersion;

const nonEmpty = z.string().trim().min(1).max(140);
const scopeSchema = z.strictObject({
  tenantId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
  clinicId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
});
const identitySchema = z.strictObject({
  scope: scopeSchema,
  correlationId: nonEmpty,
  sourceEventId: z.string().trim().min(1).max(512),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._:-]{8,128}$/),
});
const quantityDecimalSchema = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/)
  .refine((value) => !/^0(?:\.0+)?$/.test(value));
const invoiceLineSchema = z.strictObject({
  erpItemCode: nonEmpty,
  quantityDecimal: quantityDecimalSchema,
  unitAmountMinor: z.number().int().safe().min(0),
});
const invoiceInputSchema = identitySchema.extend({
  customerCode: nonEmpty,
  currency: z.literal("CNY"),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lines: z.array(invoiceLineSchema).min(1).max(20),
});
const paymentInputSchema = identitySchema.extend({
  customerCode: nonEmpty,
  currency: z.literal("CNY"),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountMinor: z.number().int().safe().min(1),
  modeOfPayment: z.literal("Cash"),
  invoiceSourceEventId: z.string().trim().min(1).max(512),
  invoiceIdempotencyKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._:-]{8,128}$/),
});

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const invoiceItemSchema = z.object({
  item_code: nonEmpty,
  item_name: z.string().trim().min(1).max(140).optional(),
  amount: z.unknown(),
});
const invoiceRecordSchema = z.object({
  name: nonEmpty,
  docstatus: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  customer: nonEmpty,
  currency: z.literal("CNY"),
  grand_total: z.unknown(),
  outstanding_amount: z.unknown(),
  posting_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  custom_ai_clinic_operation_hash: hashSchema,
  custom_ai_clinic_payload_hash: hashSchema,
  custom_ai_clinic_tenant_id: nonEmpty,
  custom_ai_clinic_clinic_id: nonEmpty,
  custom_ai_clinic_mapping_version: z.literal(MAPPING_VERSION),
  items: z.array(invoiceItemSchema).optional(),
});
const paymentRecordSchema = z.object({
  name: nonEmpty,
  docstatus: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  party: nonEmpty,
  paid_amount: z.unknown(),
  payment_type: z.enum(["Receive", "Pay"]).optional(),
  mode_of_payment: z.string().trim().min(1).max(140).optional(),
  custom_ai_clinic_operation_hash: hashSchema,
  custom_ai_clinic_payload_hash: hashSchema,
  custom_ai_clinic_tenant_id: nonEmpty,
  custom_ai_clinic_clinic_id: nonEmpty,
  custom_ai_clinic_mapping_version: z.literal(MAPPING_VERSION),
});
const dailyCloseQuerySchema = z.strictObject({
  scope: scopeSchema,
  correlationId: nonEmpty,
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  clinicTimezone: z.string().trim().min(1).max(64),
  currency: z.literal("CNY"),
});
const DAILY_CLOSE_PAGE_LIMIT = 500;
const dailyCloseListResponseSchema = z.object({
  data: z.array(z.unknown()).max(DAILY_CLOSE_PAGE_LIMIT),
});
type SalesInvoiceRecord = z.infer<typeof invoiceRecordSchema>;
type PaymentEntryRecord = z.infer<typeof paymentRecordSchema>;

const listResponseSchema = z.object({
  data: z.array(z.unknown()).max(2),
});
const createResponseSchema = z.object({
  data: z.object({ name: nonEmpty }),
});

const journalEntryRecordSchema = z.object({
  name: nonEmpty,
  docstatus: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  total_debit: z.union([z.number(), z.string()]).optional(),
  user_remark: z.string().optional(),
  custom_ai_clinic_operation_hash: hashSchema.optional(),
  custom_ai_clinic_payload_hash: hashSchema.optional(),
  custom_ai_clinic_tenant_id: nonEmpty.optional(),
  custom_ai_clinic_clinic_id: nonEmpty.optional(),
  custom_ai_clinic_mapping_version: z.literal(MAPPING_VERSION).optional(),
});
type JournalEntryRecord = z.infer<typeof journalEntryRecordSchema>;

const expenseInputSchema = z.object({
  scope: scopeSchema,
  correlationId: nonEmpty,
  sourceEventId: nonEmpty,
  idempotencyKey: nonEmpty,
  currency: z.literal("CNY"),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountMinor: z.number().int().positive(),
  modeOfPayment: z.literal("Cash"),
  category: nonEmpty,
  payee: nonEmpty,
  description: z.string(),
});

export function erpNextExpensePayloadHash(input: ErpExpenseEntryInput): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        currency: input.currency,
        businessDate: input.businessDate,
        amountMinor: input.amountMinor,
        modeOfPayment: input.modeOfPayment,
        category: input.category,
        payee: input.payee,
        description: input.description,
      }),
    )
    .digest("hex");
}

export interface ErpNextRestBillingWriterOptions {
  expenseAccount?: string;
  baseUrl: string;
  siteHost: string;
  apiKey: string;
  apiSecret: string;
  company: string;
  receivableAccount: string;
  incomeAccount: string;
  cashAccount: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface HttpResult {
  status: number;
  ok: boolean;
  body?: unknown;
}

type QueryResult<T> =
  { state: "FOUND"; document: T } | { state: "MISSING" } | { state: "UNKNOWN" };

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function invalidInput(): ErpNextBillingWriteError {
  return new ErpNextBillingWriteError(
    "ERPNEXT_BILLING_WRITE_INVALID_INPUT",
    false,
  );
}

function invalidResponse(): ErpNextBillingWriteError {
  return new ErpNextBillingWriteError(
    "ERPNEXT_BILLING_WRITE_INVALID_RESPONSE",
    false,
  );
}

export function minorUnitsToYuanString(minor: number): string {
  if (!Number.isInteger(minor) || minor < 0 || !Number.isSafeInteger(minor)) {
    throw invalidInput();
  }
  const yuan = Math.trunc(minor / 100);
  const fen = minor % 100;
  return `${yuan}.${fen.toString().padStart(2, "0")}`;
}

export function yuanJsonAmount(minor: number): number {
  const text = minorUnitsToYuanString(minor);
  const parsed = Number(text);
  if (
    !Number.isFinite(parsed) ||
    minorUnitsToYuanString(Math.round(parsed * 100)) !== text
  ) {
    throw invalidInput();
  }
  return parsed;
}

export function erpAmountToMinorUnits(value: unknown): number | undefined {
  let text: string;
  if (typeof value === "string") {
    text = value.trim();
  } else if (typeof value === "number" && Number.isFinite(value)) {
    text = value.toFixed(2);
    if (Math.abs(Number(text) - value) > 1e-8) return undefined;
  } else {
    return undefined;
  }
  const match = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(text);
  if (!match) return undefined;
  const whole = Number(match[1]);
  const frac = Number((match[2] ?? "0").padEnd(2, "0"));
  if (!Number.isInteger(whole) || !Number.isInteger(frac) || frac > 99) {
    return undefined;
  }
  const minor = whole * 100 + frac;
  return Number.isSafeInteger(minor) ? minor : undefined;
}

export function erpNextBillingOperationHash(
  input: Pick<
    ErpBillingQueryInput,
    "scope" | "sourceEventId" | "idempotencyKey"
  > & { documentKind: ErpBillingDocumentKind },
): string {
  return sha256({
    documentKind: input.documentKind,
    tenantId: input.scope.tenantId,
    clinicId: input.scope.clinicId,
    sourceEventId: input.sourceEventId,
    idempotencyKey: input.idempotencyKey,
  });
}

export function erpNextInvoicePayloadHash(input: ErpSalesInvoiceInput): string {
  const lines = [...input.lines]
    .map((line) => ({ ...line }))
    .sort((left, right) =>
      JSON.stringify(left).localeCompare(JSON.stringify(right)),
    );
  return sha256({
    documentKind: "SALES_INVOICE",
    customerCode: input.customerCode,
    currency: input.currency,
    businessDate: input.businessDate,
    lines,
  });
}

export function erpNextPaymentPayloadHash(input: ErpPaymentEntryInput): string {
  return sha256({
    documentKind: "PAYMENT_ENTRY",
    customerCode: input.customerCode,
    currency: input.currency,
    businessDate: input.businessDate,
    amountMinor: input.amountMinor,
    modeOfPayment: input.modeOfPayment,
    invoiceSourceEventId: input.invoiceSourceEventId,
    invoiceIdempotencyKey: input.invoiceIdempotencyKey,
  });
}

export function erpNextRefundPayloadHash(input: ErpRefundEntryInput): string {
  return sha256({
    documentKind: "PAYMENT_REFUND",
    customerCode: input.customerCode,
    currency: input.currency,
    businessDate: input.businessDate,
    amountMinor: input.amountMinor,
    modeOfPayment: input.modeOfPayment,
    invoiceSourceEventId: input.invoiceSourceEventId,
    invoiceIdempotencyKey: input.invoiceIdempotencyKey,
  });
}

function diagnosticStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(diagnosticStrings);
  if (!value || typeof value !== "object") return [];
  return Object.values(value as Record<string, unknown>).flatMap(
    diagnosticStrings,
  );
}

function rejectionFrom(
  body: unknown,
  kind: ErpBillingDocumentKind,
): ErpBillingRejectionCode | undefined {
  if (!valueIsRecord(body)) return undefined;
  const source = body;
  const diagnostic = [
    source.exc_type,
    source.exception,
    source.message,
    source._server_messages,
    source.errors,
  ]
    .flatMap(diagnosticStrings)
    .join(" ")
    .toUpperCase();
  if (
    kind === "SALES_INVOICE" &&
    (diagnostic.includes("CANNOT CANCEL") ||
      diagnostic.includes("LINKED WITH") ||
      diagnostic.includes("PAYMENT ENTRY") ||
      diagnostic.includes("ALREADY PAID"))
  ) {
    return "VOID_REQUIRES_FULL_REFUND";
  }
  if (
    diagnostic.includes("ALLOCATED AMOUNT CANNOT BE GREATER") ||
    diagnostic.includes("GREATER THAN OUTSTANDING") ||
    diagnostic.includes("OVERPAYMENT") ||
    diagnostic.includes("PAID AMOUNT CANNOT BE GREATER")
  ) {
    return kind === "PAYMENT_REFUND"
      ? "OVER_REFUND_FORBIDDEN"
      : "OVERPAY_FORBIDDEN";
  }
  return undefined;
}

function valueIsRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function mapModeOfPayment(
  value: string | undefined,
): ErpDailyClosePaymentMethod | undefined {
  if (value === "Cash") return "CASH";
  return undefined;
}

function addMinor(left: number, right: number): number {
  const next = left + right;
  if (!Number.isSafeInteger(next) || next < 0) throw invalidResponse();
  return next;
}

function customFields(
  operationHash: string,
  payloadHash: string,
  input: ErpBillingIdentity,
) {
  return {
    custom_ai_clinic_operation_hash: operationHash,
    custom_ai_clinic_payload_hash: payloadHash,
    custom_ai_clinic_tenant_id: input.scope.tenantId,
    custom_ai_clinic_clinic_id: input.scope.clinicId,
    custom_ai_clinic_mapping_version: MAPPING_VERSION,
    custom_ai_clinic_correlation_id: input.correlationId,
  };
}

export class ErpNextRestBillingWriter implements ErpNextBillingWriter {
  private readonly baseUrl: URL;
  private readonly siteHost: string;
  private readonly authorization: string;
  private readonly company: string;
  private readonly receivableAccount: string;
  private readonly incomeAccount: string;
  private readonly cashAccount: string;
  private readonly expenseAccount: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ErpNextRestBillingWriterOptions) {
    const parsed = z
      .strictObject({
        baseUrl: z.string().url(),
        siteHost: nonEmpty,
        apiKey: nonEmpty,
        apiSecret: nonEmpty,
        company: nonEmpty,
        receivableAccount: nonEmpty,
        incomeAccount: nonEmpty,
        cashAccount: nonEmpty,
        expenseAccount: nonEmpty.optional(),
        timeoutMs: z.number().int().min(100).max(60_000).default(10_000),
      })
      .safeParse({
        baseUrl: options.baseUrl,
        siteHost: options.siteHost,
        apiKey: options.apiKey,
        apiSecret: options.apiSecret,
        company: options.company,
        receivableAccount: options.receivableAccount,
        incomeAccount: options.incomeAccount,
        cashAccount: options.cashAccount,
        timeoutMs: options.timeoutMs ?? 10_000,
        ...(options.expenseAccount !== undefined
          ? { expenseAccount: options.expenseAccount }
          : {}),
      });
    if (!parsed.success) throw invalidInput();
    this.baseUrl = new URL(parsed.data.baseUrl);
    this.siteHost = parsed.data.siteHost;
    this.authorization = `token ${parsed.data.apiKey}:${parsed.data.apiSecret}`;
    this.company = parsed.data.company;
    this.receivableAccount = parsed.data.receivableAccount;
    this.incomeAccount = parsed.data.incomeAccount;
    this.cashAccount = parsed.data.cashAccount;
    this.expenseAccount = options.expenseAccount
      ? nonEmpty.parse(options.expenseAccount)
      : undefined;
    this.timeoutMs = parsed.data.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async postInvoice(
    rawInput: ErpSalesInvoiceInput,
  ): Promise<ErpBillingReceipt> {
    const parsed = invoiceInputSchema.safeParse(rawInput);
    if (!parsed.success) throw invalidInput();
    const input = parsed.data;
    const payloadHash = erpNextInvoicePayloadHash(input);
    const existing = await this.findInvoice(input);
    if (existing.state === "UNKNOWN") return this.unknown("SALES_INVOICE");
    if (existing.state === "FOUND") {
      return await this.finishInvoice(input, existing.document, payloadHash);
    }

    const created = await this.request(SALES_INVOICE_PATH, {
      method: "POST",
      body: JSON.stringify(this.invoiceBody(input, payloadHash)),
    });
    if (!created) return this.unknown("SALES_INVOICE");
    if (!created.ok) {
      return await this.handleWriteFailure(
        "SALES_INVOICE",
        created,
        input,
        payloadHash,
      );
    }
    const createdDocument = createResponseSchema.safeParse(created.body);
    if (!createdDocument.success) throw invalidResponse();
    return await this.submitAndConfirmInvoice(
      input,
      createdDocument.data.data.name,
      payloadHash,
    );
  }

  async queryInvoice(
    rawInput: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined> {
    const parsed = identitySchema.safeParse(this.identityOf(rawInput));
    if (!parsed.success) throw invalidInput();
    const result = await this.findInvoice(parsed.data);
    if (result.state === "MISSING") return undefined;
    if (result.state === "UNKNOWN") return this.unknown("SALES_INVOICE");
    return this.invoiceReceipt(result.document);
  }

  async postPayment(
    rawInput: ErpPaymentEntryInput,
  ): Promise<ErpBillingReceipt> {
    const parsed = paymentInputSchema.safeParse(rawInput);
    if (!parsed.success) throw invalidInput();
    const input = parsed.data;
    const payloadHash = erpNextPaymentPayloadHash(input);
    const existing = await this.findPayment(input);
    if (existing.state === "UNKNOWN") return this.unknown("PAYMENT_ENTRY");
    if (existing.state === "FOUND") {
      return await this.finishPayment(input, existing.document, payloadHash);
    }

    const invoice = await this.findInvoice({
      scope: input.scope,
      correlationId: input.correlationId,
      sourceEventId: input.invoiceSourceEventId,
      idempotencyKey: input.invoiceIdempotencyKey,
    });
    if (invoice.state === "UNKNOWN") return this.unknown("PAYMENT_ENTRY");
    if (invoice.state === "MISSING" || invoice.document.docstatus !== 1) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_ENTRY",
        rejectionCode: "INVOICE_NOT_POSTED",
      };
    }
    const outstandingMinor = erpAmountToMinorUnits(
      invoice.document.outstanding_amount,
    );
    if (outstandingMinor === undefined) throw invalidResponse();
    if (input.amountMinor > outstandingMinor) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_ENTRY",
        rejectionCode: "OVERPAY_FORBIDDEN",
      };
    }

    const created = await this.request(PAYMENT_ENTRY_PATH, {
      method: "POST",
      body: JSON.stringify(
        this.paymentBody(input, invoice.document, payloadHash),
      ),
    });
    if (!created) return this.unknown("PAYMENT_ENTRY");
    if (!created.ok) {
      return await this.handleWriteFailure(
        "PAYMENT_ENTRY",
        created,
        input,
        payloadHash,
      );
    }
    const createdDocument = createResponseSchema.safeParse(created.body);
    if (!createdDocument.success) throw invalidResponse();
    return await this.submitAndConfirmPayment(
      input,
      createdDocument.data.data.name,
      payloadHash,
    );
  }

  async queryPayment(
    rawInput: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined> {
    const parsed = identitySchema.safeParse(this.identityOf(rawInput));
    if (!parsed.success) throw invalidInput();
    const result = await this.findPayment(parsed.data);
    if (result.state === "MISSING") return undefined;
    if (result.state === "UNKNOWN") return this.unknown("PAYMENT_ENTRY");
    return this.paymentReceipt(result.document);
  }

  async postRefund(rawInput: ErpRefundEntryInput): Promise<ErpBillingReceipt> {
    const parsed = paymentInputSchema.safeParse(rawInput);
    if (!parsed.success) throw invalidInput();
    const input = parsed.data;
    const payloadHash = erpNextRefundPayloadHash(input);
    const existing = await this.findRefund(input);
    if (existing.state === "UNKNOWN") return this.unknown("PAYMENT_REFUND");
    if (existing.state === "FOUND") {
      return await this.finishRefund(input, existing.document, payloadHash);
    }

    const invoice = await this.findInvoice({
      scope: input.scope,
      correlationId: input.correlationId,
      sourceEventId: input.invoiceSourceEventId,
      idempotencyKey: input.invoiceIdempotencyKey,
    });
    if (invoice.state === "UNKNOWN") return this.unknown("PAYMENT_REFUND");
    if (invoice.state === "MISSING" || invoice.document.docstatus !== 1) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_REFUND",
        rejectionCode: "INVOICE_NOT_POSTED",
      };
    }
    const paidMinor = this.invoicePaidMinor(invoice.document);
    if (paidMinor === undefined) throw invalidResponse();
    if (input.amountMinor > paidMinor) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_REFUND",
        rejectionCode: "OVER_REFUND_FORBIDDEN",
      };
    }

    const created = await this.request(PAYMENT_ENTRY_PATH, {
      method: "POST",
      body: JSON.stringify(
        this.refundBody(input, invoice.document, payloadHash),
      ),
    });
    if (!created) return this.unknown("PAYMENT_REFUND");
    if (!created.ok) {
      return await this.handleWriteFailure(
        "PAYMENT_REFUND",
        created,
        input,
        payloadHash,
      );
    }
    const createdDocument = createResponseSchema.safeParse(created.body);
    if (!createdDocument.success) throw invalidResponse();
    return await this.submitAndConfirmRefund(
      input,
      createdDocument.data.data.name,
      payloadHash,
    );
  }

  async queryRefund(
    rawInput: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined> {
    const parsed = identitySchema.safeParse(this.identityOf(rawInput));
    if (!parsed.success) throw invalidInput();
    const result = await this.findRefund(parsed.data);
    if (result.state === "MISSING") return undefined;
    if (result.state === "UNKNOWN") return this.unknown("PAYMENT_REFUND");
    return this.refundReceipt(result.document);
  }

  async voidInvoice(rawInput: ErpBillingIdentity): Promise<ErpBillingReceipt> {
    const parsed = identitySchema.safeParse(this.identityOf(rawInput));
    if (!parsed.success) throw invalidInput();
    const existing = await this.findInvoice(parsed.data);
    if (existing.state === "UNKNOWN") return this.unknown("SALES_INVOICE");
    if (existing.state === "MISSING") {
      return {
        outcome: "REJECTED",
        kind: "SALES_INVOICE",
        rejectionCode: "INVOICE_NOT_POSTED",
      };
    }
    return await this.finishVoid(existing.document);
  }

  async postExpense(
    rawInput: ErpExpenseEntryInput,
  ): Promise<ErpBillingReceipt> {
    if (!this.expenseAccount) {
      throw new ErpNextBillingWriteError(
        "ERPNEXT_BILLING_WRITE_UNAVAILABLE",
        false,
      );
    }
    const parsed = expenseInputSchema.safeParse(rawInput);
    if (!parsed.success) throw invalidInput();
    const input = parsed.data;
    const payloadHash = erpNextExpensePayloadHash(input);
    const existing = await this.findExpense(input);
    if (existing.state === "UNKNOWN") return this.unknown("EXPENSE_VOUCHER");
    if (existing.state === "FOUND") {
      return await this.finishExpense(input, existing.document, payloadHash);
    }

    const created = await this.request(JOURNAL_ENTRY_PATH, {
      method: "POST",
      body: JSON.stringify(this.expenseBody(input, payloadHash)),
    });
    if (!created) return this.unknown("EXPENSE_VOUCHER");
    if (!created.ok) {
      return await this.handleWriteFailure(
        "EXPENSE_VOUCHER",
        created,
        input,
        payloadHash,
      );
    }
    const createdDocument = createResponseSchema.safeParse(created.body);
    if (!createdDocument.success) throw invalidResponse();
    return await this.submitAndConfirmExpense(
      input,
      createdDocument.data.data.name,
      payloadHash,
    );
  }

  async queryExpense(
    rawInput: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined> {
    if (!this.expenseAccount) {
      throw new ErpNextBillingWriteError(
        "ERPNEXT_BILLING_WRITE_UNAVAILABLE",
        false,
      );
    }
    const parsed = identitySchema.safeParse(this.identityOf(rawInput));
    if (!parsed.success) throw invalidInput();
    const existing = await this.findExpense(parsed.data);
    if (existing.state === "UNKNOWN") return this.unknown("EXPENSE_VOUCHER");
    if (existing.state === "MISSING") return undefined;
    if (existing.document.docstatus === 1) {
      return this.expenseReceipt(existing.document);
    }
    if (existing.document.docstatus === 2) {
      return { outcome: "REJECTED", kind: "EXPENSE_VOUCHER" };
    }
    return this.unknown("EXPENSE_VOUCHER");
  }

  async voidExpense(rawInput: ErpBillingIdentity): Promise<ErpBillingReceipt> {
    if (!this.expenseAccount) {
      throw new ErpNextBillingWriteError(
        "ERPNEXT_BILLING_WRITE_UNAVAILABLE",
        false,
      );
    }
    const parsed = identitySchema.safeParse(this.identityOf(rawInput));
    if (!parsed.success) throw invalidInput();
    const existing = await this.findExpense(parsed.data);
    if (existing.state === "UNKNOWN") return this.unknown("EXPENSE_VOUCHER");
    if (existing.state === "MISSING") {
      return { outcome: "REJECTED", kind: "EXPENSE_VOUCHER" };
    }
    if (existing.document.docstatus === 2) {
      return this.voidedExpenseReceipt(existing.document);
    }
    if (existing.document.docstatus !== 1) {
      return this.unknown("EXPENSE_VOUCHER");
    }
    return await this.cancelAndConfirmExpense(existing.document.name);
  }

  async queryDailyClose(
    rawInput: ErpDailyCloseQueryInput,
  ): Promise<ErpDailyCloseResult> {
    const parsed = dailyCloseQuerySchema.safeParse(rawInput);
    if (!parsed.success) throw invalidInput();
    const input = parsed.data;
    const invoices = await this.listInvoicesForBusinessDate(input);
    if (invoices.state === "UNKNOWN") return { outcome: "UNKNOWN" };
    const posted = invoices.documents.filter((row) => row.docstatus === 1);
    const voided = invoices.documents.filter((row) => row.docstatus === 2);
    const scopedNames = [...posted, ...voided].map((row) => row.name);
    const payments =
      scopedNames.length === 0
        ? { state: "FOUND" as const, documents: [] }
        : await this.listPaymentsForInvoices(input, scopedNames);
    if (payments.state === "UNKNOWN") return { outcome: "UNKNOWN" };

    let postedChargeTotalMinor = 0;
    let outstandingTotalMinor = 0;
    let voidedChargeTotalMinor = 0;
    const byServiceItem = new Map<
      string,
      {
        erpItemCode: string;
        serviceName: string;
        postedChargeTotalMinor: number;
        postedChargeCount: number;
      }
    >();

    for (const invoice of posted) {
      const grand = erpAmountToMinorUnits(invoice.grand_total);
      const outstanding = erpAmountToMinorUnits(invoice.outstanding_amount);
      if (grand === undefined || outstanding === undefined) {
        throw invalidResponse();
      }
      if (outstanding > grand) throw invalidResponse();
      postedChargeTotalMinor = addMinor(postedChargeTotalMinor, grand);
      outstandingTotalMinor = addMinor(outstandingTotalMinor, outstanding);
      const detailed = await this.findDocumentByName(invoice.name);
      if (detailed.state === "UNKNOWN") return { outcome: "UNKNOWN" };
      if (detailed.state !== "FOUND") throw invalidResponse();
      const items = detailed.document.items ?? [];
      if (items.length === 0) throw invalidResponse();
      for (const item of items) {
        const amount = erpAmountToMinorUnits(item.amount);
        if (amount === undefined) throw invalidResponse();
        const existing = byServiceItem.get(item.item_code);
        const serviceName = item.item_name ?? item.item_code;
        if (existing) {
          existing.postedChargeTotalMinor = addMinor(
            existing.postedChargeTotalMinor,
            amount,
          );
          existing.postedChargeCount += 1;
        } else {
          byServiceItem.set(item.item_code, {
            erpItemCode: item.item_code,
            serviceName,
            postedChargeTotalMinor: amount,
            postedChargeCount: 1,
          });
        }
      }
    }

    for (const invoice of voided) {
      const grand = erpAmountToMinorUnits(invoice.grand_total);
      if (grand === undefined) throw invalidResponse();
      voidedChargeTotalMinor = addMinor(voidedChargeTotalMinor, grand);
    }

    const methodTotals: Record<
      ErpDailyClosePaymentMethod,
      { receivedMinor: number; refundMinor: number }
    > = {
      CASH: { receivedMinor: 0, refundMinor: 0 },
      EXTERNAL_CONFIRMED: { receivedMinor: 0, refundMinor: 0 },
    };

    for (const payment of payments.documents) {
      const method = mapModeOfPayment(payment.mode_of_payment);
      if (!method) throw invalidResponse();
      const amount = erpAmountToMinorUnits(payment.paid_amount);
      if (amount === undefined) throw invalidResponse();
      if (payment.payment_type === "Receive") {
        methodTotals[method].receivedMinor = addMinor(
          methodTotals[method].receivedMinor,
          amount,
        );
      } else if (payment.payment_type === "Pay") {
        methodTotals[method].refundMinor = addMinor(
          methodTotals[method].refundMinor,
          amount,
        );
      } else {
        throw invalidResponse();
      }
    }

    const refundTotalMinor = addMinor(
      methodTotals.CASH.refundMinor,
      methodTotals.EXTERNAL_CONFIRMED.refundMinor,
    );

    // 维度二（收付实现制 / 资金自然日口径，VR-029303 修复 #4）：
    // 按 ERP posting_date（非收费单业务日）聚合当日实际现金流量，
    // 解决跨日收费单在次日发生现金支付/退款时钱箱无法正确归集的缺陷。
    // 任一查询未决 → 整个日结 UNKNOWN，绝不返回失真钱箱金额。
    const cashPayments = await this.listPaymentsForPostingDate(input);
    if (cashPayments.state === "UNKNOWN") return { outcome: "UNKNOWN" };
    const cashExpenses = await this.listExpensesForPostingDate(input);
    if (cashExpenses.state === "UNKNOWN") return { outcome: "UNKNOWN" };

    let cashReceivedMinor = 0;
    let cashRefundMinor = 0;
    for (const payment of cashPayments.documents) {
      const method = mapModeOfPayment(payment.mode_of_payment);
      if (method !== "CASH") {
        // 钱箱只统计现金；非现金支付不属于钱箱流量，直接跳过。
        // 无法识别的 mode_of_payment 视为脏数据，fail-closed。
        if (!method) throw invalidResponse();
        continue;
      }
      const amount = erpAmountToMinorUnits(payment.paid_amount);
      if (amount === undefined) throw invalidResponse();
      if (payment.payment_type === "Receive") {
        cashReceivedMinor = addMinor(cashReceivedMinor, amount);
      } else if (payment.payment_type === "Pay") {
        cashRefundMinor = addMinor(cashRefundMinor, amount);
      } else {
        throw invalidResponse();
      }
    }

    let cashExpenseMinor = 0;
    for (const journal of cashExpenses.documents) {
      const amount = erpAmountToMinorUnits(journal.total_debit);
      if (amount === undefined) throw invalidResponse();
      cashExpenseMinor = addMinor(cashExpenseMinor, amount);
    }

    const netCashDrawerMinor =
      cashReceivedMinor - cashRefundMinor - cashExpenseMinor;
    if (!Number.isSafeInteger(netCashDrawerMinor)) throw invalidResponse();
    const receivedTotalMinor = postedChargeTotalMinor - outstandingTotalMinor;
    if (!Number.isSafeInteger(receivedTotalMinor) || receivedTotalMinor < 0) {
      throw invalidResponse();
    }
    const varianceMinor =
      postedChargeTotalMinor - receivedTotalMinor - outstandingTotalMinor;

    return {
      outcome: "READY",
      businessDate: input.businessDate,
      clinicTimezone: input.clinicTimezone,
      currency: "CNY",
      dailyCloseContractVersion: erpNextDailyCloseContractVersion,
      postedChargeTotalMinor,
      postedChargeCount: posted.length,
      voidedChargeCount: voided.length,
      voidedChargeTotalMinor,
      receivedTotalMinor,
      outstandingTotalMinor,
      refundTotalMinor,
      varianceMinor,
      varianceAdjusted: false,
      cashReceivedMinor,
      cashRefundMinor,
      cashExpenseMinor,
      netCashDrawerMinor,
      byPaymentMethod: (["CASH", "EXTERNAL_CONFIRMED"] as const).map(
        (method) => ({
          method,
          receivedMinor: methodTotals[method].receivedMinor,
          refundMinor: methodTotals[method].refundMinor,
          netMinor:
            methodTotals[method].receivedMinor -
            methodTotals[method].refundMinor,
        }),
      ),
      byServiceItem: [...byServiceItem.values()],
    };
  }

  private identityOf(input: ErpBillingIdentity): ErpBillingIdentity {
    return {
      scope: input.scope,
      correlationId: input.correlationId,
      sourceEventId: input.sourceEventId,
      idempotencyKey: input.idempotencyKey,
    };
  }

  private unknown(kind: ErpBillingDocumentKind): ErpBillingReceipt {
    return { outcome: "UNKNOWN", kind };
  }

  private async finishInvoice(
    input: ErpSalesInvoiceInput,
    document: SalesInvoiceRecord,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    if (document.custom_ai_clinic_payload_hash !== payloadHash) {
      return {
        outcome: "REJECTED",
        kind: "SALES_INVOICE",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.customer !== input.customerCode) {
      return {
        outcome: "REJECTED",
        kind: "SALES_INVOICE",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.docstatus === 0) {
      return await this.submitAndConfirmInvoice(
        input,
        document.name,
        payloadHash,
      );
    }
    return this.invoiceReceipt(document);
  }

  private async finishPayment(
    input: ErpPaymentEntryInput,
    document: PaymentEntryRecord,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    if (document.custom_ai_clinic_payload_hash !== payloadHash) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_ENTRY",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.party !== input.customerCode) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_ENTRY",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.docstatus === 0) {
      return await this.submitAndConfirmPayment(
        input,
        document.name,
        payloadHash,
      );
    }
    return this.paymentReceipt(document);
  }

  private async finishRefund(
    input: ErpRefundEntryInput,
    document: PaymentEntryRecord,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    if (document.custom_ai_clinic_payload_hash !== payloadHash) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_REFUND",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.party !== input.customerCode) {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_REFUND",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.payment_type && document.payment_type !== "Pay") {
      return {
        outcome: "REJECTED",
        kind: "PAYMENT_REFUND",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.docstatus === 0) {
      return await this.submitAndConfirmRefund(
        input,
        document.name,
        payloadHash,
      );
    }
    return this.refundReceipt(document);
  }

  private async finishVoid(
    document: SalesInvoiceRecord,
  ): Promise<ErpBillingReceipt> {
    if (document.docstatus === 2) {
      return this.voidedInvoiceReceipt(document);
    }
    if (document.docstatus !== 1) {
      return this.unknown("SALES_INVOICE");
    }
    const paidMinor = this.invoicePaidMinor(document);
    if (paidMinor === undefined) throw invalidResponse();
    if (paidMinor > 0) {
      return {
        outcome: "REJECTED",
        kind: "SALES_INVOICE",
        rejectionCode: "VOID_REQUIRES_FULL_REFUND",
      };
    }
    return await this.cancelAndConfirmInvoice(document.name);
  }

  private invoiceReceipt(document: SalesInvoiceRecord): ErpBillingReceipt {
    if (document.docstatus === 1) {
      const grandTotalMinor = erpAmountToMinorUnits(document.grand_total);
      const outstandingMinor = erpAmountToMinorUnits(
        document.outstanding_amount,
      );
      if (grandTotalMinor === undefined || outstandingMinor === undefined) {
        throw invalidResponse();
      }
      return {
        outcome: "POSTED",
        kind: "SALES_INVOICE",
        erpDocumentId: document.name,
        grandTotalMinor,
        outstandingMinor,
        paidMinor: grandTotalMinor - outstandingMinor,
      };
    }
    if (document.docstatus === 2) {
      return { outcome: "REJECTED", kind: "SALES_INVOICE" };
    }
    return this.unknown("SALES_INVOICE");
  }

  private paymentReceipt(document: PaymentEntryRecord): ErpBillingReceipt {
    return this.postedPaymentReceipt(document, "PAYMENT_ENTRY");
  }

  private refundReceipt(document: PaymentEntryRecord): ErpBillingReceipt {
    return this.postedPaymentReceipt(document, "PAYMENT_REFUND");
  }

  private postedPaymentReceipt(
    document: PaymentEntryRecord,
    kind: Extract<ErpBillingDocumentKind, "PAYMENT_ENTRY" | "PAYMENT_REFUND">,
  ): ErpBillingReceipt {
    if (document.docstatus === 1) {
      const paidMinor = erpAmountToMinorUnits(document.paid_amount);
      if (paidMinor === undefined) throw invalidResponse();
      return {
        outcome: "POSTED",
        kind,
        erpDocumentId: document.name,
        paidMinor,
      };
    }
    if (document.docstatus === 2) {
      return { outcome: "REJECTED", kind };
    }
    return this.unknown(kind);
  }

  private voidedInvoiceReceipt(
    document: SalesInvoiceRecord,
  ): ErpBillingReceipt {
    const grandTotalMinor = erpAmountToMinorUnits(document.grand_total);
    return {
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: document.name,
      ...(grandTotalMinor === undefined
        ? {}
        : {
            grandTotalMinor,
            outstandingMinor: 0,
            paidMinor: 0,
          }),
    };
  }

  private invoicePaidMinor(document: SalesInvoiceRecord): number | undefined {
    const grandTotalMinor = erpAmountToMinorUnits(document.grand_total);
    const outstandingMinor = erpAmountToMinorUnits(document.outstanding_amount);
    if (grandTotalMinor === undefined || outstandingMinor === undefined) {
      return undefined;
    }
    const paidMinor = grandTotalMinor - outstandingMinor;
    return Number.isSafeInteger(paidMinor) && paidMinor >= 0
      ? paidMinor
      : undefined;
  }

  private async submitAndConfirmInvoice(
    input: ErpSalesInvoiceInput,
    documentId: string,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    return await this.submitAndConfirm(
      "SALES_INVOICE",
      "Sales Invoice",
      documentId,
      async () => this.findInvoice(input),
      (document) => this.finishInvoice(input, document, payloadHash),
    );
  }

  private async submitAndConfirmPayment(
    input: ErpPaymentEntryInput,
    documentId: string,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    return await this.submitAndConfirm(
      "PAYMENT_ENTRY",
      "Payment Entry",
      documentId,
      async () => this.findPayment(input),
      (document) => this.finishPayment(input, document, payloadHash),
    );
  }

  private async submitAndConfirmRefund(
    input: ErpRefundEntryInput,
    documentId: string,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    return await this.submitAndConfirm(
      "PAYMENT_REFUND",
      "Payment Entry",
      documentId,
      async () => this.findRefund(input),
      (document) => this.finishRefund(input, document, payloadHash),
    );
  }

  private async cancelAndConfirmInvoice(
    documentId: string,
  ): Promise<ErpBillingReceipt> {
    const cancelPath = `/api/v2/document/${encodeURIComponent("Sales Invoice")}/${encodeURIComponent(documentId)}/method/cancel`;
    const cancelled = await this.request(cancelPath, {
      method: "POST",
      body: "{}",
    });
    if (!cancelled) return this.unknown("SALES_INVOICE");
    if (!cancelled.ok) {
      const reconciled = await this.findDocumentByName(documentId);
      if (reconciled.state === "UNKNOWN") return this.unknown("SALES_INVOICE");
      if (reconciled.state === "FOUND") {
        if (reconciled.document.docstatus === 2) {
          return this.voidedInvoiceReceipt(reconciled.document);
        }
        const rejectionCode = rejectionFrom(cancelled.body, "SALES_INVOICE");
        if (rejectionCode) {
          return { outcome: "REJECTED", kind: "SALES_INVOICE", rejectionCode };
        }
      }
      if (cancelled.status >= 500) return this.unknown("SALES_INVOICE");
      if (cancelled.status === 401 || cancelled.status === 403) {
        throw new ErpNextBillingWriteError(
          "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const confirmed = await this.findDocumentByName(documentId);
    if (confirmed.state !== "FOUND") return this.unknown("SALES_INVOICE");
    if (confirmed.document.docstatus !== 2)
      return this.unknown("SALES_INVOICE");
    return this.voidedInvoiceReceipt(confirmed.document);
  }

  private async submitAndConfirm<T extends { docstatus: 0 | 1 | 2 }>(
    kind: ErpBillingDocumentKind,
    doctype: "Sales Invoice" | "Payment Entry" | "Journal Entry",
    documentId: string,
    find: () => Promise<QueryResult<T>>,
    finish: (document: T) => Promise<ErpBillingReceipt>,
  ): Promise<ErpBillingReceipt> {
    const submitPath = `/api/v2/document/${encodeURIComponent(doctype)}/${encodeURIComponent(documentId)}/method/submit`;
    const submitted = await this.request(submitPath, {
      method: "POST",
      body: "{}",
    });
    if (!submitted) return this.unknown(kind);
    if (!submitted.ok) {
      const reconciled = await find();
      if (reconciled.state === "UNKNOWN") return this.unknown(kind);
      if (reconciled.state === "FOUND" && reconciled.document.docstatus === 1) {
        return await finish(reconciled.document);
      }
      const rejectionCode = rejectionFrom(submitted.body, kind);
      if (rejectionCode) {
        return { outcome: "REJECTED", kind, rejectionCode };
      }
      if (submitted.status >= 500) return this.unknown(kind);
      if (submitted.status === 401 || submitted.status === 403) {
        throw new ErpNextBillingWriteError(
          "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const confirmed = await find();
    if (confirmed.state !== "FOUND") return this.unknown(kind);
    return await finish(confirmed.document);
  }

  private async handleWriteFailure(
    kind: ErpBillingDocumentKind,
    created: HttpResult,
    input: ErpBillingIdentity,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    if (created.status >= 500) return this.unknown(kind);
    const raced =
      kind === "SALES_INVOICE"
        ? await this.findInvoice(input)
        : kind === "PAYMENT_REFUND"
          ? await this.findRefund(input)
          : kind === "EXPENSE_VOUCHER"
            ? await this.findExpense(input)
            : await this.findPayment(input);
    if (raced.state === "UNKNOWN") return this.unknown(kind);
    if (raced.state === "FOUND") {
      if (kind === "SALES_INVOICE") {
        return await this.finishInvoice(
          input as ErpSalesInvoiceInput,
          raced.document as SalesInvoiceRecord,
          payloadHash,
        );
      }
      if (kind === "PAYMENT_REFUND") {
        return await this.finishRefund(
          input as ErpRefundEntryInput,
          raced.document as PaymentEntryRecord,
          payloadHash,
        );
      }
      // VR-029303 修复 #5：支出凭证必须查 Journal Entry（findExpense），
      // 误查 Payment Entry 会把"ERP 已落账"误判为 REJECTED，诱导换键重试。
      if (kind === "EXPENSE_VOUCHER") {
        return await this.finishExpense(
          input as ErpExpenseEntryInput,
          raced.document as JournalEntryRecord,
          payloadHash,
        );
      }
      return await this.finishPayment(
        input as ErpPaymentEntryInput,
        raced.document as PaymentEntryRecord,
        payloadHash,
      );
    }
    const rejectionCode = rejectionFrom(created.body, kind);
    if (rejectionCode) return { outcome: "REJECTED", kind, rejectionCode };
    if (created.status === 401 || created.status === 403) {
      throw new ErpNextBillingWriteError(
        "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
        false,
      );
    }
    throw invalidResponse();
  }

  private invoiceBody(input: ErpSalesInvoiceInput, payloadHash: string) {
    const operationHash = erpNextBillingOperationHash({
      ...input,
      documentKind: "SALES_INVOICE",
    });
    return {
      company: this.company,
      customer: input.customerCode,
      posting_date: input.businessDate,
      due_date: input.businessDate,
      currency: input.currency,
      conversion_rate: 1,
      debit_to: this.receivableAccount,
      remarks: `[AI Clinic OS] operation_sha256=${operationHash} mapping=${MAPPING_VERSION}`,
      ...customFields(operationHash, payloadHash, input),
      items: [...input.lines]
        .sort((left, right) =>
          JSON.stringify(left).localeCompare(JSON.stringify(right)),
        )
        .map((line) => ({
          item_code: line.erpItemCode,
          qty: line.quantityDecimal,
          rate: yuanJsonAmount(line.unitAmountMinor),
          income_account: this.incomeAccount,
        })),
    };
  }

  private paymentBody(
    input: ErpPaymentEntryInput,
    invoice: SalesInvoiceRecord,
    payloadHash: string,
  ) {
    const operationHash = erpNextBillingOperationHash({
      ...input,
      documentKind: "PAYMENT_ENTRY",
    });
    const outstandingMinor = erpAmountToMinorUnits(invoice.outstanding_amount);
    const grandTotalMinor = erpAmountToMinorUnits(invoice.grand_total);
    if (outstandingMinor === undefined || grandTotalMinor === undefined) {
      throw invalidResponse();
    }
    const amount = yuanJsonAmount(input.amountMinor);
    const outstanding = yuanJsonAmount(outstandingMinor);
    const grandTotal = yuanJsonAmount(grandTotalMinor);
    return {
      company: this.company,
      payment_type: "Receive",
      party_type: "Customer",
      party: input.customerCode,
      posting_date: input.businessDate,
      paid_from: this.receivableAccount,
      paid_to: this.cashAccount,
      paid_from_account_type: "Receivable",
      paid_to_account_type: "Cash",
      paid_from_account_currency: "CNY",
      paid_to_account_currency: "CNY",
      paid_amount: amount,
      received_amount: amount,
      source_exchange_rate: 1,
      target_exchange_rate: 1,
      mode_of_payment: input.modeOfPayment,
      reference_no: operationHash.slice(0, 16),
      reference_date: input.businessDate,
      remarks: `[AI Clinic OS] operation_sha256=${operationHash} mapping=${MAPPING_VERSION}`,
      ...customFields(operationHash, payloadHash, input),
      references: [
        {
          reference_doctype: "Sales Invoice",
          reference_name: invoice.name,
          total_amount: grandTotal,
          outstanding_amount: outstanding,
          allocated_amount: amount,
        },
      ],
    };
  }

  private refundBody(
    input: ErpRefundEntryInput,
    invoice: SalesInvoiceRecord,
    payloadHash: string,
  ) {
    const operationHash = erpNextBillingOperationHash({
      ...input,
      documentKind: "PAYMENT_REFUND",
    });
    const outstandingMinor = erpAmountToMinorUnits(invoice.outstanding_amount);
    const grandTotalMinor = erpAmountToMinorUnits(invoice.grand_total);
    if (outstandingMinor === undefined || grandTotalMinor === undefined) {
      throw invalidResponse();
    }
    const amount = yuanJsonAmount(input.amountMinor);
    const outstanding = yuanJsonAmount(outstandingMinor);
    const grandTotal = yuanJsonAmount(grandTotalMinor);
    return {
      company: this.company,
      payment_type: "Pay",
      party_type: "Customer",
      party: input.customerCode,
      posting_date: input.businessDate,
      paid_from: this.cashAccount,
      paid_to: this.receivableAccount,
      paid_from_account_type: "Cash",
      paid_to_account_type: "Receivable",
      paid_from_account_currency: "CNY",
      paid_to_account_currency: "CNY",
      paid_amount: amount,
      received_amount: amount,
      source_exchange_rate: 1,
      target_exchange_rate: 1,
      mode_of_payment: input.modeOfPayment,
      reference_no: operationHash.slice(0, 16),
      reference_date: input.businessDate,
      remarks: `[AI Clinic OS] operation_sha256=${operationHash} mapping=${MAPPING_VERSION}`,
      ...customFields(operationHash, payloadHash, input),
      references: [
        {
          reference_doctype: "Sales Invoice",
          reference_name: invoice.name,
          total_amount: grandTotal,
          outstanding_amount: outstanding,
          allocated_amount: amount,
        },
      ],
    };
  }

  private async listInvoicesForBusinessDate(
    input: ErpDailyCloseQueryInput,
  ): Promise<
    { state: "FOUND"; documents: SalesInvoiceRecord[] } | { state: "UNKNOWN" }
  > {
    return await this.listDailyCloseDocuments(
      SALES_INVOICE_PATH,
      "Sales Invoice",
      [
        "name",
        "docstatus",
        "customer",
        "currency",
        "grand_total",
        "outstanding_amount",
        "posting_date",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ],
      [
        [
          "Sales Invoice",
          "custom_ai_clinic_tenant_id",
          "=",
          input.scope.tenantId,
        ],
        [
          "Sales Invoice",
          "custom_ai_clinic_clinic_id",
          "=",
          input.scope.clinicId,
        ],
        [
          "Sales Invoice",
          "custom_ai_clinic_mapping_version",
          "=",
          MAPPING_VERSION,
        ],
        ["Sales Invoice", "posting_date", "=", input.businessDate],
      ],
      invoiceRecordSchema,
      (document) =>
        document.custom_ai_clinic_tenant_id === input.scope.tenantId &&
        document.custom_ai_clinic_clinic_id === input.scope.clinicId &&
        document.custom_ai_clinic_mapping_version === MAPPING_VERSION &&
        (document.posting_date === undefined ||
          document.posting_date === input.businessDate),
    );
  }

  private async listPaymentsForInvoices(
    input: ErpDailyCloseQueryInput,
    invoiceNames: readonly string[],
  ): Promise<
    { state: "FOUND"; documents: PaymentEntryRecord[] } | { state: "UNKNOWN" }
  > {
    return await this.listDailyCloseDocuments(
      PAYMENT_ENTRY_PATH,
      "Payment Entry",
      [
        "name",
        "docstatus",
        "party",
        "paid_amount",
        "payment_type",
        "mode_of_payment",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ],
      [
        [
          "Payment Entry",
          "custom_ai_clinic_tenant_id",
          "=",
          input.scope.tenantId,
        ],
        [
          "Payment Entry",
          "custom_ai_clinic_clinic_id",
          "=",
          input.scope.clinicId,
        ],
        [
          "Payment Entry",
          "custom_ai_clinic_mapping_version",
          "=",
          MAPPING_VERSION,
        ],
        ["Payment Entry", "docstatus", "=", 1],
        ["Payment Entry Reference", "reference_doctype", "=", "Sales Invoice"],
        ["Payment Entry Reference", "reference_name", "in", invoiceNames],
      ],
      paymentRecordSchema,
      (document) =>
        document.custom_ai_clinic_tenant_id === input.scope.tenantId &&
        document.custom_ai_clinic_clinic_id === input.scope.clinicId &&
        document.custom_ai_clinic_mapping_version === MAPPING_VERSION &&
        document.docstatus === 1,
    );
  }

  private async listDailyCloseDocuments<T>(
    path: string,
    _doctype: string,
    fields: string[],
    filters: unknown[],
    schema: z.ZodType<T>,
    assertScope: (document: T) => boolean,
  ): Promise<{ state: "FOUND"; documents: T[] } | { state: "UNKNOWN" }> {
    const params = new URLSearchParams({
      fields: JSON.stringify(fields),
      filters: JSON.stringify(filters),
      limit_page_length: String(DAILY_CLOSE_PAGE_LIMIT),
    });
    const response = await this.request(`${path}?${params}`, { method: "GET" });
    if (!response) return { state: "UNKNOWN" };
    if (!response.ok) {
      if (response.status >= 500) return { state: "UNKNOWN" };
      if (response.status === 401 || response.status === 403) {
        throw new ErpNextBillingWriteError(
          "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const list = dailyCloseListResponseSchema.safeParse(response.body);
    if (!list.success) throw invalidResponse();
    if (list.data.data.length >= DAILY_CLOSE_PAGE_LIMIT) {
      throw invalidResponse();
    }
    const documents: T[] = [];
    for (const row of list.data.data) {
      const document = schema.safeParse(row);
      if (!document.success) throw invalidResponse();
      if (!assertScope(document.data)) throw invalidResponse();
      documents.push(document.data);
    }
    return { state: "FOUND", documents };
  }

  private async findExpense(
    input: ErpBillingIdentity,
  ): Promise<QueryResult<JournalEntryRecord>> {
    return await this.findDocument(
      "EXPENSE_VOUCHER",
      JOURNAL_ENTRY_PATH,
      [
        "name",
        "docstatus",
        "total_debit",
        "user_remark",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ],
      input,
      journalEntryRecordSchema,
    );
  }

  private async submitAndConfirmExpense(
    input: ErpExpenseEntryInput,
    documentId: string,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    return await this.submitAndConfirm(
      "EXPENSE_VOUCHER",
      "Journal Entry",
      documentId,
      async () => this.findExpense(input),
      (document) => this.finishExpense(input, document, payloadHash),
    );
  }

  private async finishExpense(
    input: ErpExpenseEntryInput,
    document: JournalEntryRecord,
    payloadHash: string,
  ): Promise<ErpBillingReceipt> {
    if (document.custom_ai_clinic_payload_hash !== payloadHash) {
      return {
        outcome: "REJECTED",
        kind: "EXPENSE_VOUCHER",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      };
    }
    if (document.docstatus === 0) {
      return await this.submitAndConfirmExpense(
        input,
        document.name,
        payloadHash,
      );
    }
    return this.expenseReceipt(document);
  }

  private expenseBody(input: ErpExpenseEntryInput, payloadHash: string) {
    const operationHash = erpNextBillingOperationHash({
      ...input,
      documentKind: "EXPENSE_VOUCHER",
    });
    const amount = yuanJsonAmount(input.amountMinor);
    return {
      voucher_type: "Journal Entry",
      company: this.company,
      posting_date: input.businessDate,
      user_remark: `[${input.category}] ${input.payee}: ${input.description}`,
      accounts: [
        {
          account: this.expenseAccount,
          debit_in_account_currency: amount,
          credit_in_account_currency: 0,
        },
        {
          account: this.cashAccount,
          debit_in_account_currency: 0,
          credit_in_account_currency: amount,
        },
      ],
      custom_ai_clinic_operation_hash: operationHash,
      custom_ai_clinic_payload_hash: payloadHash,
      custom_ai_clinic_tenant_id: input.scope.tenantId,
      custom_ai_clinic_clinic_id: input.scope.clinicId,
      custom_ai_clinic_mapping_version: MAPPING_VERSION,
      custom_ai_clinic_correlation_id: input.correlationId,
    };
  }

  private expenseReceipt(document: JournalEntryRecord): ErpBillingReceipt {
    if (document.docstatus === 1) {
      const paidMinor = document.total_debit
        ? erpAmountToMinorUnits(document.total_debit)
        : undefined;
      return {
        outcome: "POSTED",
        kind: "EXPENSE_VOUCHER",
        erpDocumentId: document.name,
        ...(paidMinor !== undefined
          ? { paidMinor, grandTotalMinor: paidMinor }
          : {}),
      };
    }
    if (document.docstatus === 2) {
      return { outcome: "REJECTED", kind: "EXPENSE_VOUCHER" };
    }
    return this.unknown("EXPENSE_VOUCHER");
  }

  private voidedExpenseReceipt(
    document: JournalEntryRecord,
  ): ErpBillingReceipt {
    return {
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: document.name,
    };
  }

  private async cancelAndConfirmExpense(
    documentId: string,
  ): Promise<ErpBillingReceipt> {
    const cancelPath = `/api/v2/document/${encodeURIComponent("Journal Entry")}/${encodeURIComponent(documentId)}/method/cancel`;
    const cancelled = await this.request(cancelPath, {
      method: "POST",
      body: "{}",
    });
    if (!cancelled) return this.unknown("EXPENSE_VOUCHER");
    if (!cancelled.ok) {
      const reconciled = await this.findExpenseByName(documentId);
      if (reconciled.state === "UNKNOWN")
        return this.unknown("EXPENSE_VOUCHER");
      if (reconciled.state === "FOUND") {
        if (reconciled.document.docstatus === 2) {
          return this.voidedExpenseReceipt(reconciled.document);
        }
        return { outcome: "REJECTED", kind: "EXPENSE_VOUCHER" };
      }
    }
    const finalDocument = await this.findExpenseByName(documentId);
    if (finalDocument.state === "UNKNOWN")
      return this.unknown("EXPENSE_VOUCHER");
    if (
      finalDocument.state === "FOUND" &&
      finalDocument.document.docstatus === 2
    ) {
      return this.voidedExpenseReceipt(finalDocument.document);
    }
    return this.unknown("EXPENSE_VOUCHER");
  }

  private async findExpenseByName(
    documentId: string,
  ): Promise<QueryResult<JournalEntryRecord>> {
    const response = await this.request(
      `${JOURNAL_ENTRY_PATH}/${encodeURIComponent(documentId)}`,
      { method: "GET" },
    );
    if (!response) return { state: "UNKNOWN" };
    if (!response.ok) {
      if (response.status >= 500) return { state: "UNKNOWN" };
      if (response.status === 401 || response.status === 403) {
        throw new ErpNextBillingWriteError(
          "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const payload = z
      .object({ data: journalEntryRecordSchema })
      .safeParse(response.body);
    if (!payload.success) throw invalidResponse();
    return { state: "FOUND", document: payload.data.data };
  }

  private async listPaymentsForPostingDate(
    input: ErpDailyCloseQueryInput,
  ): Promise<
    { state: "FOUND"; documents: PaymentEntryRecord[] } | { state: "UNKNOWN" }
  > {
    return await this.listDailyCloseDocuments(
      PAYMENT_ENTRY_PATH,
      "Payment Entry",
      [
        "name",
        "docstatus",
        "party",
        "paid_amount",
        "payment_type",
        "mode_of_payment",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ],
      [
        [
          "Payment Entry",
          "custom_ai_clinic_tenant_id",
          "=",
          input.scope.tenantId,
        ],
        [
          "Payment Entry",
          "custom_ai_clinic_clinic_id",
          "=",
          input.scope.clinicId,
        ],
        [
          "Payment Entry",
          "custom_ai_clinic_mapping_version",
          "=",
          MAPPING_VERSION,
        ],
        ["Payment Entry", "posting_date", "=", input.businessDate],
        ["Payment Entry", "docstatus", "=", 1],
      ],
      paymentRecordSchema,
      (document) =>
        document.custom_ai_clinic_tenant_id === input.scope.tenantId &&
        document.custom_ai_clinic_clinic_id === input.scope.clinicId &&
        document.custom_ai_clinic_mapping_version === MAPPING_VERSION &&
        document.docstatus === 1,
    );
  }

  private async listExpensesForPostingDate(
    input: ErpDailyCloseQueryInput,
  ): Promise<
    { state: "FOUND"; documents: JournalEntryRecord[] } | { state: "UNKNOWN" }
  > {
    if (!this.expenseAccount) {
      return { state: "FOUND", documents: [] };
    }
    return await this.listDailyCloseDocuments(
      JOURNAL_ENTRY_PATH,
      "Journal Entry",
      [
        "name",
        "docstatus",
        "total_debit",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ],
      [
        [
          "Journal Entry",
          "custom_ai_clinic_tenant_id",
          "=",
          input.scope.tenantId,
        ],
        [
          "Journal Entry",
          "custom_ai_clinic_clinic_id",
          "=",
          input.scope.clinicId,
        ],
        [
          "Journal Entry",
          "custom_ai_clinic_mapping_version",
          "=",
          MAPPING_VERSION,
        ],
        ["Journal Entry", "posting_date", "=", input.businessDate],
        ["Journal Entry", "docstatus", "=", 1],
      ],
      journalEntryRecordSchema,
      (document) =>
        document.custom_ai_clinic_tenant_id === input.scope.tenantId &&
        document.custom_ai_clinic_clinic_id === input.scope.clinicId &&
        document.custom_ai_clinic_mapping_version === MAPPING_VERSION &&
        document.docstatus === 1,
    );
  }

  private async findInvoice(
    input: ErpBillingIdentity,
  ): Promise<QueryResult<SalesInvoiceRecord>> {
    return await this.findDocument(
      "SALES_INVOICE",
      SALES_INVOICE_PATH,
      [
        "name",
        "docstatus",
        "customer",
        "currency",
        "grand_total",
        "outstanding_amount",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ],
      input,
      invoiceRecordSchema,
    );
  }

  private async findPayment(
    input: ErpBillingIdentity,
  ): Promise<QueryResult<PaymentEntryRecord>> {
    return await this.findPaymentDocument(input, "PAYMENT_ENTRY");
  }

  private async findRefund(
    input: ErpBillingIdentity,
  ): Promise<QueryResult<PaymentEntryRecord>> {
    return await this.findPaymentDocument(input, "PAYMENT_REFUND");
  }

  private async findPaymentDocument(
    input: ErpBillingIdentity,
    kind: Extract<ErpBillingDocumentKind, "PAYMENT_ENTRY" | "PAYMENT_REFUND">,
  ): Promise<QueryResult<PaymentEntryRecord>> {
    return await this.findDocument(
      kind,
      PAYMENT_ENTRY_PATH,
      [
        "name",
        "docstatus",
        "party",
        "paid_amount",
        "payment_type",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ],
      input,
      paymentRecordSchema,
    );
  }

  private async findDocumentByName(
    documentId: string,
  ): Promise<QueryResult<SalesInvoiceRecord>> {
    const response = await this.request(
      `${SALES_INVOICE_PATH}/${encodeURIComponent(documentId)}`,
      { method: "GET" },
    );
    if (!response) return { state: "UNKNOWN" };
    if (!response.ok) {
      if (response.status >= 500) return { state: "UNKNOWN" };
      if (response.status === 401 || response.status === 403) {
        throw new ErpNextBillingWriteError(
          "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const payload = z
      .object({ data: invoiceRecordSchema })
      .safeParse(response.body);
    if (!payload.success) throw invalidResponse();
    return { state: "FOUND", document: payload.data.data };
  }

  private async findDocument<T>(
    kind: ErpBillingDocumentKind,
    path: string,
    fields: string[],
    input: ErpBillingIdentity,
    schema: z.ZodType<T>,
  ): Promise<QueryResult<T>> {
    const operationHash = erpNextBillingOperationHash({
      ...input,
      documentKind: kind,
    });
    const doctype =
      kind === "SALES_INVOICE"
        ? "Sales Invoice"
        : kind === "EXPENSE_VOUCHER"
          ? "Journal Entry"
          : "Payment Entry";
    const params = new URLSearchParams({
      fields: JSON.stringify(fields),
      filters: JSON.stringify([
        [doctype, "custom_ai_clinic_operation_hash", "=", operationHash],
        [doctype, "custom_ai_clinic_tenant_id", "=", input.scope.tenantId],
        [doctype, "custom_ai_clinic_clinic_id", "=", input.scope.clinicId],
      ]),
      limit_page_length: "2",
    });
    const response = await this.request(`${path}?${params}`, { method: "GET" });
    if (!response) return { state: "UNKNOWN" };
    if (!response.ok) {
      if (response.status >= 500) return { state: "UNKNOWN" };
      if (response.status === 401 || response.status === 403) {
        throw new ErpNextBillingWriteError(
          "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const list = listResponseSchema.safeParse(response.body);
    if (!list.success) throw invalidResponse();
    if (list.data.data.length === 0) return { state: "MISSING" };
    if (list.data.data.length !== 1) throw invalidResponse();
    const document = schema.safeParse(list.data.data[0]);
    if (!document.success) throw invalidResponse();
    const record = document.data as {
      custom_ai_clinic_operation_hash: string;
      custom_ai_clinic_tenant_id: string;
      custom_ai_clinic_clinic_id: string;
    };
    if (
      record.custom_ai_clinic_operation_hash !== operationHash ||
      record.custom_ai_clinic_tenant_id !== input.scope.tenantId ||
      record.custom_ai_clinic_clinic_id !== input.scope.clinicId
    ) {
      throw invalidResponse();
    }
    return { state: "FOUND", document: document.data };
  }

  private async request(
    path: string,
    init: Pick<RequestInit, "method" | "body"> = {},
  ): Promise<HttpResult | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref();
    try {
      const response = await this.fetchImpl(new URL(path, this.baseUrl), {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          Authorization: this.authorization,
          Host: this.siteHost,
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
      });
      const text = await response.text();
      let body: unknown;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          if (response.ok) throw invalidResponse();
        }
      }
      return {
        status: response.status,
        ok: response.ok,
        ...(body ? { body } : {}),
      };
    } catch (error) {
      if (error instanceof ErpNextBillingWriteError) throw error;
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
