import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
// Only explicit pre-receipt validation failures permit correction. Unknown outcomes remain locked.
export function isIntakeFailureBeforeReceipt(
  code: string | undefined,
): boolean {
  return [
    "ERP_IMPORT_UNIT_CONVERSION_REQUIRED",
    "ERP_IMPORT_EXPIRED_BATCH",
    "ERP_IMPORT_ITEM_UNCONFIRMED",
    "DRAFT_CORRECTED_BEFORE_ERP_RECEIPT",
  ].includes(code ?? "");
}

export const optionalString = z
  .string()
  .trim()
  .max(256)
  .transform((v) => (v.length > 0 ? v : undefined))
  .optional();

export const optionalShelfLocation = z
  .string()
  .trim()
  .max(128)
  .transform((v) => (v.length > 0 ? v : null))
  .nullable()
  .optional();

export function generateDefaultDrugCode(
  name: string,
  specification?: string,
): string {
  const cleanName = (name || "").replace(/[^\w\u4e00-\u9fa5]/g, "").trim();
  const cleanSpec = (specification || "").replace(/[^\w]/g, "").trim();
  const hash = createHash("md5")
    .update(`${cleanName}:${cleanSpec}`)
    .digest("hex")
    .slice(0, 6)
    .toUpperCase();
  return `YP-${hash}`;
}
export function drugShelfLookupKey(
  name: string,
  specification: string,
  manufacturer?: string | null,
): string {
  const base = `${name.trim().toLowerCase()}::${specification.trim().toLowerCase()}`;
  return manufacturer?.trim()
    ? `${base}::${manufacturer.trim().toLowerCase()}`
    : base;
}

export const createDrugManualSchema = z.object({
  name: z.string().trim().min(1, "药品名称不能为空").max(256),
  genericName: optionalString,
  brandName: optionalString,
  specification: optionalString,
  manufacturer: optionalString,
  dosageForm: optionalString,
  category: optionalString,
  baseStockUnit: z.string().trim().min(1, "基础库存单位不能为空").max(64),
  shelfLocation: optionalShelfLocation,
  erpItemCode: z
    .string()
    .trim()
    .max(140)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  dispensingUnit: optionalString,
  unitConversionVersion: optionalString,
  humanConfirmed: z.boolean().refine((val) => val === true, {
    message: "必须由工作人员人工确认药品信息",
  }),
});

export type CreateDrugManualInput = z.infer<typeof createDrugManualSchema>;

export const updateShelfLocationSchema = z.object({
  shelfLocation: z
    .string()
    .trim()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  notes: optionalString,
  humanConfirmed: z.literal(true, {
    message: "必须由工作人员人工确认货位修改",
  }),
});

export type UpdateShelfLocationInput = z.infer<
  typeof updateShelfLocationSchema
>;

export interface DrugCatalogImportDraftRow {
  rowNumber: number;
  rawText: string;
  name: string;
  genericName?: string | undefined;
  specification?: string | undefined;
  manufacturer?: string | undefined;
  dosageForm?: string | undefined;
  baseStockUnit: string;
  shelfLocation: string | null;
  autoMatchedLocation?: boolean | undefined;
  erpItemCode?: string | undefined;
  confidence: number;
  errors: string[];
  status: "VALID" | "WARNING" | "INVALID";
}

export const confirmDrugImportRowSchema = createDrugManualSchema
  .omit({ humanConfirmed: true })
  .extend({
    rowNumber: z.number().int().positive().max(1001),
    rawText: z.string().max(8192).default(""),
    shelfLocation: z.string().trim().max(128).nullable().default(null),
    confidence: z.number().min(0).max(1),
    errors: z.array(z.string().max(256)).max(20),
    status: z.enum(["VALID", "WARNING"]),
  });

export interface IntakeDraftLine {
  id: string;
  rowNumber: number;
  rawText?: string | undefined;
  catalogItemId: string | null;
  drugName: string;
  specification?: string | undefined;
  manufacturer?: string | undefined;
  erpItemCode: string;
  batchId: string;
  expiryDate: string; // YYYY-MM-DD
  quantity: string; // decimal
  uom: string;
  unitPrice: string; // decimal
  shelfLocation: string | null;
  autoMatchedLocation?: boolean | undefined;
  confidence: number;
  matchStatus: "MATCHED" | "AMBIGUOUS" | "UNRESOLVED";
  errors: string[];
}

