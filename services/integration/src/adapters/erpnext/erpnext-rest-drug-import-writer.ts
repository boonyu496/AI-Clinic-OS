import { createHash } from "node:crypto";
import { z } from "zod";
import type { ResourceScope } from "../../domain/authorization.js";
import { isValidIsoDate } from "../../domain/drug-intake-shelf.js";
import { AppError } from "../../errors.js";
import { createErpNextSiteFetch } from "./erpnext-rest-site-fetch.js";
import type {
  DrugImportErpOptions,
  ErpNextItemRecord,
  ErpNextItemWriter,
  ErpNextPurchaseReceiptWriter,
  ErpPurchaseReceiptInput,
  ErpPurchaseReceiptResult,
} from "../../ports/erpnext-item-intake-writer.js";

const text = z.string().trim().min(1).max(140);
const decimal = z.string().regex(/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/);
const positive = decimal.refine((value) => Number(value) > 0);
const erpDecimal = z
  .union([z.string(), z.number().finite()])
  .transform(String)
  .pipe(z.string().regex(/^-?\d+(?:\.\d+)?$/));
const scopeSchema = z.object({ tenantId: text, clinicId: text });
const receiptInputSchema = z.object({
  scope: scopeSchema,
  supplierCode: text,
  warehouseCode: text,
  sourceEventId: text,
  idempotencyKey: z.string().min(8).max(128),
  correlationId: text,
  approvedTotal: decimal.optional(),
  lines: z
    .array(
      z.object({
        erpItemCode: text,
        batchId: text,
        expiryDate: z.string().refine(isValidIsoDate),
        quantity: positive,
        uom: text,
        unitPrice: decimal,
        drugName: text.optional(),
        specification: z.string().optional(),
        manufacturer: z.string().optional(),
      }),
    )
    .min(1)
    .max(1000),
});
const itemSchema = z.object({
  item_code: text,
  item_name: z.string(),
  stock_uom: text,
  disabled: z.number().optional().default(0),
  is_stock_item: z.literal(1),
  has_batch_no: z.literal(1),
  custom_ai_clinic_tenant_id: text,
  custom_ai_clinic_clinic_id: text,
  custom_ai_clinic_payload_hash: z.string(),
  custom_ai_clinic_specification: z.string().nullable().optional(),
  custom_ai_clinic_manufacturer: z.string().nullable().optional(),
  uoms: z
    .array(z.object({ uom: text, conversion_factor: erpDecimal }))
    .default([]),
});
const receiptLineSchema = z.object({
  name: text,
  item_code: text,
  qty: erpDecimal,
  uom: text,
  rate: erpDecimal,
  warehouse: text,
  batch_no: z.string().nullable().optional(),
  conversion_factor: erpDecimal,
  stock_qty: erpDecimal,
  serial_and_batch_bundle: z.string().nullable().optional(),
});
const receiptSchema = z.object({
  name: text,
  docstatus: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  company: text,
  supplier: text,
  currency: text,
  grand_total: erpDecimal,
  custom_ai_clinic_revision_hash: z.string().nullable().optional(),
  custom_ai_clinic_tenant_id: text,
  custom_ai_clinic_clinic_id: text,
  custom_ai_clinic_operation_hash: z.string(),
  custom_ai_clinic_payload_hash: z.string(),
  items: z.array(receiptLineSchema).min(1).max(1000),
});
type Receipt = z.infer<typeof receiptSchema>;
interface HttpResult {
  status: number;
  body: unknown;
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function canonical(value: string): string {
  const [integer = "0", fraction = ""] = value.split(".");
  const tail = fraction.replace(/0+$/, "");
  return `${integer.replace(/^0+(?=\d)/, "")}${tail ? `.${tail}` : ""}`;
}
function product(left: string, right: string): string {
  const scale =
    (left.split(".")[1]?.length ?? 0) + (right.split(".")[1]?.length ?? 0);
  const value = (BigInt(left.replace(".", "")) * BigInt(right.replace(".", "")))
    .toString()
    .padStart(scale + 1, "0");
  return canonical(
    scale ? `${value.slice(0, -scale)}.${value.slice(-scale)}` : value,
  );
}
/** ERP REST numeric fields require JSON numbers. No monetary arithmetic uses Number. */
function erpNumeric(value: string): number {
  const numeric = Number(value);
  if (
    !Number.isFinite(numeric) ||
    canonical(String(numeric)) !== canonical(value)
  ) {
    throw new AppError(
      400,
      "ERP_IMPORT_DECIMAL_PRECISION",
      "数量或金额超过库存系统支持的精度，请核对原单。",
      false,
    );
  }
  return numeric;
}
export function drugReceiptOperationHash(
  input: ErpPurchaseReceiptInput,
): string {
  return hash({
    scope: input.scope,
    sourceEventId: input.sourceEventId,
    idempotencyKey: input.idempotencyKey,
  });
}
export function drugReceiptPayloadHash(input: ErpPurchaseReceiptInput): string {
  return hash({
    scope: { tenantId: input.scope.tenantId, clinicId: input.scope.clinicId },
    supplierCode: input.supplierCode,
    warehouseCode: input.warehouseCode,
    lines: input.lines.map((line) => ({
      erpItemCode: line.erpItemCode,
      batchId: line.batchId,
      expiryDate: line.expiryDate,
      quantity: line.quantity,
      uom: line.uom,
      unitPrice: line.unitPrice,
    })),
  });
}
function batchCode(
  scope: ResourceScope,
  itemCode: string,
  sourceBatch: string,
  expiry: string,
): string {
  return `DIB-${hash({ scope, itemCode, sourceBatch, expiry }).slice(0, 24).toUpperCase()}`;
}
function invalidResponse(): never {
  throw new AppError(
    502,
    "ERP_IMPORT_INVALID_RESPONSE",
    "库存系统返回的数据不完整，请保留草稿后重试。",
    false,
  );
}

export interface ErpNextRestDrugImportWriterOptions {
  baseUrl: string;
  siteHost: string;
  apiKey: string;
  apiSecret: string;
  scope: ResourceScope;
  company: string;
  warehouseCode: string;
  timezone: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

/** Only native ERP Item/Batch/Purchase Receipt writes; never writes a balance or invoice. */
export class ErpNextRestDrugImportWriter
  implements ErpNextItemWriter, ErpNextPurchaseReceiptWriter
{
  private readonly checkedMetadata = new Set<string>();
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  constructor(private readonly options: ErpNextRestDrugImportWriterOptions) {
    this.fetchImpl = options.fetchImpl ?? createErpNextSiteFetch();
    this.now = options.now ?? (() => new Date());
    z.object({
      baseUrl: z.string().url(),
      siteHost: text,
      apiKey: text,
      apiSecret: text,
      scope: scopeSchema,
      company: text,
      warehouseCode: text,
      timezone: text,
    }).parse(options);
  }

  private assertScope(scope: ResourceScope): void {
    if (
      scope.tenantId !== this.options.scope.tenantId ||
      scope.clinicId !== this.options.scope.clinicId
    ) {
      throw new AppError(
        403,
        "ERP_IMPORT_SCOPE_MISMATCH",
        "当前诊所未配置此库存连接。",
        false,
      );
    }
  }
  getConfiguredWarehouseCode(scope: ResourceScope): string {
    this.assertScope(scope);
    return this.options.warehouseCode;
  }

  async getImportOptions(scope: ResourceScope): Promise<DrugImportErpOptions> {
    try {
      return await this.readImportOptions(scope);
    } catch (error) {
      if (error instanceof z.ZodError) invalidResponse();
      throw error;
    }
  }
  async ensureSupplier(
    scope: ResourceScope,
    rawName: string,
  ): Promise<{ code: string; name: string }> {
    this.assertScope(scope);
    const name = text.parse(rawName);
    await this.requireMetadata("Supplier", [
      "custom_ai_clinic_tenant_id",
      "custom_ai_clinic_clinic_id",
    ]);
    const find = async () => {
      const rows = await this.list(
        "Supplier",
        ["name", "supplier_name", "disabled"],
        [
          ["custom_ai_clinic_tenant_id", "=", scope.tenantId],
          ["custom_ai_clinic_clinic_id", "=", scope.clinicId],
          ["supplier_name", "=", name],
        ],
        2,
      );
      const matches = z
        .array(
          z.object({
            name: text,
            supplier_name: text,
            disabled: z.number().optional().default(0),
          }),
        )
        .parse(rows);
      if (matches.length > 1 || matches[0]?.disabled)
        throw new AppError(
          409,
          "ERP_IMPORT_SUPPLIER_CONFLICT",
          "供货公司有重名或停用记录，请管理员核对。",
          false,
        );
      return matches[0]
        ? { code: matches[0].name, name: matches[0].supplier_name }
        : undefined;
    };
    try {
      const existing = await find();
      if (existing) return existing;
      await this.write("/api/resource/Supplier", {
        supplier_name: name,
        supplier_type: "Company",
        supplier_group: "All Supplier Groups",
        custom_ai_clinic_tenant_id: scope.tenantId,
        custom_ai_clinic_clinic_id: scope.clinicId,
      });
      const confirmed = await find();
      if (!confirmed)
        throw new AppError(
          503,
          "ERP_IMPORT_SUPPLIER_RESULT_UNKNOWN",
          "供货公司登记结果待核对，请保留名称后重试。",
          true,
        );
      return confirmed;
    } catch (error) {
      if (error instanceof z.ZodError) invalidResponse();
      throw error;
    }
  }
  private async readImportOptions(
    scope: ResourceScope,
  ): Promise<DrugImportErpOptions> {
    this.assertScope(scope);
    const company = z
      .object({ default_currency: text })
      .parse(await this.get("Company", this.options.company));
    const warehouse = z
      .object({
        name: text,
        warehouse_name: text,
        company: text,
        is_group: z.literal(0),
        disabled: z.number().optional().default(0),
      })
      .parse(await this.get("Warehouse", this.options.warehouseCode));
    if (warehouse.company !== this.options.company || warehouse.disabled !== 0)
      invalidResponse();
    const suppliers = await this.list(
      "Supplier",
      ["name", "supplier_name"],
      [
        ["custom_ai_clinic_tenant_id", "=", scope.tenantId],
        ["custom_ai_clinic_clinic_id", "=", scope.clinicId],
        ["disabled", "=", 0],
      ],
      1000,
    );
    const items = await this.list(
      "Item",
      [
        "item_code",
        "item_name",
        "stock_uom",
        "custom_ai_clinic_specification",
        "custom_ai_clinic_manufacturer",
      ],
      [
        ["custom_ai_clinic_tenant_id", "=", scope.tenantId],
        ["custom_ai_clinic_clinic_id", "=", scope.clinicId],
        ["disabled", "=", 0],
        ["is_stock_item", "=", 1],
        ["has_batch_no", "=", 1],
      ],
      1000,
    );
    return {
      company: this.options.company,
      currency: company.default_currency,
      warehouseCode: warehouse.name,
      warehouseName: warehouse.warehouse_name,
      suppliers: z
        .array(z.object({ name: text, supplier_name: text }))
        .parse(suppliers)
        .map((supplier) => ({
          code: supplier.name,
          name: supplier.supplier_name,
        })),
      items: z
        .array(
          z.object({
            item_code: text,
            item_name: z.string(),
            stock_uom: text,
            custom_ai_clinic_specification: z.string().nullable().optional(),
            custom_ai_clinic_manufacturer: z.string().nullable().optional(),
          }),
        )
        .parse(items)
        .map((item) => ({
          code: item.item_code,
          name: item.item_name,
          specification: item.custom_ai_clinic_specification ?? "",
          manufacturer: item.custom_ai_clinic_manufacturer ?? "",
          stockUnit: item.stock_uom,
        })),
    };
  }

  async ensureItem(
    scope: ResourceScope,
    itemCode: string,
    itemName: string,
    stockUom: string,
    correlationId: string,
    specification = "",
    manufacturer = "",
  ): Promise<ErpNextItemRecord> {
    this.assertScope(scope);
    await this.requireMetadata("Item", [
      "custom_ai_clinic_tenant_id",
      "custom_ai_clinic_clinic_id",
      "custom_ai_clinic_payload_hash",
      "custom_ai_clinic_specification",
      "custom_ai_clinic_manufacturer",
    ]);
    text.parse(itemCode);
    text.parse(stockUom);
    text.parse(correlationId);
    if (!(await this.get("UOM", stockUom, true)))
      throw new AppError(
        409,
        "ERP_IMPORT_UNIT_UNCONFIRMED",
        "采购单位未能核实，请对照清单修改；特殊包装单位需要管理员确认换算。",
        false,
      );
    const payloadHash = hash({
      scope,
      itemCode,
      itemName,
      stockUom,
      specification,
      manufacturer,
    });
    let existing = await this.get("Item", itemCode, true);
    if (!existing) {
      await this.write("/api/resource/Item", {
        item_code: itemCode,
        item_name: itemName,
        description: [itemName, specification].filter(Boolean).join(" "),
        item_group: "Products",
        stock_uom: stockUom,
        is_stock_item: 1,
        has_batch_no: 1,
        create_new_batch: 0,
        custom_ai_clinic_tenant_id: scope.tenantId,
        custom_ai_clinic_clinic_id: scope.clinicId,
        custom_ai_clinic_payload_hash: payloadHash,
        custom_ai_clinic_specification: specification,
        custom_ai_clinic_manufacturer: manufacturer,
      });
      existing = await this.get("Item", itemCode, true);
    }
    const item = itemSchema.safeParse(existing);
    if (
      !item.success ||
      item.data.item_code !== itemCode ||
      item.data.stock_uom !== stockUom ||
      item.data.item_name !== itemName ||
      item.data.custom_ai_clinic_payload_hash !== payloadHash ||
      item.data.custom_ai_clinic_tenant_id !== scope.tenantId ||
      item.data.custom_ai_clinic_clinic_id !== scope.clinicId
    ) {
      throw new AppError(
        409,
        "ERP_IMPORT_ITEM_CONFLICT",
        "该商品编码与本次药品资料不一致，请核对已有商品。",
        false,
      );
    }
    return {
      itemCode: item.data.item_code,
      itemName: item.data.item_name,
      stockUom: item.data.stock_uom,
    };
  }

  async postPurchaseReceipt(
    raw: ErpPurchaseReceiptInput,
  ): Promise<ErpPurchaseReceiptResult> {
    receiptInputSchema.parse(raw);
    try {
      return await this.performReceipt(raw);
    } catch (error) {
      if (error instanceof z.ZodError) invalidResponse();
      throw error;
    }
  }
  private async performReceipt(
    raw: ErpPurchaseReceiptInput,
  ): Promise<ErpPurchaseReceiptResult> {
    const input = receiptInputSchema.parse(raw);
    this.assertScope(input.scope);
    await this.requireMetadata(
      "Purchase Receipt",
      [
        "custom_ai_clinic_tenant_id",
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_payload_hash",
        "custom_ai_clinic_operation_hash",
        "custom_ai_clinic_source_event_id",
        "custom_ai_clinic_correlation_id",
        "custom_ai_clinic_revision_hash",
      ],
      "custom_ai_clinic_operation_hash",
    );
    if (input.warehouseCode !== this.options.warehouseCode) {
      throw new AppError(
        409,
        "ERP_IMPORT_WAREHOUSE_MISMATCH",
        "请选择本诊所已配置的收货仓库。",
        false,
      );
    }
    const operationHash = drugReceiptOperationHash(input);
    const payloadHash = drugReceiptPayloadHash(input);
    let receipt = await this.findReceipt(input, operationHash);
    const choices = await this.getImportOptions(input.scope);
    if (
      !choices.suppliers.some(
        (supplier) => supplier.code === input.supplierCode,
      )
    ) {
      throw new AppError(
        409,
        "ERP_IMPORT_SUPPLIER_UNCONFIRMED",
        "请从本诊所供应商列表选择供货公司。",
        false,
      );
    }
    if (
      receipt &&
      raw.revisionFrom &&
      (receipt.custom_ai_clinic_revision_hash ||
        receipt.custom_ai_clinic_payload_hash) !== payloadHash
    ) {
      const previous = receiptInputSchema.parse(raw.revisionFrom);
      if (
        drugReceiptOperationHash(previous) !== operationHash ||
        receipt.docstatus !== 0
      )
        throw new AppError(
          409,
          "ERP_IMPORT_RECEIPT_REVISION_BLOCKED",
          "原单已入库或状态不明，不能修改；请核对原单。",
          false,
        );
      await this.validateReceipt(
        receipt,
        previous,
        drugReceiptPayloadHash(previous),
      );
      const changed = await this.write(
        `/api/resource/Purchase%20Receipt/${encodeURIComponent(receipt.name)}`,
        {
          supplier: input.supplierCode,
          items: await this.buildReceiptItems(input),
          custom_ai_clinic_revision_hash: payloadHash,
        },
        "PUT",
      );
      receipt = await this.findReceipt(input, operationHash);
      if (
        !receipt ||
        (receipt.custom_ai_clinic_revision_hash ||
          receipt.custom_ai_clinic_payload_hash) !== payloadHash
      ) {
        if (changed && changed.status >= 400) this.writeRejected();
        return { outcome: "UNKNOWN" };
      }
    }
    if (!receipt) {
      const items = await this.buildReceiptItems(input);
      const created = await this.write("/api/resource/Purchase%20Receipt", {
        company: this.options.company,
        supplier: input.supplierCode,
        currency: choices.currency,
        set_warehouse: input.warehouseCode,
        ignore_pricing_rule: 1,
        items,
        custom_ai_clinic_tenant_id: input.scope.tenantId,
        custom_ai_clinic_clinic_id: input.scope.clinicId,
        custom_ai_clinic_operation_hash: operationHash,
        custom_ai_clinic_payload_hash: payloadHash,
        custom_ai_clinic_source_event_id: input.sourceEventId,
        custom_ai_clinic_correlation_id: input.correlationId,
        remarks:
          "[AI Clinic OS] 经人工核对的采购收货草稿；供应商发票另行确认。",
      });
      receipt = await this.findReceipt(input, operationHash);
      if (!receipt) {
        if (created && created.status >= 400) this.writeRejected();
        return { outcome: "UNKNOWN" };
      }
    }
    if (receipt.currency !== choices.currency) invalidResponse();
    await this.validateReceipt(receipt, input, payloadHash);
    if (receipt.docstatus === 2) {
      throw new AppError(
        409,
        "ERP_IMPORT_RECEIPT_CANCELLED",
        "原采购收货单已作废，请核对原单后处理。",
        false,
      );
    }
    if (receipt.docstatus === 0) {
      if (
        raw.revisionFrom !== undefined ||
        input.approvedTotal === undefined ||
        canonical(input.approvedTotal) !== canonical(receipt.grand_total)
      ) {
        return {
          outcome: "REVIEW_REQUIRED",
          purchaseReceiptId: receipt.name,
          totalAmount: receipt.grand_total,
          currency: receipt.currency,
        };
      }
      const submitted = await this.write(
        `/api/v2/document/Purchase%20Receipt/${encodeURIComponent(receipt.name)}/method/submit`,
        {},
      );
      receipt = await this.findReceipt(input, operationHash);
      if (!receipt || receipt.docstatus !== 1) {
        if (submitted && submitted.status >= 400) this.writeRejected();
        return { outcome: "UNKNOWN" };
      }
      await this.validateReceipt(receipt, input, payloadHash);
    }
    return await this.verifyLedger(receipt, input);
  }

  private async buildReceiptItems(input: z.infer<typeof receiptInputSchema>) {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: this.options.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(this.now());
    const items = [];
    for (const line of input.lines) {
      if (line.expiryDate < today) {
        throw new AppError(
          409,
          "ERP_IMPORT_EXPIRED_BATCH",
          "清单中有已过期药品，请按退货或隔离流程处理。",
          false,
        );
      }
      const item = itemSchema.parse(await this.get("Item", line.erpItemCode));
      if (
        item.disabled ||
        (line.drugName && line.drugName !== item.item_name) ||
        (line.specification &&
          line.specification !== item.custom_ai_clinic_specification) ||
        (line.manufacturer &&
          line.manufacturer !== item.custom_ai_clinic_manufacturer) ||
        item.custom_ai_clinic_tenant_id !== input.scope.tenantId ||
        item.custom_ai_clinic_clinic_id !== input.scope.clinicId
      ) {
        throw new AppError(
          409,
          "ERP_IMPORT_ITEM_UNCONFIRMED",
          "药品尚未与本诊所库存商品确认关联。",
          false,
        );
      }
      const candidates = item.uoms.filter((unit) => unit.uom === line.uom);
      const factor =
        line.uom === item.stock_uom
          ? "1"
          : candidates.length === 1
            ? candidates[0]!.conversion_factor
            : "";
      if (!positive.safeParse(factor).success) {
        throw new AppError(
          409,
          "ERP_IMPORT_UNIT_CONVERSION_REQUIRED",
          "采购单位没有明确换算，请管理员在库存商品中确认后重试。",
          false,
        );
      }
      const batch = batchCode(
        input.scope,
        line.erpItemCode,
        line.batchId,
        line.expiryDate,
      );
      let existingBatch = await this.get("Batch", batch, true);
      if (!existingBatch) {
        await this.write("/api/resource/Batch", {
          batch_id: batch,
          item: line.erpItemCode,
          expiry_date: line.expiryDate,
          supplier: input.supplierCode,
          description: `原进货批号：${line.batchId}`,
        });
        existingBatch = await this.get("Batch", batch, true);
      }
      const parsedBatch = z
        .object({
          item: text,
          expiry_date: z.string(),
          disabled: z.number().optional().default(0),
        })
        .safeParse(existingBatch);
      if (
        !parsedBatch.success ||
        parsedBatch.data.item !== line.erpItemCode ||
        parsedBatch.data.expiry_date !== line.expiryDate ||
        parsedBatch.data.disabled
      )
        invalidResponse();
      items.push({
        item_code: line.erpItemCode,
        qty: erpNumeric(line.quantity),
        received_qty: erpNumeric(line.quantity),
        uom: line.uom,
        stock_uom: item.stock_uom,
        conversion_factor: erpNumeric(factor),
        rate: erpNumeric(line.unitPrice),
        allow_zero_valuation_rate: canonical(line.unitPrice) === "0" ? 1 : 0,
        warehouse: input.warehouseCode,
        batch_no: batch,
        use_serial_batch_fields: 1,
      });
    }
    return items;
  }

  private async validateReceipt(
    receipt: Receipt,
    input: z.infer<typeof receiptInputSchema>,
    payloadHash: string,
  ): Promise<void> {
    const matches =
      receipt.company === this.options.company &&
      receipt.supplier === input.supplierCode &&
      receipt.custom_ai_clinic_tenant_id === input.scope.tenantId &&
      receipt.custom_ai_clinic_clinic_id === input.scope.clinicId &&
      (receipt.custom_ai_clinic_revision_hash ||
        receipt.custom_ai_clinic_payload_hash) === payloadHash &&
      receipt.items.length === input.lines.length &&
      receipt.items.every((actual, index) => {
        const source = input.lines[index]!;
        return (
          actual.item_code === source.erpItemCode &&
          actual.uom === source.uom &&
          canonical(actual.qty) === canonical(source.quantity) &&
          canonical(actual.rate) === canonical(source.unitPrice) &&
          actual.warehouse === input.warehouseCode &&
          canonical(actual.stock_qty) ===
            product(source.quantity, actual.conversion_factor) &&
          (!actual.batch_no ||
            actual.batch_no ===
              batchCode(
                input.scope,
                source.erpItemCode,
                source.batchId,
                source.expiryDate,
              ))
        );
      });
    if (!matches)
      throw new AppError(
        409,
        "ERP_IMPORT_IDEMPOTENCY_CONFLICT",
        "原收货单与本次草稿不一致，已停止提交。",
        false,
      );
    for (let index = 0; index < receipt.items.length; index++) {
      const actual = receipt.items[index]!;
      const source = input.lines[index]!;
      const expectedBatch = batchCode(
        input.scope,
        source.erpItemCode,
        source.batchId,
        source.expiryDate,
      );
      if (!actual.batch_no) {
        if (!actual.serial_and_batch_bundle) invalidResponse();
        await this.verifyBundle(
          actual.serial_and_batch_bundle,
          actual.item_code,
          input.warehouseCode,
          expectedBatch,
          actual.stock_qty,
        );
      }
      if (receipt.docstatus === 0) {
        const item = itemSchema.parse(
          await this.get("Item", source.erpItemCode),
        );
        const units = item.uoms.filter((unit) => unit.uom === source.uom);
        const factor =
          source.uom === item.stock_uom
            ? "1"
            : units.length === 1
              ? units[0]!.conversion_factor
              : "";
        const dateParts = new Intl.DateTimeFormat("en", {
          timeZone: this.options.timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(this.now());
        const part = (type: string) =>
          dateParts.find((entry) => entry.type === type)?.value;
        const today = `${part("year")}-${part("month")}-${part("day")}`;
        if (
          item.disabled ||
          (source.drugName && source.drugName !== item.item_name) ||
          (source.specification &&
            source.specification !== item.custom_ai_clinic_specification) ||
          (source.manufacturer &&
            source.manufacturer !== item.custom_ai_clinic_manufacturer) ||
          item.custom_ai_clinic_tenant_id !== input.scope.tenantId ||
          item.custom_ai_clinic_clinic_id !== input.scope.clinicId ||
          !factor ||
          canonical(factor) !== canonical(actual.conversion_factor) ||
          source.expiryDate < today
        ) {
          throw new AppError(
            409,
            "ERP_IMPORT_RECEIPT_REVIEW_REQUIRED",
            "商品状态、效期或采购单位换算已变化，请重新核对收货草稿。",
            false,
          );
        }
        const batch = z
          .object({
            item: text,
            expiry_date: z.string(),
            disabled: z.number().optional().default(0),
          })
          .parse(await this.get("Batch", expectedBatch));
        if (
          batch.item !== source.erpItemCode ||
          batch.expiry_date !== source.expiryDate ||
          batch.disabled
        )
          invalidResponse();
      }
    }
  }

  private async verifyBundle(
    name: string,
    itemCode: string,
    warehouse: string,
    batch: string,
    quantity: string,
  ): Promise<void> {
    const bundle = z
      .object({
        item_code: text,
        warehouse: text,
        entries: z.array(z.object({ batch_no: text, qty: erpDecimal })).min(1),
      })
      .parse(await this.get("Serial and Batch Bundle", name));
    if (
      bundle.item_code !== itemCode ||
      bundle.warehouse !== warehouse ||
      bundle.entries.length !== 1 ||
      bundle.entries[0]!.batch_no !== batch ||
      canonical(bundle.entries[0]!.qty) !== canonical(quantity)
    ) {
      throw new AppError(
        409,
        "ERP_IMPORT_BATCH_CONFLICT",
        "采购收货单的批次与原草稿不一致，请核对原单。",
        false,
      );
    }
  }

  private async verifyLedger(
    receipt: Receipt,
    input: z.infer<typeof receiptInputSchema>,
  ): Promise<ErpPurchaseReceiptResult> {
    const rows = z
      .array(
        z.object({
          name: text,
          item_code: text,
          warehouse: text,
          voucher_detail_no: text,
          actual_qty: erpDecimal,
          batch_no: z.string().nullable().optional(),
          serial_and_batch_bundle: z.string().nullable().optional(),
        }),
      )
      .parse(
        await this.list(
          "Stock Ledger Entry",
          [
            "name",
            "item_code",
            "warehouse",
            "voucher_detail_no",
            "actual_qty",
            "batch_no",
            "serial_and_batch_bundle",
          ],
          [
            ["voucher_type", "=", "Purchase Receipt"],
            ["voucher_no", "=", receipt.name],
            ["company", "=", this.options.company],
            ["is_cancelled", "=", 0],
          ],
          1001,
        ),
      );
    if (rows.length !== receipt.items.length) return { outcome: "UNKNOWN" };
    for (let index = 0; index < receipt.items.length; index++) {
      const item = receipt.items[index]!;
      const source = input.lines[index]!;
      const matching = rows.filter(
        (row) => row.voucher_detail_no === item.name,
      );
      if (matching.length !== 1) return { outcome: "UNKNOWN" };
      const ledger = matching[0]!;
      if (
        ledger.item_code !== item.item_code ||
        ledger.warehouse !== input.warehouseCode ||
        canonical(ledger.actual_qty) !== canonical(item.stock_qty)
      )
        return { outcome: "UNKNOWN" };
      const expectedBatch = batchCode(
        input.scope,
        source.erpItemCode,
        source.batchId,
        source.expiryDate,
      );
      if (ledger.batch_no !== expectedBatch) {
        if (!ledger.serial_and_batch_bundle) return { outcome: "UNKNOWN" };
        await this.verifyBundle(
          ledger.serial_and_batch_bundle,
          item.item_code,
          input.warehouseCode,
          expectedBatch,
          item.stock_qty,
        );
      }
    }
    const stockLedgerEntryIds = rows.map((row) => row.name).sort();
    return {
      outcome: "POSTED",
      purchaseReceiptId: receipt.name,
      totalAmount: receipt.grand_total,
      currency: receipt.currency,
      stockLedgerEntryIds,
      verificationHash: hash({ receipt, ledger: rows }),
      verifiedAt: this.now().toISOString(),
    };
  }

  private async findReceipt(
    input: z.infer<typeof receiptInputSchema>,
    operationHash: string,
  ): Promise<Receipt | undefined> {
    const found = z.array(z.object({ name: text })).parse(
      await this.list(
        "Purchase Receipt",
        ["name"],
        [
          ["custom_ai_clinic_operation_hash", "=", operationHash],
          ["custom_ai_clinic_tenant_id", "=", input.scope.tenantId],
          ["custom_ai_clinic_clinic_id", "=", input.scope.clinicId],
          ["company", "=", this.options.company],
        ],
        2,
      ),
    );
    if (found.length > 1) invalidResponse();
    if (!found[0]) return undefined;
    const receipt = receiptSchema.parse(
      await this.get("Purchase Receipt", found[0].name),
    );
    if (receipt.custom_ai_clinic_operation_hash !== operationHash)
      invalidResponse();
    return receipt;
  }

  private async list(
    doctype: string,
    fields: string[],
    filters: unknown[],
    limit: number,
  ): Promise<unknown[]> {
    const params = new URLSearchParams({
      fields: JSON.stringify(fields),
      filters: JSON.stringify(filters),
      limit_page_length: String(limit),
      order_by: "name asc",
    });
    const response = await this.request(
      `/api/resource/${encodeURIComponent(doctype)}?${params}`,
      "GET",
    );
    if (!response || response.status !== 200) this.readFailure(response);
    return z
      .object({ data: z.array(z.unknown()).max(limit) })
      .parse(response.body).data;
  }
  private async requireMetadata(
    doctype: string,
    required: string[],
    uniqueField?: string,
  ): Promise<void> {
    if (this.checkedMetadata.has(doctype)) return;
    const response = await this.request(
      `/api/v2/doctype/${encodeURIComponent(doctype)}/meta`,
      "GET",
    );
    if (!response || response.status !== 200) this.readFailure(response);
    const parsed = z
      .object({
        data: z.object({
          fields: z.array(
            z.object({
              fieldname: z.string(),
              unique: z.union([z.number(), z.boolean()]).optional(),
            }),
          ),
        }),
      })
      .safeParse(response.body);
    if (
      !parsed.success ||
      required.some(
        (name) =>
          !parsed.data.data.fields.some((field) => field.fieldname === name),
      ) ||
      (uniqueField &&
        !parsed.data.data.fields.some(
          (field) => field.fieldname === uniqueField && !!field.unique,
        ))
    ) {
      throw new AppError(
        503,
        "ERP_IMPORT_SCHEMA_REQUIRED",
        "库存连接尚未完成收货设置，可先保存草稿。请联系系统维护人员。",
        false,
      );
    }
    this.checkedMetadata.add(doctype);
  }
  private async get(
    doctype: string,
    name: string,
    allowMissing = false,
  ): Promise<unknown | undefined> {
    const response = await this.request(
      `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`,
      "GET",
    );
    if (allowMissing && response?.status === 404) return undefined;
    if (!response || response.status !== 200) this.readFailure(response);
    return z.object({ data: z.unknown() }).parse(response.body).data;
  }
  private readFailure(response: HttpResult | undefined): never {
    if (response?.status === 401 || response?.status === 403) {
      throw new AppError(
        503,
        "ERP_IMPORT_PERMISSION_REQUIRED",
        "库存连接没有完成收货所需权限，请管理员检查配置。",
        false,
      );
    }
    throw new AppError(
      503,
      "ERP_IMPORT_READ_UNAVAILABLE",
      "库存系统暂时无法核对记录，请保留草稿后重试。",
      true,
    );
  }
  private async write(
    path: string,
    body: unknown,
    method: "POST" | "PUT" = "POST",
  ): Promise<HttpResult | undefined> {
    const response = await this.request(path, method, body);
    if (!response || response.status >= 500) return undefined;
    if (response.status < 200 || response.status >= 300) {
      if (response.status === 401 || response.status === 403)
        this.readFailure(response);
      return response;
    }
    return response;
  }
  private writeRejected(): never {
    throw new AppError(
      409,
      "ERP_IMPORT_WRITE_REJECTED",
      "库存系统未接受本次资料，请核对商品、单位、批号与价格。",
      false,
    );
  }
  private async request(
    path: string,
    method: "GET" | "POST" | "PUT",
    body?: unknown,
  ): Promise<HttpResult | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs ?? 10_000,
    );
    try {
      const response = await this.fetchImpl(
        new URL(path, this.options.baseUrl),
        {
          method,
          headers: {
            Host: this.options.siteHost,
            Authorization: `token ${this.options.apiKey}:${this.options.apiSecret}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: controller.signal,
        },
      );
      return { status: response.status, body: await response.json() };
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
