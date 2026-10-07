import * as XLSX from "xlsx";

export interface DrugImportSheet {
  name: string;
  matrix: string[][];
}

const MAX_FILE_BYTES = 8 * 1024 * 1024;

// Read ZIP directory sizes before SheetJS inflates an XLSX file in the staff browser.
function validateXlsxArchive(bytes: ArrayBuffer): void {
  const view = new DataView(bytes);
  let end = -1;
  for (
    let offset = view.byteLength - 22;
    offset >= Math.max(0, view.byteLength - 65557);
    offset--
  ) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      end = offset;
      break;
    }
  }
  if (end < 0) throw new Error("Excel 文件损坏或格式不支持，请重新另存为 xlsx");
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  let expanded = 0;
  if (count > 2000) throw new Error("表格内容过大，请只保留进货明细后导入");
  for (let index = 0; index < count; index++) {
    if (
      offset + 46 > view.byteLength ||
      view.getUint32(offset, true) !== 0x02014b50
    )
      throw new Error("Excel 文件结构不完整");
    expanded += view.getUint32(offset + 24, true);
    if (
      expanded > 32 * 1024 * 1024 ||
      (view.getUint16(offset + 8, true) & 1) !== 0
    )
      throw new Error("表格解压后过大或已加密，请另存为不加密的进货明细");
    offset +=
      46 +
      view.getUint16(offset + 28, true) +
      view.getUint16(offset + 30, true) +
      view.getUint16(offset + 32, true);
  }
}

export async function readDrugImportSheets(
  file: File,
): Promise<DrugImportSheet[]> {
  if (file.size === 0 || file.size > MAX_FILE_BYTES) {
    throw new Error("表格大小须在 8 MB 以内，且不能为空");
  }
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
    throw new Error("请选择 Excel 或 CSV 表格");
  }
  const bytes = await file.arrayBuffer();
  if (/\.xlsx$/i.test(file.name)) validateXlsxArchive(bytes);
  const workbook = XLSX.read(bytes, { type: "array", sheetRows: 1002 });
  if (workbook.SheetNames.length > 20)
    throw new Error("最多支持 20 个工作表，请只保留进货明细");
  const sheets = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    if (!sheet) return { name, matrix: [] };
    const fullRange = sheet["!fullref"] ?? sheet["!ref"];
    const range = fullRange ? XLSX.utils.decode_range(fullRange) : undefined;
    if (range && (range.e.r + 1 > 1001 || range.e.c + 1 > 128)) {
      throw new Error("单个工作表最多支持 1000 行、128 列，请拆分后导入");
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      raw: false,
      blankrows: true,
      ...(range ? { range: { s: { r: 0, c: 0 }, e: range.e } } : {}),
    });
    if (rows.length > 1001 || rows.some((row) => row.length > 128)) {
      throw new Error("单个工作表最多支持 1000 行、128 列，请拆分后导入");
    }
    return {
      name,
      matrix: rows.map((row) => row.map((value) => String(value ?? "").trim())),
    };
  }).filter((sheet) => sheet.matrix.length > 0);
  if (sheets.length === 0) throw new Error("表格中没有可读取的工作表");
  return sheets;
}

export function suggestDrugImportSheetIndex(sheets: DrugImportSheet[]): number {
  let bestIndex = 0;
  for (let index = 1; index < sheets.length; index++) {
    if (sheets[index]!.matrix.length > sheets[bestIndex]!.matrix.length) {
      bestIndex = index;
    }
  }
  return bestIndex;
}