export interface IntakeDraft {
  id: string;
  draftType: "MANUAL" | "SPREADSHEET" | "OCR_IMAGE";
  status: "DRAFT" | "CONFIRMED" | "POSTED" | "CANCELLED";
  warehouseCode: string;
  supplierName?: string | undefined;
  sourceFileName?: string | undefined;
  sourceFileSha256?: string | undefined;
  lines: IntakeDraftLine[];
  erpStockEntryId?: string | undefined;
  purchaseReceipt?:
    | {
        draftId: string;
        status: "REVIEW_REQUIRED" | "POSTED";
        purchaseReceiptId: string;
        totalAmount: string;
        currency: string;
        supplierCode?: string;
        stockLedgerEntryIds?: string[];
        verificationHash?: string;
        postedAt?: string;
      }
    | undefined;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
  sourceSheetName?: string | undefined;
  sourceAlreadyExists?: boolean;
}
export function suggestIntakeInventoryItems(
  lines: IntakeDraftLine[],
  items: Array<{
    code: string;
    name: string;
    specification: string;
    manufacturer: string;
  }>,
): IntakeDraftLine[] {
  return lines.map((line) => {
    if (!line.specification || !line.manufacturer) return line;
    const candidates = items.filter(
      (item) =>
        item.name === line.drugName &&
        item.specification === line.specification &&
        item.manufacturer === line.manufacturer,
    );
    return candidates.length === 1
      ? { ...line, erpItemCode: candidates[0]!.code, matchStatus: "MATCHED" }
      : line;
  });
}

export const intakeDraftLineSchema = z.object({
  id: z.string().min(1),
  rowNumber: z.number().int().positive(),
  rawText: z.string().optional(),
  catalogItemId: z.string().uuid().nullable(),
  drugName: z.string().trim().min(1),
  specification: optionalString,
  manufacturer: optionalString,
  erpItemCode: z.string().default(""),
  batchId: z.string().trim().min(1, "批号不能为空"),
  expiryDate: z
    .string()
    .refine(isValidIsoDate, "效期须为真实的 YYYY-MM-DD 日期"),
  quantity: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/)
    .refine((v) => Number(v) > 0),
  uom: z.string().trim().min(1, "采购单位不能为空"),
  unitPrice: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/, "单价格式必须为合法金额"),
  shelfLocation: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  matchStatus: z.enum(["MATCHED", "AMBIGUOUS", "UNRESOLVED"]),
  errors: z.array(z.string()),
});
// Missing/uncertain values may be retained in a draft. Formal receipt validation is separate.
export const saveIntakeDraftLineSchema = intakeDraftLineSchema.extend({
  rawText: z.string().max(8192).optional(),
  drugName: z.string().trim().max(256),
  erpItemCode: z.string().trim().max(140).default(""),
  batchId: z.string().trim().max(140),
  expiryDate: z.string().trim().max(32),
  quantity: z.string().trim().max(64),
  uom: z.string().trim().max(64),
  unitPrice: z.string().trim().max(64),
  shelfLocation: z.string().trim().max(128).nullable(),
  errors: z.array(z.string().max(256)).max(20),
});

export const postIntakeSchema = z.object({
  draftId: z.string().uuid("进货草稿 ID 格式非法"),
  idempotencyKey: z.string().trim().min(8).max(128),
  warehouseCode: z.string().trim().min(1, "仓库编码不能为空"),
  supplierCode: z.string().trim().min(1).max(140).optional(),
  approvedTotal: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/)
    .optional(),
  lines: z
    .array(
      z.object({
        drugName: z.string().trim().min(1),
        erpItemCode: z.string().trim().min(1, "请选择该行对应的库存药品"),
        batchId: z.string().trim().min(1, "批号不能为空"),
        expiryDate: z
          .string()
          .refine(isValidIsoDate, "效期须为真实的 YYYY-MM-DD 日期"),
        quantity: z
          .string()
          .regex(
            /^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/,
            "数量必须为合法的正小数",
          )
          .refine((value) => Number(value) > 0, "数量必须大于 0"),
        uom: z.string().trim().min(1, "单位不能为空"),
        unitPrice: z
          .string()
          .regex(
            /^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/,
            "单价格式必须为合法金额",
          ),
        shelfLocation: optionalShelfLocation,
      }),
    )
    .min(1, "至少包含一行进货条目"),
  humanConfirmed: z.literal(true, {
    message: "必须由工作人员人工复核进货行与单据",
  }),
});

export type PostIntakeInput = z.infer<typeof postIntakeSchema>;

export type IntakeTargetField =
  | "drugName"
  | "specification"
  | "uom"
  | "batchId"
  | "expiryDate"
  | "quantity"
  | "unitPrice"
  | "shelfLocation"
  | "erpItemCode"
  | "manufacturer";

export interface IntakeLayoutDetectionResult {
  headerRowIndex: number;
  headers: string[];
  fieldIndices: Partial<Record<IntakeTargetField, number>>;
  ignoredColumns: Array<{ index: number; name: string }>;
}

interface FieldDetector {
  field: IntakeTargetField;
  exact: string[];
  patterns: RegExp[];
  exclude: RegExp[];
  score: number;
}

