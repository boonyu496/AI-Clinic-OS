import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

export const optionalString = z
  .string()
  .trim()
  .transform((v) => (v.length > 0 ? v : undefined))
  .optional();

export const optionalShelfLocation = z
  .string()
  .trim()
  .transform((v) => (v.length > 0 ? v : null))
  .nullable()
  .optional();

export const createDrugManualSchema = z.object({
  name: z.string().trim().min(1, "药品名称不能为空").max(256),
  genericName: optionalString,
  brandName: optionalString,
  specification: optionalString,
  dosageForm: optionalString,
  category: optionalString,
  baseStockUnit: z.string().trim().min(1, "基础库存单位不能为空").max(64),
  shelfLocation: optionalShelfLocation,
  erpItemCode: optionalString,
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

export type UpdateShelfLocationInput = z.infer<typeof updateShelfLocationSchema>;

export interface DrugCatalogImportDraftRow {
  rowNumber: number;
  rawText: string;
  name: string;
  genericName?: string | undefined;
  specification?: string | undefined;
  dosageForm?: string | undefined;
  baseStockUnit: string;
  shelfLocation: string | null;
  erpItemCode?: string | undefined;
  confidence: number;
  errors: string[];
  status: "VALID" | "WARNING" | "INVALID";
}

export interface IntakeDraftLine {
  id: string;
  rowNumber: number;
  rawText?: string | undefined;
  catalogItemId: string | null;
  drugName: string;
  erpItemCode: string;
  batchId: string;
  expiryDate: string; // YYYY-MM-DD
  quantity: string; // decimal
  uom: string;
  unitPrice: string; // decimal
  shelfLocation: string | null;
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
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export const postIntakeSchema = z.object({
  draftId: z.string().uuid("进货草稿 ID 格式非法"),
  idempotencyKey: z.string().trim().min(8).max(128),
  warehouseCode: z.string().trim().min(1, "仓库编码不能为空"),
  lines: z
    .array(
      z.object({
        drugName: z.string().trim().min(1),
        erpItemCode: z.string().trim().min(1, "ERP 商品编码不能为空"),
        batchId: z.string().trim().min(1, "批号不能为空"),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "效期格式须为 YYYY-MM-DD"),
        quantity: z.string().regex(/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/, "数量必须为合法的正小数"),
        uom: z.string().trim().min(1, "单位不能为空"),
        unitPrice: z.string().regex(/^(?:0|[1-9]\d{0,18})(?:\.\d{1,4})?$/, "单价格式必须为合法金额").optional().default("0"),
        shelfLocation: optionalShelfLocation,
      }),
    )
    .min(1, "至少包含一行进货条目"),
  humanConfirmed: z.literal(true, {
    message: "必须由工作人员人工复核进货行与单据",
  }),
});

export type PostIntakeInput = z.infer<typeof postIntakeSchema>;

export function parseCsvRows(content: string): string[][] {
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length === 0) return [];
  const delimiter = lines[0]?.includes("\t") ? "\t" : lines[0]?.includes(";") ? ";" : ",";
  return lines.map((line) => {
    const cells: string[] = [];
    let insideQuotes = false;
    let currentCell = "";
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        insideQuotes = !insideQuotes;
      } else if (char === delimiter && !insideQuotes) {
        cells.push(currentCell.trim().replace(/^"|"$/g, ""));
        currentCell = "";
      } else {
        currentCell += char;
      }
    }
    cells.push(currentCell.trim().replace(/^"|"$/g, ""));
    return cells;
  });
}

