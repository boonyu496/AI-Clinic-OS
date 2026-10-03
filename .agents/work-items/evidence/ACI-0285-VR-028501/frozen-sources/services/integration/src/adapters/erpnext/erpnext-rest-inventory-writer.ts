import { createHash } from "node:crypto";
import { z } from "zod";
import { positiveInventoryDecimalStringSchema } from "../../domain/inventory-batch-read-model.js";
import {
  ErpNextInventoryWriteError,
  type ErpNextInventoryWriter,
  type ErpStockMovementInput,
  type ErpStockMovementQueryInput,
  type ErpStockMovementReceipt,
  type ErpStockMovementRejectionCode,
} from "../../ports/erpnext-inventory-writer.js";

const MAPPING_VERSION = "aci0127-stock-posting-v1";
const STOCK_ENTRY_PATH = "/api/resource/Stock%20Entry";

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
const movementLineSchema = z.strictObject({
  erpItemCode: nonEmpty,
  batchId: nonEmpty,
  warehouseCode: nonEmpty,
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baseQuantity: positiveInventoryDecimalStringSchema,
  baseStockUnit: nonEmpty,
});
const movementInputSchema = identitySchema.extend({
  operation: z.enum(["DEDUCT", "RETURN"]),
  lines: z.array(movementLineSchema).min(1).max(20),
});

const stockEntryRecordSchema = z.object({
  name: nonEmpty,
  docstatus: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  purpose: z.enum(["Material Issue", "Material Receipt"]),
  custom_ai_clinic_operation_hash: z.string().regex(/^[a-f0-9]{64}$/),
  custom_ai_clinic_payload_hash: z.string().regex(/^[a-f0-9]{64}$/),
  custom_ai_clinic_tenant_id: nonEmpty,
  custom_ai_clinic_clinic_id: nonEmpty,
  custom_ai_clinic_mapping_version: z.literal(MAPPING_VERSION),
});
type StockEntryRecord = z.infer<typeof stockEntryRecordSchema>;

const listResponseSchema = z.object({
  data: z.array(z.unknown()).max(2),
});
const createResponseSchema = z.object({
  data: z.object({ name: nonEmpty }),
});

export interface ErpNextRestInventoryWriterOptions {
  baseUrl: string;
  siteHost: string;
  apiKey: string;
  apiSecret: string;
  company: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface HttpResult {
  status: number;
  ok: boolean;
  body?: unknown;
}

type QueryResult =
  | { state: "FOUND"; document: StockEntryRecord }
  | { state: "MISSING" }
  | { state: "UNKNOWN" };

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function erpNextMovementOperationHash(
  input: ErpStockMovementQueryInput,
): string {
  return sha256({
    tenantId: input.scope.tenantId,
    clinicId: input.scope.clinicId,
    sourceEventId: input.sourceEventId,
    idempotencyKey: input.idempotencyKey,
  });
}

export function erpNextMovementPayloadHash(
  input: ErpStockMovementInput,
): string {
  const lines = [...input.lines]
    .map((line) => ({ ...line }))
    .sort((left, right) =>
      JSON.stringify(left).localeCompare(JSON.stringify(right)),
    );
  return sha256({ operation: input.operation, lines });
}

function invalidInput(): ErpNextInventoryWriteError {
  return new ErpNextInventoryWriteError(
    "ERPNEXT_INVENTORY_WRITE_INVALID_INPUT",
    false,
  );
}

function invalidResponse(): ErpNextInventoryWriteError {
  return new ErpNextInventoryWriteError(
    "ERPNEXT_INVENTORY_WRITE_INVALID_RESPONSE",
    false,
  );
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
): ErpStockMovementRejectionCode | undefined {
  if (!body || typeof body !== "object") return undefined;
  const source = body as Record<string, unknown>;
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
    diagnostic.includes("NEGATIVESTOCK") ||
    diagnostic.includes("NEGATIVE STOCK")
  ) {
    return "NEGATIVE_STOCK_FORBIDDEN";
  }
  if (diagnostic.includes("EXPIRED")) return "BATCH_EXPIRED";
  if (diagnostic.includes("QUARANTIN")) return "BATCH_QUARANTINED";
  if (diagnostic.includes("RECALL")) return "BATCH_RECALLED";
  if (diagnostic.includes("INSUFFICIENT")) {
    return "INSUFFICIENT_ELIGIBLE_STOCK";
  }
  return undefined;
}