const INTAKE_DETECTORS: FieldDetector[] = [
  {
    field: "drugName",
    exact: [
      "药品名称",
      "商品名称",
      "品名",
      "通用名",
      "药名",
      "drug name",
      "item name",
      "product name",
    ],
    patterns: [/药名/, /商品名/, /品名/, /通用名/, /^药品$/, /^商品$/],
    exclude: [
      /往来/,
      /单位/,
      /厂家/,
      /企业/,
      /供应商/,
      /客户/,
      /机构/,
      /生产/,
      /产地/,
    ],
    score: 10,
  },
  {
    field: "specification",
    exact: [
      "商品规格",
      "规格型号",
      "包装规格",
      "规格",
      "spec",
      "specification",
    ],
    patterns: [/规格/, /包装型号/],
    exclude: [],
    score: 8,
  },
  {
    field: "batchId",
    exact: [
      "生产批号",
      "商品批号",
      "产品批号",
      "批号",
      "批次",
      "batch",
      "lot",
      "batch no",
      "lot no",
    ],
    patterns: [/^批号$/, /生产批号/, /商品批号/, /批次号/],
    exclude: [/批准文号/, /准字/, /注册证/, /批件/],
    score: 9,
  },
  {
    field: "expiryDate",
    exact: [
      "有效期至",
      "有效期",
      "失效期",
      "失效日期",
      "效期",
      "exp",
      "expiry",
      "expiry date",
      "valid until",
    ],
    patterns: [/有效期至/, /失效期/, /^效期$/, /有效期/, /保质期至/],
    exclude: [
      /订单/,
      /提交/,
      /出库/,
      /入库/,
      /生产日期/,
      /开票/,
      /开单/,
      /创建/,
      /更新/,
    ],
    score: 9,
  },
  {
    field: "quantity",
    exact: [
      "进货数量",
      "入库数量",
      "采购数量",
      "实收数量",
      "数量",
      "数量/件",
      "qty",
      "quantity",
      "count",
    ],
    patterns: [/入库数量/, /进货数量/, /实收数量/, /^数量$/, /采购数量/],
    exclude: [/质量标准/, /质量/, /标准/, /金额/, /单价/, /序号/],
    score: 9,
  },
  {
    field: "uom",
    exact: ["包装单位", "基本单位", "采购单位", "单位", "uom", "unit"],
    patterns: [/^单位$/, /包装单位/, /基本单位/, /采购单位/],
    exclude: [/往来单位/, /生产单位/, /核算单位/, /单位名称/, /供货单位/],
    score: 8,
  },
  {
    field: "unitPrice",
    exact: [
      "含税单价",
      "采购单价",
      "进价",
      "单价",
      "价格",
      "含税价",
      "price",
      "unit price",
    ],
    patterns: [/含税单价/, /采购单价/, /^单价$/, /^价格$/, /^进价$/],
    exclude: [
      /总金额/,
      /^金额$/,
      /折扣金额/,
      /折扣价/,
      /总额/,
      /价税合计/,
      /税额/,
    ],
    score: 8,
  },
  {
    field: "shelfLocation",
    exact: [
      "摆放货位",
      "建议货位",
      "货位",
      "库位",
      "货架",
      "货位号",
      "shelf",
      "location",
      "bin",
    ],
    patterns: [/货位/, /库位/, /货架/, /摆放/],
    exclude: [/单位/],
    score: 7,
  },
  {
    field: "erpItemCode",
    exact: [
      "erp编码",
      "erp商品编码",
      "商品编码",
      "物料编码",
      "物料号",
      "item code",
      "item no",
      "sku",
    ],
    patterns: [/erp编码/, /erp商品编码/, /商品编码/, /物料编码/, /^编码$/],
    exclude: [/国家码/, /医保码/, /本位码/, /条形码/, /69码/],
    score: 7,
  },
  {
    field: "manufacturer",
    exact: [
      "生产厂家",
      "生产企业",
      "上市许可持有人",
      "生产厂商",
      "厂家",
      "manufacturer",
    ],
    patterns: [/生产厂家/, /生产企业/, /^厂家$/],
    exclude: [],
    score: 6,
  },
];

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

export function normalizeDateString(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  // Check Excel serial number (e.g. 45000 ~ 55000 is years 2023 ~ 2050)
  const num = Number(s);
  if (
    !Number.isNaN(num) &&
    num > 30000 &&
    num < 70000 &&
    Number.isInteger(num)
  ) {
    const date = new Date(Math.round((num - 25569) * 86400 * 1000));
    if (!Number.isNaN(date.getTime())) {
      const y = date.getUTCFullYear();
      const m = String(date.getUTCMonth() + 1).padStart(2, "0");
      const d = String(date.getUTCDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
  }

  // 2027/04/18 or 2027.04.18 or 2027-04-18
  const matchYmd = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
  if (matchYmd) {
    const y = matchYmd[1];
    const m = matchYmd[2]!.padStart(2, "0");
    const d = matchYmd[3]!.padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  // 20270418
  const matchCompact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (matchCompact) {
    return `${matchCompact[1]}-${matchCompact[2]}-${matchCompact[3]}`;
  }

  // Month-only expiry has no confirmed day; keep it incomplete for review.
  return s.replace(/[./]/g, "-");
}

export function normalizeQuantityString(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) {
    return s.replace(/,/g, "");
  }
  const match = s.match(
    /^(\d+(?:\.\d+)?)(?:\s*(?:盒|瓶|支|袋|片|粒|板|包|件)(?:装)?)?$/,
  );
  if (match) return match[1]!;
  return s;
}

export function normalizePriceString(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const cleaned = s
    .replace(/^[¥$￥]\s*/, "")
    .replace(/\s*元$/, "")
    .trim();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)) {
    return cleaned.replace(/,/g, "");
  }
  return cleaned;
}

