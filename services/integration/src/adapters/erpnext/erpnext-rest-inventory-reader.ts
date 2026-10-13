import { z } from "zod";
import { createHash } from "node:crypto";
import {
  lookupClinicErpMapping,
  type ClinicErpMapping,
} from "../../clinic-erp-mapping.js";
import {
  inventoryUnitRoles,
  positiveInventoryDecimalStringSchema,
  type InventoryBatchQualityStatus,
  type InventoryBatchRecord,
  type InventoryUnitConversion,
} from "../../domain/inventory-batch-read-model.js";
import type { ErpNextInventoryTransport } from "./validated-erpnext-inventory-reader.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReadInput,
} from "../../ports/erpnext-inventory-reader.js";

export const erpNextBatchReadVersion = "erpnext-batch-read-v1" as const;
export const erpItemUomTableVersion = "erp-item-uom-v1" as const;
// Historical identifier is retained for callers; new snapshots use a content-bound v2 version.
const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const ITEM_PATH = "/api/resource/Item";
const BATCH_PATH = "/api/resource/Batch";
const BATCH_QTY_PATH =
  "/api/method/erpnext.stock.doctype.batch.batch.get_batch_qty";

const DECIMAL = /^(?:0|[1-9]\d{0,47})(?:\.\d{1,18})?$/;
const entityId = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const warehouseName = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,139}$/;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

const itemUomRowSchema = z.object({
  uom: z.string().trim().min(1).max(64),
  conversion_factor: z.unknown(),
});
const itemRecordSchema = z.object({
  item_code: z.string().trim().min(1).max(128),
  stock_uom: z.string().trim().min(1).max(64),
  creation: z.string().optional(),
  uoms: z.array(z.unknown()).max(64).optional(),
});
const batchRowSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  batch_id: z.string().trim().min(1).max(140).optional(),
  item: z.string().trim().min(1).max(128).optional(),
  expiry_date: z.string().optional(),
  disabled: z.unknown().optional(),
});
const qtyRowSchema = z.object({
  batch_no: z.string().trim().min(1).max(140),
  warehouse: z.string().trim().min(1).max(140).optional(),
  qty: z.unknown().optional(),
  actual_qty: z.unknown().optional(),
});
const listResponseSchema = z.object({
  data: z.array(z.unknown()).max(10_000),
});
const itemResponseSchema = z.object({
  data: z.unknown(),
});

export interface ErpNextRestInventoryReaderOptions {
  baseUrl: string;
  siteHost: string;
  apiKey: string;
  apiSecret: string;
  mapping: ClinicErpMapping;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  snapshotTtlMs?: number;
}

export function erpQuantityToDecimalString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const text = value.trim();
    return DECIMAL.test(text) ? text : undefined;
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  if (Number.isInteger(value) && value <= Number.MAX_SAFE_INTEGER) {
    return String(value);
  }
  const text = value.toString();
  const fraction = text.split(".")[1] ?? "";
  if (fraction.length > 8 || !DECIMAL.test(text) || Number(text) !== value) {
    return undefined;
  }
  return text;
}

function invalidResponse(): ErpNextInventoryReadError {
  return new ErpNextInventoryReadError(
    "ERPNEXT_INVENTORY_INVALID_RESPONSE",
    false,
  );
}

function unavailable(): ErpNextInventoryReadError {
  return new ErpNextInventoryReadError("ERPNEXT_INVENTORY_UNAVAILABLE", true);
}

function calendarDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = value.trim().slice(0, 10);
  if (!isoDate.test(date)) return undefined;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    return undefined;
  }
  return date;
}

function isDisabled(value: unknown): boolean {
  return value === 1 || value === "1" || value === true || value === "true";
}

function qualityStatus(disabled: unknown): InventoryBatchQualityStatus {
  return isDisabled(disabled) ? "QUARANTINED" : "AVAILABLE";
}

function conversionFactor(value: unknown): string | undefined {
  const decimal = erpQuantityToDecimalString(value);
  if (!decimal) return undefined;
  return positiveInventoryDecimalStringSchema.safeParse(decimal).success
    ? decimal
    : undefined;
}

