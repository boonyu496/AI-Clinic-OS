import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  readDrugImportSheets,
  suggestDrugImportSheetIndex,
} from "./drug-import-spreadsheet";

function workbookFile(workbook: XLSX.WorkBook): File {
  const bytes = XLSX.write(workbook, {
    type: "array",
    bookType: "xlsx",
  }) as ArrayBuffer;
  return {
    name: "supplier.xlsx",
    size: bytes.byteLength,
    arrayBuffer: async () => bytes,
  } as File;
}

describe("supplier spreadsheet reading", () => {
  it("rejects inflated ZIP sizes before parsing workbook data", async () => {
    const bytes = new ArrayBuffer(46 + 22);
    const view = new DataView(bytes);
    view.setUint32(0, 0x02014b50, true);
    view.setUint32(24, 40 * 1024 * 1024, true);
    view.setUint32(46, 0x06054b50, true);
    view.setUint16(56, 1, true);
    view.setUint32(62, 0, true);
    await expect(
      readDrugImportSheets({
        name: "oversized.xlsx",
        size: bytes.byteLength,
        arrayBuffer: async () => bytes,
      } as File),
    ).rejects.toThrow("解压后过大");
  });
  it("retains all sheets and original row positions including blank rows", async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([["说明"]]),
      "说明",
    );
    const data = XLSX.utils.aoa_to_sheet([
      [],
      ["药品名称", "规格", "单位"],
      ["阿莫西林胶囊", "0.25g*24粒", "盒"],
      [],
      ["布洛芬片", "0.1g*12片", "盒"],
    ]);
    XLSX.utils.book_append_sheet(workbook, data, "送货明细");
    const sheets = await readDrugImportSheets(workbookFile(workbook));
    expect(sheets.map((sheet) => sheet.name)).toEqual(["说明", "送货明细"]);
    expect(suggestDrugImportSheetIndex(sheets)).toBe(1);
    expect(sheets[1]?.matrix[2]?.[0]).toBe("阿莫西林胶囊");
    expect(sheets[1]?.matrix[4]?.[0]).toBe("布洛芬片");
  });

  it("rejects oversized sheet ranges before expanding cells", async () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([["药品名称"]]);
    sheet["!ref"] = "A1:A1048576";
    XLSX.utils.book_append_sheet(workbook, sheet, "恶意范围");
    await expect(readDrugImportSheets(workbookFile(workbook))).rejects.toThrow(
      "最多支持",
    );
  });
});