export function detectIntakeSpreadsheetLayout(
  matrix: string[][],
  customMapping?: Partial<Record<IntakeTargetField, number>>,
): IntakeLayoutDetectionResult {
  if (matrix.length === 0) {
    return {
      headerRowIndex: 0,
      headers: [],
      fieldIndices: {},
      ignoredColumns: [],
    };
  }

  // Scan first up to 10 rows to detect real table header
  let bestHeaderRowIndex = 0;
  let maxScore = -1;

  const maxScanRows = Math.min(matrix.length, 10);
  for (let r = 0; r < maxScanRows; r++) {
    const row = matrix[r] || [];
    const nonEmptyCells = row.filter((c) => String(c).trim().length > 0);
    if (nonEmptyCells.length <= 1) continue;

    // Check if whole row looks like title banner
    const rowText = row.join(" ");
    if (
      /清单|单据编号|对账单|发票|通知单/.test(rowText) &&
      nonEmptyCells.length < 5
    ) {
      continue;
    }

    let score = 0;
    const matchedFields = new Set<IntakeTargetField>();

    for (const cell of row) {
      const text = String(cell).trim().toLowerCase();
      if (!text) continue;

      for (const detector of INTAKE_DETECTORS) {
        if (matchedFields.has(detector.field)) continue;
        const isExclude = detector.exclude.some((ex) => ex.test(text));
        if (isExclude) continue;

        const isExact = detector.exact.some((ex) => ex.toLowerCase() === text);
        const isPattern = detector.patterns.some((p) => p.test(text));

        if (isExact) {
          score += detector.score * 2;
          matchedFields.add(detector.field);
          break;
        } else if (isPattern) {
          score += detector.score;
          matchedFields.add(detector.field);
          break;
        }
      }
    }

    if (score > maxScore) {
      maxScore = score;
      bestHeaderRowIndex = r;
    }
  }

  if (maxScore <= 0) bestHeaderRowIndex = -1;
  const headerRow =
    bestHeaderRowIndex >= 0
      ? matrix[bestHeaderRowIndex] || []
      : Array.from(
          { length: Math.max(...matrix.map((row) => row.length)) },
          (_, index) => `列${index + 1}`,
        );
  const headers = headerRow.map((c) => String(c).trim());
  const fieldIndices: Partial<Record<IntakeTargetField, number>> = {};
  const assignedCols = new Set<number>();
  const suppressedFields = new Set<IntakeTargetField>();

  // 1. Apply custom mapping overrides first if valid
  if (customMapping) {
    for (const [field, colIdx] of Object.entries(customMapping) as Array<
      [IntakeTargetField, number | undefined]
    >) {
      if (colIdx === -1) {
        suppressedFields.add(field);
        continue;
      }
      if (
        colIdx !== undefined &&
        colIdx >= 0 &&
        colIdx < headers.length &&
        !assignedCols.has(colIdx)
      ) {
        fieldIndices[field] = colIdx;
        assignedCols.add(colIdx);
      }
    }
  }

  // 2. Exact match pass
  for (const detector of INTAKE_DETECTORS) {
    if (
      fieldIndices[detector.field] !== undefined ||
      suppressedFields.has(detector.field)
    )
      continue;

    for (let c = 0; c < headers.length; c++) {
      if (assignedCols.has(c)) continue;
      const h = headers[c]!.toLowerCase();
      if (!h) continue;

      const isExclude = detector.exclude.some((ex) => ex.test(h));
      if (isExclude) continue;

      const isExact = detector.exact.some((ex) => ex.toLowerCase() === h);
      if (isExact) {
        fieldIndices[detector.field] = c;
        assignedCols.add(c);
        break;
      }
    }
  }

  // 3. Pattern match pass
  for (const detector of INTAKE_DETECTORS) {
    if (
      fieldIndices[detector.field] !== undefined ||
      suppressedFields.has(detector.field)
    )
      continue;

    for (let c = 0; c < headers.length; c++) {
      if (assignedCols.has(c)) continue;
      const h = headers[c]!.toLowerCase();
      if (!h) continue;

      const isExclude = detector.exclude.some((ex) => ex.test(h));
      if (isExclude) continue;

      const isPattern = detector.patterns.some((p) => p.test(h));
      if (isPattern) {
        fieldIndices[detector.field] = c;
        assignedCols.add(c);
        break;
      }
    }
  }

  // Collect ignored columns (any column not mapped to a target field)
  const ignoredColumns: Array<{ index: number; name: string }> = [];
  for (let c = 0; c < headers.length; c++) {
    if (!assignedCols.has(c)) {
      ignoredColumns.push({ index: c, name: headers[c] || `列${c + 1}` });
    }
  }

  return {
    headerRowIndex: bestHeaderRowIndex,
    headers,
    fieldIndices,
    ignoredColumns,
  };
}