export class ErpNextRestInventoryWriter implements ErpNextInventoryWriter {
  private readonly baseUrl: URL;
  private readonly siteHost: string;
  private readonly authorization: string;
  private readonly company: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ErpNextRestInventoryWriterOptions) {
    const parsed = z
      .strictObject({
        baseUrl: z.string().url(),
        siteHost: nonEmpty,
        apiKey: nonEmpty,
        apiSecret: nonEmpty,
        company: nonEmpty,
        timeoutMs: z.number().int().min(100).max(60_000).default(10_000),
      })
      .safeParse({
        baseUrl: options.baseUrl,
        siteHost: options.siteHost,
        apiKey: options.apiKey,
        apiSecret: options.apiSecret,
        company: options.company,
        timeoutMs: options.timeoutMs ?? 10_000,
      });
    if (!parsed.success) throw invalidInput();
    this.baseUrl = new URL(parsed.data.baseUrl);
    this.siteHost = parsed.data.siteHost;
    this.authorization = `token ${parsed.data.apiKey}:${parsed.data.apiSecret}`;
    this.company = parsed.data.company;
    this.timeoutMs = parsed.data.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async postMovement(
    rawInput: ErpStockMovementInput,
  ): Promise<ErpStockMovementReceipt> {
    const parsed = movementInputSchema.safeParse(rawInput);
    if (!parsed.success) throw invalidInput();
    const input = parsed.data;
    const operationHash = erpNextMovementOperationHash(input);
    const payloadHash = erpNextMovementPayloadHash(input);
    const existing = await this.findMovement(input);
    if (existing.state === "UNKNOWN") return { outcome: "UNKNOWN" };
    if (existing.state === "FOUND") {
      return await this.finishExisting(input, existing.document, payloadHash);
    }

    const created = await this.request(STOCK_ENTRY_PATH, {
      method: "POST",
      body: JSON.stringify(
        this.stockEntryBody(input, operationHash, payloadHash),
      ),
    });
    if (!created) return { outcome: "UNKNOWN" };
    if (!created.ok) {
      if (created.status >= 500) return { outcome: "UNKNOWN" };
      const raced = await this.findMovement(input);
      if (raced.state === "UNKNOWN") return { outcome: "UNKNOWN" };
      if (raced.state === "FOUND") {
        return await this.finishExisting(input, raced.document, payloadHash);
      }
      const rejectionCode = rejectionFrom(created.body);
      if (rejectionCode) return { outcome: "REJECTED", rejectionCode };
      if (created.status === 401 || created.status === 403) {
        throw new ErpNextInventoryWriteError(
          "ERPNEXT_INVENTORY_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const createdDocument = createResponseSchema.safeParse(created.body);
    if (!createdDocument.success) throw invalidResponse();

    return await this.submitAndConfirm(
      input,
      createdDocument.data.data.name,
      payloadHash,
    );
  }

  async queryMovement(
    rawInput: ErpStockMovementQueryInput,
  ): Promise<ErpStockMovementReceipt | undefined> {
    const parsed = identitySchema.safeParse(rawInput);
    if (!parsed.success) throw invalidInput();
    const result = await this.findMovement(parsed.data);
    if (result.state === "MISSING") return undefined;
    if (result.state === "UNKNOWN") return { outcome: "UNKNOWN" };
    return this.receiptFrom(result.document);
  }

  private async finishExisting(
    input: ErpStockMovementInput,
    document: StockEntryRecord,
    payloadHash: string,
  ): Promise<ErpStockMovementReceipt> {
    if (document.custom_ai_clinic_payload_hash !== payloadHash) {
      return { outcome: "REJECTED", rejectionCode: "IDEMPOTENCY_CONFLICT" };
    }
    const expectedPurpose =
      input.operation === "DEDUCT" ? "Material Issue" : "Material Receipt";
    if (document.purpose !== expectedPurpose) {
      return { outcome: "REJECTED", rejectionCode: "IDEMPOTENCY_CONFLICT" };
    }
    if (document.docstatus === 0) {
      return await this.submitAndConfirm(input, document.name, payloadHash);
    }
    return this.receiptFrom(document);
  }

  private receiptFrom(document: StockEntryRecord): ErpStockMovementReceipt {
    if (document.docstatus === 1) {
      return { outcome: "POSTED", erpDocumentId: document.name };
    }
    if (document.docstatus === 2) return { outcome: "REJECTED" };
    return { outcome: "UNKNOWN" };
  }

  private async submitAndConfirm(
    input: ErpStockMovementInput,
    documentId: string,
    payloadHash: string,
  ): Promise<ErpStockMovementReceipt> {
    const submitPath = `/api/v2/document/Stock%20Entry/${encodeURIComponent(documentId)}/method/submit`;
    const submitted = await this.request(submitPath, {
      method: "POST",
      body: "{}",
    });
    if (!submitted) return { outcome: "UNKNOWN" };
    if (!submitted.ok) {
      const reconciled = await this.findMovement(input);
      if (reconciled.state === "UNKNOWN") return { outcome: "UNKNOWN" };
      if (reconciled.state === "FOUND" && reconciled.document.docstatus === 1) {
        return await this.finishExisting(
          input,
          reconciled.document,
          payloadHash,
        );
      }
      const rejectionCode = rejectionFrom(submitted.body);
      if (rejectionCode) return { outcome: "REJECTED", rejectionCode };
      if (submitted.status >= 500) return { outcome: "UNKNOWN" };
      if (submitted.status === 401 || submitted.status === 403) {
        throw new ErpNextInventoryWriteError(
          "ERPNEXT_INVENTORY_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const confirmed = await this.findMovement(input);
    if (confirmed.state !== "FOUND") return { outcome: "UNKNOWN" };
    return await this.finishExisting(input, confirmed.document, payloadHash);
  }

  private stockEntryBody(
    input: ErpStockMovementInput,
    operationHash: string,
    payloadHash: string,
  ) {
    const purpose =
      input.operation === "DEDUCT" ? "Material Issue" : "Material Receipt";
    return {
      company: this.company,
      purpose,
      stock_entry_type: purpose,
      remarks: `[AI Clinic OS] operation_sha256=${operationHash} mapping=${MAPPING_VERSION}`,
      custom_ai_clinic_operation_hash: operationHash,
      custom_ai_clinic_payload_hash: payloadHash,
      custom_ai_clinic_tenant_id: input.scope.tenantId,
      custom_ai_clinic_clinic_id: input.scope.clinicId,
      custom_ai_clinic_mapping_version: MAPPING_VERSION,
      custom_ai_clinic_correlation_id: input.correlationId,
      items: [...input.lines]
        .sort((left, right) =>
          JSON.stringify(left).localeCompare(JSON.stringify(right)),
        )
        .map((line) => ({
          item_code: line.erpItemCode,
          ...(input.operation === "DEDUCT"
            ? { s_warehouse: line.warehouseCode }
            : { t_warehouse: line.warehouseCode }),
          batch_no: line.batchId,
          qty: line.baseQuantity,
          uom: line.baseStockUnit,
          stock_uom: line.baseStockUnit,
          conversion_factor: 1,
          use_serial_batch_fields: 1,
        })),
    };
  }

  private async findMovement(
    input: ErpStockMovementQueryInput,
  ): Promise<QueryResult> {
    const operationHash = erpNextMovementOperationHash(input);
    const params = new URLSearchParams({
      fields: JSON.stringify([
        "name",
        "docstatus",
        "purpose",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_mapping_version",
      ]),
      filters: JSON.stringify([
        ["Stock Entry", "custom_ai_clinic_operation_hash", "=", operationHash],
        [
          "Stock Entry",
          "custom_ai_clinic_tenant_id",
          "=",
          input.scope.tenantId,
        ],
        [
          "Stock Entry",
          "custom_ai_clinic_clinic_id",
          "=",
          input.scope.clinicId,
        ],
      ]),
      limit_page_length: "2",
    });
    const response = await this.request(`${STOCK_ENTRY_PATH}?${params}`, {
      method: "GET",
    });
    if (!response) return { state: "UNKNOWN" };
    if (!response.ok) {
      if (response.status >= 500) return { state: "UNKNOWN" };
      if (response.status === 401 || response.status === 403) {
        throw new ErpNextInventoryWriteError(
          "ERPNEXT_INVENTORY_WRITE_UNAUTHORIZED",
          false,
        );
      }
      throw invalidResponse();
    }
    const list = listResponseSchema.safeParse(response.body);
    if (!list.success) throw invalidResponse();
    if (list.data.data.length === 0) return { state: "MISSING" };
    if (list.data.data.length !== 1) throw invalidResponse();
    const document = stockEntryRecordSchema.safeParse(list.data.data[0]);
    if (
      !document.success ||
      document.data.custom_ai_clinic_operation_hash !== operationHash ||
      document.data.custom_ai_clinic_tenant_id !== input.scope.tenantId ||
      document.data.custom_ai_clinic_clinic_id !== input.scope.clinicId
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
      if (error instanceof ErpNextInventoryWriteError) throw error;
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