function effectiveFrom(creation: string | undefined, fallback: string): string {
  if (!creation) return fallback;
  const trimmed = creation.trim();
  if (
    /^\d{4}-\d{2}-\d{2}T/.test(trimmed) &&
    !Number.isNaN(Date.parse(trimmed))
  ) {
    return new Date(trimmed).toISOString();
  }
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(trimmed);
  if (match) {
    const iso = `${match[1]}T${match[2]}.000Z`;
    if (!Number.isNaN(Date.parse(iso))) return iso;
  }
  return fallback;
}

function identityMappings(baseStockUnit: string): InventoryUnitConversion[] {
  return inventoryUnitRoles.map((role) => ({
    role,
    sourceUnit: baseStockUnit,
    factorToBase: "1",
  }));
}

export class ErpNextRestInventoryReader implements ErpNextInventoryTransport {
  private readonly baseUrl: string;
  private readonly siteHost: string;
  private readonly authorization: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly mapping: ClinicErpMapping;
  private readonly now: () => Date;
  private readonly snapshotTtlMs: number;

  constructor(options: ErpNextRestInventoryReaderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.siteHost = options.siteHost;
    this.authorization = `token ${options.apiKey}:${options.apiSecret}`;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.mapping = options.mapping;
    this.now = options.now ?? (() => new Date());
    this.snapshotTtlMs = options.snapshotTtlMs ?? SNAPSHOT_TTL_MS;
  }

  async readBatchInventory(input: ErpNextInventoryReadInput): Promise<unknown> {
    const lookup = lookupClinicErpMapping(this.mapping, input.scope);
    if (lookup.status !== "mapped") throw invalidResponse();
    if (!entityId.test(input.erpItemCode)) throw invalidResponse();
    if (!warehouseName.test(lookup.mapping.warehouseCode))
      throw invalidResponse();

    const item = await this.readItem(input.erpItemCode);
    const [batches, quantities] = await Promise.all([
      this.readBatches(input.erpItemCode),
      this.readBatchQuantities(input.erpItemCode, lookup.mapping.warehouseCode),
    ]);
    const now = this.now();
    const sourceUpdatedAt = now.toISOString();
    return {
      tenantId: input.scope.tenantId,
      clinicId: input.scope.clinicId,
      erpItemCode: input.erpItemCode,
      sourceSystem: "ERPNEXT_MARLEY",
      sourceVersion: erpNextBatchReadVersion,
      sourceUpdatedAt,
      validUntil: new Date(now.getTime() + this.snapshotTtlMs).toISOString(),
      batches: this.toBatchRecords(
        input.erpItemCode,
        lookup.mapping.warehouseCode,
        item.stock_uom,
        batches,
        quantities,
      ),
      unitConversionTable: this.toConversionTable(input.erpItemCode, item),
    };
  }

  private toConversionTable(
    erpItemCode: string,
    item: z.infer<typeof itemRecordSchema>,
  ) {
    const mappings = identityMappings(item.stock_uom);
    for (const raw of item.uoms ?? []) {
      const row = itemUomRowSchema.safeParse(raw);
      if (!row.success) throw invalidResponse();
      const factor = conversionFactor(row.data.conversion_factor);
      if (!factor) throw invalidResponse();
      const canonicalFactor = factor.includes(".")
        ? factor.replace(/0+$/, "").replace(/\.$/, "")
        : factor;
      if (row.data.uom === item.stock_uom) {
        if (canonicalFactor !== "1") throw invalidResponse();
        continue;
      }
      for (const role of inventoryUnitRoles) {
        const previous = mappings.find(
          (m) => m.role === role && m.sourceUnit === row.data.uom,
        );
        if (previous) {
          if (previous.factorToBase !== canonicalFactor)
            throw invalidResponse();
          continue;
        }
        mappings.push({
          role,
          sourceUnit: row.data.uom,
          factorToBase: canonicalFactor,
        });
      }
    }
    mappings.sort((a, b) => {
      const left = `${a.role}\0${a.sourceUnit}`;
      const right = `${b.role}\0${b.sourceUnit}`;
      return left < right ? -1 : left > right ? 1 : 0;
    });
    const effective = effectiveFrom(item.creation, "2026-01-01T00:00:00.000Z");
    const version = `erp-item-uom-v2-${createHash("sha256")
      .update(
        JSON.stringify({
          scope: {
            tenantId: this.mapping.tenantId,
            clinicId: this.mapping.clinicId,
          },
          erpItemCode,
          baseStockUnit: item.stock_uom,
          effectiveFrom: effective,
          expiresAt: null,
          mappings,
        }),
      )
      .digest("base64url")}`;
    return {
      version,
      erpItemCode,
      baseStockUnit: item.stock_uom,
      effectiveFrom: effective,
      expiresAt: null,
      mappings,
    };
  }