function isSummaryOrFooterRow(row: string[], nameIndex: number): boolean {
  const first = row.find((cell) => cell.trim())?.trim() ?? "";
  if (!first) return true;
  const footer =
    /^(?:合计|总计|小计|对公账号|开户行|银行账号|制单人|复核人|业务员|发货人|验收人|总金额|温馨提示|注[:：]|备注[:：])(?:[:：\s]|$)/;
  const name = nameIndex >= 0 ? (row[nameIndex]?.trim() ?? "") : "";
  return footer.test(first) && (!name || footer.test(name));
}

export function parseCsvRows(content: string): string[][] {
  const firstLine = content.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = ["\t", ";", ","].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length,
  )[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const pushCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const pushRow = () => {
    pushCell();
    if (row.some((value) => value)) rows.push(row);
    row = [];
  };
  for (let index = 0; index < content.length; index++) {
    const char = content[index]!;
    if (char === '"') {
      if (quoted && content[index + 1] === '"') {
        cell += '"';
        index++;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      pushCell();
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && content[index + 1] === "\n") index++;
      pushRow();
    } else {
      cell += char;
    }
  }
  if (cell || row.length > 0) pushRow();
  return rows;
}

export function parseDrugCatalogMatrix(
  matrix: string[][],
  customMapping?: Partial<Record<IntakeTargetField, number>>,
  existingLocations?: Map<string, string>,
): {
  rows: DrugCatalogImportDraftRow[];
  layout: IntakeLayoutDetectionResult;
} {
  const layout = detectIntakeSpreadsheetLayout(matrix, customMapping);
  if (matrix.length === 0) return { rows: [], layout };

  const nameIdx = layout.fieldIndices.drugName ?? -1;
  const specIdx = layout.fieldIndices.specification ?? -1;
  const unitIdx = layout.fieldIndices.uom ?? -1;
  const locIdx = layout.fieldIndices.shelfLocation ?? -1;
  const manufacturerIdx = layout.fieldIndices.manufacturer ?? -1;

  const dataRows = matrix.slice(layout.headerRowIndex + 1);
  const rows: DrugCatalogImportDraftRow[] = [];

  for (let idx = 0; idx < dataRows.length; idx++) {
    const row = dataRows[idx]!;
    if (isSummaryOrFooterRow(row, nameIdx)) continue;

    const rowNum = layout.headerRowIndex + 1 + idx + 1;
    const rawText = row.join(" | ");
    const name = ((nameIdx >= 0 ? row[nameIdx] : "") ?? "").trim();
    const specification = ((specIdx >= 0 ? row[specIdx] : "") ?? "").trim();
    const manufacturer =
      manufacturerIdx >= 0 ? row[manufacturerIdx]?.trim() : undefined;
    const baseStockUnit = ((unitIdx >= 0 ? row[unitIdx] : "") ?? "").trim();
    let shelfLocation = (locIdx >= 0 ? row[locIdx]?.trim() : null) || null;
    let autoMatchedLocation = false;

    // 自动读取仓库内同款产品已有物理货位
    if (!shelfLocation && existingLocations && name && specification) {
      const specKey = drugShelfLookupKey(name, specification, manufacturer);
      const matched = existingLocations.get(specKey);
      if (matched) {
        shelfLocation = matched;
        autoMatchedLocation = true;
      }
    }

    const erpItemCode = undefined;

    const errors: string[] = [];
    if (!name) errors.push("药品名称不能为空");
    if (!baseStockUnit) errors.push("单位不能为空");

    const confidence = errors.length === 0 ? 0.95 : 0.5;
    const status = errors.length > 0 ? "INVALID" : "VALID";

    rows.push({
      rowNumber: rowNum,
      rawText,
      name,
      specification: specification || undefined,
      dosageForm: undefined,
      baseStockUnit,
      shelfLocation,
      autoMatchedLocation: autoMatchedLocation || undefined,
      erpItemCode,
      manufacturer,
      confidence,
      errors,
      status,
    });
  }

  return { rows, layout };
}