export function parseDrugCatalogSpreadsheet(
  content: string,
): DrugCatalogImportDraftRow[] {
  const matrix = parseCsvRows(content);
  if (matrix.length === 0) return [];

  const headers = matrix[0]!.map((h) => h.toLowerCase());
  const nameIdx = headers.findIndex((h) => h.includes("名") || h.includes("name"));
  const specIdx = headers.findIndex((h) => h.includes("规") || h.includes("spec"));
  const formIdx = headers.findIndex((h) => h.includes("剂") || h.includes("form"));
  const unitIdx = headers.findIndex((h) => h.includes("单位") || h.includes("unit") || h.includes("uom"));
  const locIdx = headers.findIndex((h) => (h.includes("位") && !h.includes("单位")) || h.includes("loc") || h.includes("架") || h.includes("shelf"));
  const codeIdx = headers.findIndex((h) => h.includes("码") || h.includes("code") || h.includes("erp"));

  const dataRows = matrix.slice(1);
  return dataRows.map((row, idx) => {
    const rowNum = idx + 2;
    const rawText = row.join(" | ");
    const name = (nameIdx >= 0 ? row[nameIdx] : row[0]) ?? "";
    const specification = (specIdx >= 0 ? row[specIdx] : row[1]) ?? "";
    const dosageForm = (formIdx >= 0 ? row[formIdx] : row[2]) ?? "";
    const baseStockUnit = (unitIdx >= 0 ? row[unitIdx] : row[3]) ?? "盒";
    const shelfLocation = (locIdx >= 0 ? row[locIdx] : null) || null;
    const erpItemCode = codeIdx >= 0 ? row[codeIdx] : undefined;

    const errors: string[] = [];
    if (!name.trim()) errors.push("药品名称不能为空");
    if (!baseStockUnit.trim()) errors.push("单位不能为空");

    const confidence = errors.length === 0 ? 0.95 : 0.5;
    const status = errors.length > 0 ? "INVALID" : shelfLocation ? "VALID" : "WARNING";

    return {
      rowNumber: rowNum,
      rawText,
      name: name.trim(),
      specification: specification.trim() || undefined,
      dosageForm: dosageForm.trim() || undefined,
      baseStockUnit: baseStockUnit.trim() || "盒",
      shelfLocation: shelfLocation?.trim() || null,
      erpItemCode: erpItemCode?.trim() || undefined,
      confidence,
      errors,
      status,
    };
  });
}

export function parseDrugCatalogOcrText(
  ocrText: string,
): DrugCatalogImportDraftRow[] {
  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return lines.map((line, idx) => {
    const rowNumber = idx + 1;
    // Heuristic: split by whitespace, commas, or vertical bars
    const tokens = line.split(/[|,\t\s]+/).filter(Boolean);
    const name = tokens[0] ?? "";
    const specification = tokens.find((t) => /\d+(?:mg|g|ml|片|粒|支|瓶|袋)/i.test(t));
    const baseStockUnit = tokens.find((t) => /^(?:盒|瓶|支|盒装|袋|片|粒|支装)$/.test(t)) ?? "盒";
    const rawLoc = tokens.find((t) => /(?:柜|层|格|架|[A-Z]-\d+)/.test(t));
    const shelfLocation = rawLoc ? rawLoc.replace(/^(?:货位|位置|柜位|架位)[:：]?/, "") : null;

    const errors: string[] = [];
    if (!name) errors.push("OCR 未能识别出清晰的药品名称");
    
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
      confidence: Math.max(0.1, Math.min(1.0, confidence)),
      errors,
      status: errors.length > 0 ? "INVALID" : confidence < 0.7 ? "WARNING" : "VALID",
    };
  });
}

export interface KnownDrugReference {
  id: string;
  name: string;
  specification?: string;
  erpItemCode?: string;
  baseStockUnit: string;
}