  private toBatchRecords(
    erpItemCode: string,
    warehouseCode: string,
    baseStockUnit: string,
    batches: z.infer<typeof batchRowSchema>[],
    quantities: Map<string, string>,
  ): InventoryBatchRecord[] {
    const records: InventoryBatchRecord[] = [];
    const seen = new Set<string>();
    for (const batch of batches) {
      const batchId = batch.batch_id ?? batch.name;
      if (!batchId || !entityId.test(batchId)) throw invalidResponse();
      if (batch.item && batch.item !== erpItemCode) throw invalidResponse();
      const expiryDate = calendarDate(batch.expiry_date);
      if (!expiryDate) throw invalidResponse();
      seen.add(batchId);
      records.push({
        batchId,
        batchNumber: batchId,
        warehouseCode,
        locationCode: null,
        expiryDate,
        qualityStatus: qualityStatus(batch.disabled),
        availableBaseQuantity: quantities.get(batchId) ?? "0",
        baseStockUnit,
      });
    }
    for (const batchId of quantities.keys()) {
      if (!seen.has(batchId)) throw invalidResponse();
    }
    return records;
  }

  private async readItem(erpItemCode: string) {
    const body = await this.getJson(
      `${ITEM_PATH}/${encodeURIComponent(erpItemCode)}`,
    );
    const parsed = itemResponseSchema.safeParse(body);
    if (!parsed.success) throw invalidResponse();
    const item = itemRecordSchema.safeParse(parsed.data.data);
    if (!item.success || item.data.item_code !== erpItemCode) {
      throw invalidResponse();
    }
    return item.data;
  }

  private async readBatches(erpItemCode: string) {
    const params = new URLSearchParams({
      fields: JSON.stringify([
        "name",
        "batch_id",
        "item",
        "expiry_date",
        "disabled",
      ]),
      filters: JSON.stringify([["item", "=", erpItemCode]]),
      limit_page_length: "500",
    });
    const body = await this.getJson(`${BATCH_PATH}?${params}`);
    const parsed = listResponseSchema.safeParse(body);
    if (!parsed.success) throw invalidResponse();
    return parsed.data.data.map((row) => {
      const batch = batchRowSchema.safeParse(row);
      if (!batch.success) throw invalidResponse();
      return batch.data;
    });
  }

  private async readBatchQuantities(erpItemCode: string, warehouse: string) {
    const params = new URLSearchParams({
      item_code: erpItemCode,
      warehouse,
    });
    const body = await this.getJson(`${BATCH_QTY_PATH}?${params}`);
    const message = (body as { message?: unknown }).message;
    if (!Array.isArray(message)) throw invalidResponse();
    const quantities = new Map<string, string>();
    for (const row of message) {
      const parsed = qtyRowSchema.safeParse(row);
      if (!parsed.success) throw invalidResponse();
      if (parsed.data.warehouse && parsed.data.warehouse !== warehouse) {
        continue;
      }
      if (!entityId.test(parsed.data.batch_no)) throw invalidResponse();
      const qty = erpQuantityToDecimalString(
        parsed.data.qty ?? parsed.data.actual_qty,
      );
      if (qty === undefined) throw invalidResponse();
      quantities.set(parsed.data.batch_no, qty);
    }
    return quantities;
  }

  private async getJson(path: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref();
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: {
          Host: this.siteHost,
          Authorization: this.authorization,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      if (response.status >= 500) throw unavailable();
      if (!response.ok) throw invalidResponse();
      try {
        return await response.json();
      } catch {
        throw invalidResponse();
      }
    } catch (error) {
      if (error instanceof ErpNextInventoryReadError) throw error;
      throw unavailable();
    } finally {
      clearTimeout(timer);
    }
  }
}