export function parseDrugCatalogSpreadsheet(
  content: string,
  customMapping?: Partial<Record<IntakeTargetField, number>>,
  existingLocations?: Map<string, string>,
): DrugCatalogImportDraftRow[] {
  const matrix = parseCsvRows(content);
  return parseDrugCatalogMatrix(matrix, customMapping, existingLocations).rows;
}

export function parseDrugCatalogOcrText(
  ocrText: string,
  existingLocations?: Map<string, string>,
): DrugCatalogImportDraftRow[] {
  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .filter((l) => !isSummaryOrFooterRow([l], -1))
    .filter(
      (l) =>
        !/^(?:药品|商品|品名|药名)/.test(l) ||
        !/(?:规格|批号|效期|单位|数量)/.test(l),
    );

  return lines.map((line, idx) => {
    const rowNumber = idx + 1;
    // Heuristic: split by whitespace, commas, or vertical bars
    const tokens = line
      .replace(/^\d+[.、]\s*/, "")
      .split(/[|,\t\s]+/)
      .filter(Boolean);
    const specificationIndex = tokens.findIndex((t) =>
      /\d+(?:mg|g|ml|片|粒|支|瓶|袋)/i.test(t),
    );
    const name =
      specificationIndex > 0
        ? tokens.slice(0, specificationIndex).join("")
        : (tokens[0] ?? "");
    const specification =
      specificationIndex >= 0 ? tokens[specificationIndex] : undefined;
    const baseStockUnit =
      tokens.find((t) => /^(?:盒|瓶|支|盒装|袋|片|粒|支装)$/.test(t)) ?? "";
    const rawLoc = tokens.find((t) => /(?:柜|层|格|架|[A-Z]-\d+)/.test(t));
    let shelfLocation = rawLoc
      ? rawLoc.replace(/^(?:货位|位置|柜位|架位)[:：]?/, "")
      : null;
    let autoMatchedLocation = false;

    if (!shelfLocation && existingLocations && name && specification) {
      const specKey = `${name.toLowerCase()}::${(specification || "").toLowerCase()}`;
      const matched = existingLocations.get(specKey);
      if (matched) {
        shelfLocation = matched;
        autoMatchedLocation = true;
      }
    }

    const erpItemCode = undefined;

    const errors: string[] = [];
    if (name.length < 2) errors.push("OCR 未能识别出清晰的药品名称");
    if (!baseStockUnit) errors.push("OCR 未能确认基础库存单位");

    // OCR confidence calculation based on token density
    let confidence = 0.85;
    if (tokens.length < 2) confidence -= 0.25;
    if (/[?？#]/.test(line) || /\*{2,}/.test(line)) confidence -= 0.3;
    if (errors.length > 0) confidence = Math.min(confidence, 0.4);

    return {
      rowNumber,
      rawText: line,
      name,
      specification,
      dosageForm: undefined,
      baseStockUnit,
      shelfLocation,
      autoMatchedLocation: autoMatchedLocation || undefined,
      erpItemCode,
      confidence: Math.max(0.1, Math.min(1.0, confidence)),
      errors,
      status: errors.length > 0 ? "INVALID" : "WARNING",
    };
  });
}

export interface KnownDrugReference {
  id: string;
  name: string;
  specification?: string;
  erpItemCode?: string;
  baseStockUnit: string;
  shelfLocation?: string | null | undefined;
}

export function parseIntakeMatrix(
  matrix: string[][],
  knownDrugs: KnownDrugReference[],
  customMapping?: Partial<Record<IntakeTargetField, number>>,
  existingLocations?: Map<string, string>,
): { lines: IntakeDraftLine[]; layout: IntakeLayoutDetectionResult } {
  const layout = detectIntakeSpreadsheetLayout(matrix, customMapping);
  if (matrix.length === 0) return { lines: [], layout };

  const nameIdx = layout.fieldIndices.drugName ?? -1;
  const batchIdx = layout.fieldIndices.batchId ?? -1;
  const expIdx = layout.fieldIndices.expiryDate ?? -1;
  const qtyIdx = layout.fieldIndices.quantity ?? -1;
  const uomIdx = layout.fieldIndices.uom ?? -1;
  const priceIdx = layout.fieldIndices.unitPrice ?? -1;
  const locIdx = layout.fieldIndices.shelfLocation ?? -1;
  const specIdx = layout.fieldIndices.specification ?? -1;

  const dataRows = matrix.slice(layout.headerRowIndex + 1);
  const lines: IntakeDraftLine[] = [];

  for (let idx = 0; idx < dataRows.length; idx++) {
    const row = dataRows[idx]!;
    if (isSummaryOrFooterRow(row, nameIdx)) continue;

    const rowNumber = layout.headerRowIndex + 1 + idx + 1;
    const rawText = row.join(" | ");
    const drugName = (nameIdx >= 0 ? row[nameIdx] : "")?.trim() ?? "";
    const specification = (specIdx >= 0 ? row[specIdx] : "")?.trim() ?? "";
    const batchId = (batchIdx >= 0 ? row[batchIdx] : "")?.trim() ?? "";
    const rawExpiry = (expIdx >= 0 ? row[expIdx] : "")?.trim() ?? "";
    const rawQuantity = (qtyIdx >= 0 ? row[qtyIdx] : "")?.trim() ?? "";
    const uom = (uomIdx >= 0 ? row[uomIdx] : "")?.trim() ?? "";
    const rawPrice = (priceIdx >= 0 ? row[priceIdx] : "")?.trim() ?? "";
    let shelfLocation = (locIdx >= 0 ? row[locIdx]?.trim() : null) || null;

    const expiryDate = normalizeDateString(rawExpiry);
    const quantity = normalizeQuantityString(rawQuantity);
    const unitPrice = normalizePriceString(rawPrice);

    let autoMatchedLocation = false;
    if (!shelfLocation && drugName && specification && existingLocations) {
      const matched = existingLocations.get(
        drugShelfLookupKey(
          drugName,
          specification,
          layout.fieldIndices.manufacturer === undefined
            ? undefined
            : row[layout.fieldIndices.manufacturer],
        ),
      );
      if (matched) {
        shelfLocation = matched;
        autoMatchedLocation = true;
      }
    }

    const matched = knownDrugs.filter(
      (d) => d.name.toLowerCase() === drugName.toLowerCase(),
    );
    let matchStatus: "MATCHED" | "AMBIGUOUS" | "UNRESOLVED" = "UNRESOLVED";
    const catalogItemId: string | null = null;
    // Supplier product numbers are source evidence, never the clinic's ERP identity.
    const erpItemCode = "";

    if (matched.length > 0) {
      matchStatus = "AMBIGUOUS";
    }

    const errors: string[] = [];
    if (!drugName) errors.push("药品名称不能为空");
    if (!batchId) errors.push("批号不能为空");
    if (!isValidIsoDate(expiryDate)) {
      errors.push("效期须为真实的 YYYY-MM-DD 日期");
    }
    if (!uom) errors.push("采购单位不能为空");
    if (!/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/.test(unitPrice))
      errors.push("单价须为来源明确的合法金额");
    if (
      !/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/.test(quantity) ||
      Number(quantity) <= 0
    ) {
      errors.push("进货数量必须为大于 0 的数字");
    }

    lines.push({
      id: randomUUID(),
      rowNumber,
      rawText,
      catalogItemId,
      drugName,
      specification: specification || undefined,
      manufacturer:
        (layout.fieldIndices.manufacturer === undefined
          ? undefined
          : row[layout.fieldIndices.manufacturer]?.trim()) || undefined,
      erpItemCode,
      batchId,
      expiryDate,
      quantity,
      uom,
      unitPrice,
      shelfLocation,
      autoMatchedLocation: autoMatchedLocation || undefined,
      confidence: errors.length === 0 ? 0.6 : 0.1,
      matchStatus,
      errors,
    });
  }

  return { lines, layout };
}

export function parseIntakeSpreadsheet(
  content: string,
  knownDrugs: KnownDrugReference[],
  customMapping?: Partial<Record<IntakeTargetField, number>>,
  existingLocations?: Map<string, string>,
): IntakeDraftLine[] {
  const matrix = parseCsvRows(content);
  return parseIntakeMatrix(matrix, knownDrugs, customMapping, existingLocations)
    .lines;
}

export function parseIntakeOcrText(
  ocrText: string,
  knownDrugs: KnownDrugReference[],
  existingLocations?: Map<string, string>,
): IntakeDraftLine[] {
  // Table photos may have explicit column headings. Keep the original rows and
  // reuse the same mapping/validation as spreadsheets; OCR never confirms an item.
  const sourceLines = ocrText.split(/\r?\n/);
  const isOcrHeading = (line: string) => {
    const joined = line.replace(/\s/g, "");
    return (
      /(?:药品名称|商品名称|品名)/.test(joined) &&
      /批号/.test(joined) &&
      /(?:效期|有效期)/.test(joined) &&
      /数量/.test(joined)
    );
  };
  const headerIndexes = sourceLines.flatMap((line, index) =>
    isOcrHeading(line) ? [index] : [],
  );
  if (headerIndexes.length > 1)
    return headerIndexes.flatMap((start, index) =>
      parseIntakeOcrText(
        sourceLines
          .slice(start, headerIndexes[index + 1] ?? sourceLines.length)
          .join("\n"),
        knownDrugs,
        existingLocations,
      ).map((line) => ({ ...line, rowNumber: line.rowNumber + start })),
    );
  const headerIndex = headerIndexes[0] ?? -1;
  if (headerIndex >= 0) {
    const headings = sourceLines[headerIndex]!.replace(/\s/g, "")
      .replace(
        /(药品名称|商品名称|品名|规格|生产厂家|厂家|批号|有效期至|有效期|效期|数量|单位|单价|金额)/g,
        "\t$1\t",
      )
      .split(/\t+/)
      .filter(Boolean);
    const matrix = sourceLines.map((line, index) =>
      index === headerIndex
        ? headings
        : line
            .trim()
            .replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, "")
            .replace(
              /(\d[^\s]*?(?:mg|g|ml|mL)[^\s]*)\s+(片|粒|支|瓶|袋|盒)(?=\s|$)/g,
              "$1$2",
            )
            .split(/[|\t\s]+/)
            .filter(Boolean),
    );
    return parseIntakeMatrix(
      matrix,
      knownDrugs,
      undefined,
      existingLocations,
    ).lines.map((line) => ({
      ...line,
      rawText: sourceLines[line.rowNumber - 1] ?? line.rawText,
      erpItemCode: "",
      catalogItemId: null,
      matchStatus: "UNRESOLVED",
      confidence: Math.min(line.confidence, 0.5),
    }));
  }
  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .filter((l) => !isSummaryOrFooterRow([l], -1))
    .filter(
      (l) =>
        !/^(?:药品|商品|品名|药名)/.test(l) ||
        !/(?:规格|批号|效期|单位|数量)/.test(l),
    );

  return lines.map((line, idx) => {
    const rowNumber = idx + 1;
    const normalizedLine = line.replace(/^\d+[.、]\s*/, "");
    const tokens = normalizedLine.split(/[|,\t\s]+/).filter(Boolean);
    const specificationIndex = tokens.findIndex((token) =>
      /\d+(?:mg|g|ml|片|粒|支|瓶|袋)/i.test(token),
    );
    const drugName =
      specificationIndex > 0
        ? tokens.slice(0, specificationIndex).join("")
        : (tokens[0] ?? "");
    const batchId =
      normalizedLine.match(/批号\s*[:：]\s*([A-Za-z0-9-]+)/)?.[1] ?? "";
    const dateMatch = normalizedLine.match(
      /(?:效期|有效期)\s*[:：]?\s*(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)/,
    );
    const rawExpiry = dateMatch ? dateMatch[1]! : "";
    const expiryDate = normalizeDateString(rawExpiry);

    const qtyMatch = normalizedLine.match(/数量\s*[:：]?\s*(\d+(?:\.\d+)?)/);
    const quantity = qtyMatch ? qtyMatch[1]! : "";
    const uom =
      normalizedLine.match(
        /数量\s*[:：]\s*\d+(?:\.\d+)?\s*(盒|瓶|支|袋|片|粒)/,
      )?.[1] ?? "";
    const rawPrice =
      normalizedLine.match(/单价\s*[:：]\s*(\d+(?:\.\d+)?)/)?.[1] ?? "";
    const unitPrice = normalizePriceString(rawPrice);
    const rawLoc = tokens.find((t) => /(?:柜|层|格|架|[A-Z]-\d+)/.test(t));
    let locMatch = rawLoc
      ? rawLoc.replace(/^(?:货位|位置|柜位|架位)[:：]?/, "")
      : null;
    let autoMatchedLocation = false;

    if (!locMatch && drugName && existingLocations) {
      const specification = tokens.find((t) =>
        /\d+(?:mg|g|ml|片|粒|支|瓶|袋)/i.test(t),
      );
      const matched = specification
        ? existingLocations.get(
            `${drugName.toLowerCase()}::${specification.toLowerCase()}`,
          )
        : undefined;
      if (matched) {
        locMatch = matched;
        autoMatchedLocation = true;
      }
    }

    const matched = knownDrugs.filter(
      (d) => d.name.toLowerCase() === drugName.toLowerCase(),
    );
    let matchStatus: "MATCHED" | "AMBIGUOUS" | "UNRESOLVED" = "UNRESOLVED";
    const catalogItemId: string | null = null;
    const erpItemCode = "";

    if (matched.length > 0) {
      matchStatus = "AMBIGUOUS";
    }

    const errors: string[] = [];
    if (!drugName) errors.push("未识别出药品名");
    if (!batchId) errors.push("未识别出批号");
    if (!isValidIsoDate(expiryDate)) errors.push("未识别出真实完整的效期");
    if (!quantity || Number(quantity) <= 0) errors.push("未识别出正数数量");
    if (!uom) errors.push("未识别出采购单位");
    if (!unitPrice) errors.push("未识别出单价");

    return {
      id: randomUUID(),
      rowNumber,
      rawText: line,
      catalogItemId,
      drugName,
      erpItemCode,
      batchId,
      expiryDate,
      quantity,
      uom,
      unitPrice,
      shelfLocation: locMatch,
      autoMatchedLocation: autoMatchedLocation || undefined,
      confidence: errors.length === 0 ? 0.6 : 0.1,
      matchStatus,
      errors,
    };
  });
}