export function parseIntakeSpreadsheet(
  content: string,
  knownDrugs: KnownDrugReference[],
): IntakeDraftLine[] {
  const matrix = parseCsvRows(content);
  if (matrix.length === 0) return [];

  const headers = matrix[0]!.map((h) => h.toLowerCase());
  const nameIdx = headers.findIndex((h) => h.includes("药") || h.includes("名") || h.includes("item"));
  const batchIdx = headers.findIndex((h) => h.includes("批") || h.includes("batch") || h.includes("lot"));
  const expIdx = headers.findIndex((h) => h.includes("效") || h.includes("期") || h.includes("exp"));
  const qtyIdx = headers.findIndex((h) => h.includes("数") || h.includes("量") || h.includes("qty"));
  const uomIdx = headers.findIndex((h) => h.includes("单") || h.includes("位") || h.includes("uom"));
  const priceIdx = headers.findIndex((h) => h.includes("价") || h.includes("price") || h.includes("金额"));
  const locIdx = headers.findIndex((h) => h.includes("位") || h.includes("loc") || h.includes("shelf"));

  const dataRows = matrix.slice(1);
  return dataRows.map((row, idx) => {
    const rowNumber = idx + 2;
    const rawText = row.join(" | ");
    const drugName = (nameIdx >= 0 ? row[nameIdx] : row[0])?.trim() ?? "";
    const batchId = (batchIdx >= 0 ? row[batchIdx] : row[1])?.trim() ?? "";
    let expiryDate = (expIdx >= 0 ? row[expIdx] : row[2])?.trim() ?? "";
    const quantity = (qtyIdx >= 0 ? row[qtyIdx] : row[3])?.trim() ?? "1";
    const uom = (uomIdx >= 0 ? row[uomIdx] : row[4])?.trim() ?? "盒";
    const unitPrice = (priceIdx >= 0 ? row[priceIdx] : row[5])?.trim() ?? "0";
    const shelfLocation = (locIdx >= 0 ? row[locIdx]?.trim() : null) || null;

    // Normalize date format if YYYY/MM/DD or YYYY.MM.DD
    expiryDate = expiryDate.replace(/[./]/g, "-");

    const matched = knownDrugs.filter(
      (d) => d.name.toLowerCase() === drugName.toLowerCase(),
    );
    let matchStatus: "MATCHED" | "AMBIGUOUS" | "UNRESOLVED" = "UNRESOLVED";
    let catalogItemId: string | null = null;
    let erpItemCode = "";

    if (matched.length === 1 && matched[0]) {
      matchStatus = "MATCHED";
      catalogItemId = matched[0].id;
      erpItemCode = matched[0].erpItemCode ?? `ERP-${matched[0].id.slice(0, 8)}`;
    } else if (matched.length > 1) {
      matchStatus = "AMBIGUOUS";
    }

    const errors: string[] = [];
    if (!drugName) errors.push("药品名称不能为空");
    if (!batchId) errors.push("批号不能为空");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) errors.push("效期格式须为 YYYY-MM-DD");
    if (!/^(?:0|[1-9]\d{0,18})(?:\.\d{1,6})?$/.test(quantity) || Number(quantity) <= 0) {
      errors.push("进货数量必须为大于 0 的数字");
    }

    return {
      id: randomUUID(),
      rowNumber,
      rawText,
      catalogItemId,
      drugName,
      erpItemCode,
      batchId,
      expiryDate,
      quantity,
      uom,
      unitPrice,
      shelfLocation,
      confidence: matchStatus === "MATCHED" && errors.length === 0 ? 0.95 : 0.6,
      matchStatus,
      errors,
    };
  });
}

export function parseIntakeOcrText(
  ocrText: string,
  knownDrugs: KnownDrugReference[],
): IntakeDraftLine[] {
  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return lines.map((line, idx) => {
    const rowNumber = idx + 1;
    const tokens = line.split(/[|,\t\s]+/).filter(Boolean);
    const drugName = tokens[0] ?? "";
    const batchId =
      tokens.find((t) => /^[A-Za-z0-9-]{4,20}$/.test(t) && /\d/.test(t) && !/\d{4}-\d{2}/.test(t)) ??
      `BATCH-${Date.now().toString().slice(-6)}`;
    const dateMatch = line.match(/\b(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)\b/);
    let expiryDate = dateMatch ? dateMatch[1]!.replace(/[/.年]/g, "-").replace(/[月日]/g, "").padStart(10, "0") : "2027-12-31";
    if (expiryDate.length < 10) expiryDate = "2027-12-31";

    const qtyMatch = line.match(/(?:数量|x|×|\*|\b)(\d+)(?:盒|瓶|支|袋|片)?/);
    const quantity = qtyMatch ? qtyMatch[1]! : "1";
    const rawLoc = tokens.find((t) => /(?:柜|层|格|架|[A-Z]-\d+)/.test(t));
    const locMatch = rawLoc ? rawLoc.replace(/^(?:货位|位置|柜位|架位)[:：]?/, "") : null;

    const matched = knownDrugs.filter((d) => d.name.toLowerCase() === drugName.toLowerCase());
    let matchStatus: "MATCHED" | "AMBIGUOUS" | "UNRESOLVED" = "UNRESOLVED";
    let catalogItemId: string | null = null;
    let erpItemCode = "";

    if (matched.length === 1 && matched[0]) {
      matchStatus = "MATCHED";
      catalogItemId = matched[0].id;
      erpItemCode = matched[0].erpItemCode ?? `ERP-${matched[0].id.slice(0, 8)}`;
    } else if (matched.length > 1) {
      matchStatus = "AMBIGUOUS";
    }

    const errors: string[] = [];
    if (!drugName) errors.push("未识别出药品名");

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
      uom: "盒",
      unitPrice: "0",
      shelfLocation: locMatch,
      confidence: matchStatus === "MATCHED" && errors.length === 0 ? 0.85 : 0.45,
      matchStatus,
      errors,
    };
  });
}
