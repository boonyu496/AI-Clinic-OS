import { describe, expect, it } from "vitest";
import {
  createDrugManualSchema,
  detectIntakeSpreadsheetLayout,
  normalizeDateString,
  normalizePriceString,
  normalizeQuantityString,
  parseDrugCatalogMatrix,
  parseDrugCatalogOcrText,
  parseDrugCatalogSpreadsheet,
  parseCsvRows,
  parseIntakeMatrix,
  parseIntakeOcrText,
  parseIntakeSpreadsheet,
  postIntakeSchema,
  updateShelfLocationSchema,
} from "./drug-intake-shelf.js";

describe("drug-intake-shelf domain", () => {
  it("reads repeated photo page headings without adding the headings as drugs", () => {
    const lines = parseIntakeOcrText(
      "药品名称 规格 批号 效期 数量 单位 单价\n阿莫西林胶囊 0.25g*24粒 LOT1 2028-12-31 10 盒 15.50\n\n药品名称 规格 批号 效期 数量 单位 单价\n布洛芬胶囊 0.3g*20粒 LOT2 2028-10-31 5 盒 6.00",
      [],
    );
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.drugName)).toEqual([
      "阿莫西林胶囊",
      "布洛芬胶囊",
    ]);
    expect(lines.map((line) => line.rowNumber)).toEqual([2, 5]);
    expect(
      lines.every(
        (line) => line.erpItemCode === "" && line.matchStatus === "UNRESOLVED",
      ),
    ).toBe(true);
  });
  it("reads explicit photo table headings but retains OCR uncertainty and empty inventory identity", () => {
    const rows = parseIntakeOcrText(
      "药品 名 称 规格 批号 效 期 数量 单位 单价\n阿 莫 西林 胶 事 0.25g*24 粒 B202610 2028-12-31 10 & 15.50",
      [],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      drugName: "阿莫西林胶事",
      batchId: "B202610",
      expiryDate: "2028-12-31",
      specification: "0.25g*24粒",
      quantity: "10",
      uom: "&",
      unitPrice: "15.50",
      erpItemCode: "",
      matchStatus: "UNRESOLVED",
    });
    expect(rows[0]!.confidence).toBeLessThanOrEqual(0.5);
    expect(rows[0]!.rawText).toContain("阿 莫 西林");
  });
  describe("createDrugManualSchema", () => {
    it("validates valid manual drug input and trims optional fields", () => {
      const input = {
        name: " 布洛芬缓释胶囊 ",
        genericName: " 布洛芬 ",
        specification: "0.3g*20粒",
        dosageForm: "胶囊剂",
        baseStockUnit: "盒",
        shelfLocation: " A柜1层02格 ",
        erpItemCode: "ERP-IBU-030",
        humanConfirmed: true,
      };
      const result = createDrugManualSchema.parse(input);
      expect(result.name).toBe("布洛芬缓释胶囊");
      expect(result.genericName).toBe("布洛芬");
      expect(result.shelfLocation).toBe("A柜1层02格");
      expect(result.humanConfirmed).toBe(true);
    });

    it("rejects input without human confirmation", () => {
      const input = {
        name: "阿莫西林",
        baseStockUnit: "盒",
        humanConfirmed: false,
      };
      expect(() => createDrugManualSchema.parse(input)).toThrow(
        "必须由工作人员人工确认药品信息",
      );
    });

    it("allows empty or whitespace shelfLocation as null", () => {
      const input = {
        name: "盐酸左氧氟沙星片",
        baseStockUnit: "盒",
        erpItemCode: "ERP-LEV-001",
        shelfLocation: "   ",
        humanConfirmed: true,
      };
      const result = createDrugManualSchema.parse(input);
      expect(result.shelfLocation).toBeNull();
    });
  });

  describe("updateShelfLocationSchema", () => {
    it("handles shelf location update with audit requirement", () => {
      const parsed = updateShelfLocationSchema.parse({
        shelfLocation: "B架3层",
        notes: "搬迁至西药房B架",
        humanConfirmed: true,
      });
      expect(parsed.shelfLocation).toBe("B架3层");
      expect(parsed.notes).toBe("搬迁至西药房B架");
    });

    it("allows clearing shelf location to null ('未登记')", () => {
      const parsed = updateShelfLocationSchema.parse({
        shelfLocation: "",
        humanConfirmed: true,
      });
      expect(parsed.shelfLocation).toBeNull();
    });
  });

  describe("parseDrugCatalogSpreadsheet", () => {
    it("parses CSV rows into validated draft entries", () => {
      const csv = `药品名称,规格,剂型,单位,货位\n阿莫西林胶囊,0.25g*24粒,胶囊,盒,A-01\n布洛芬片,0.1g*12片,片剂,盒,`;
      const rows = parseDrugCatalogSpreadsheet(csv);
      expect(rows).toHaveLength(2);
      expect(rows[0]!.name).toBe("阿莫西林胶囊");
      expect(rows[0]!.specification).toBe("0.25g*24粒");
      expect(rows[0]!.shelfLocation).toBe("A-01");
      expect(rows[0]!.status).toBe("VALID");
      expect(rows[0]!.confidence).toBeGreaterThan(0.9);

      expect(rows[1]!.name).toBe("布洛芬片");
      expect(rows[1]!.shelfLocation).toBeNull();
      expect(rows[1]!.status).toBe("VALID");
    });
  });

  it("keeps medicine rows when an unrelated remarks column contains footer words", () => {
    const matrix = [
      ["药品名称", "规格", "单位", "备注"],
      ["阿莫西林胶囊", "0.25g*24粒", "盒", "备注：冷藏运输"],
      ["合计", "", "", "总金额：100元"],
    ];
    const { rows } = parseDrugCatalogMatrix(matrix);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe("阿莫西林胶囊");
  });

  it("does not silently lose the first row of a headerless supplier list", () => {
    const matrix = [
      ["阿莫西林胶囊", "0.25g*24粒", "盒"],
      ["布洛芬片", "0.1g*12片", "盒"],
    ];
    const first = parseDrugCatalogMatrix(matrix);
    expect(first.layout.headerRowIndex).toBe(-1);
    expect(first.rows).toHaveLength(2);
    expect(first.rows[0]?.status).toBe("INVALID");
    const mapped = parseDrugCatalogMatrix(matrix, {
      drugName: 0,
      specification: 1,
      uom: 2,
    });
    expect(mapped.rows.map((row) => row.name)).toEqual([
      "阿莫西林胶囊",
      "布洛芬片",
    ]);
  });

  it("does not pull batch, date, quantity or price from unrelated columns", () => {
    const matrix = [
      ["药品名称", "订单日期", "出库日期", "往来单位", "质量标准", "备注"],
      ["阿莫西林胶囊", "2026-09-29", "2026-09-30", "供货企业", "10", "15.50"],
    ];
    const { lines } = parseIntakeMatrix(matrix, []);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      drugName: "阿莫西林胶囊",
      batchId: "",
      expiryDate: "",
      quantity: "",
      uom: "",
      unitPrice: "",
    });
    expect(lines[0]!.errors.length).toBeGreaterThan(0);
  });

  it("respects an explicitly unmapped field", () => {
    const matrix = [
      ["药品名称", "单价", "数量"],
      ["阿莫西林胶囊", "15.50", "10"],
    ];
    const { lines, layout } = parseIntakeMatrix(matrix, [], { unitPrice: -1 });
    expect(layout.fieldIndices.unitPrice).toBeUndefined();
    expect(lines[0]?.unitPrice).toBe("");
  });

  it("parses quoted CSV cells including separators and line breaks", () => {
    expect(
      parseCsvRows(
        '药品名称,规格,单位\n"复方,片",10mg,盒\n"多行\n名称",20mg,瓶',
      ),
    ).toEqual([
      ["药品名称", "规格", "单位"],
      ["复方,片", "10mg", "盒"],
      ["多行\n名称", "20mg", "瓶"],
    ]);
  });

  describe("parseDrugCatalogOcrText", () => {
    it("parses OCR lines into structured rows with confidence score", () => {
      const ocr = `头孢克肟胶囊 0.1g*6粒 盒 A-02\n?模糊不可辨药品***`;
      const rows = parseDrugCatalogOcrText(ocr);
      expect(rows).toHaveLength(2);
      expect(rows[0]!.name).toBe("头孢克肟胶囊");
      expect(rows[0]!.shelfLocation).toBe("A-02");
      expect(rows[0]!.status).toBe("WARNING");

      expect(rows[1]!.confidence).toBeLessThan(0.7);
    });

    it("joins OCR-split medicine name for review without marking it verified", () => {
      const rows = parseDrugCatalogOcrText(
        "药品 名 称 规格 批号 效 期 数量 单位 单价\n阿 莫 西林 胶 事 0.25g*24 粒 B202610 2028-12-31 10 & 15.50",
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]?.name).toBe("阿莫西林胶事");
      expect(rows[0]?.status).toBe("WARNING");
    });
  });

  describe("parseIntakeSpreadsheet", () => {
    it("matches known drugs and formats batch, expiry, quantity", () => {
      const known = [
        {
          id: "drug-1111-2222",
          name: "阿莫西林胶囊",
          erpItemCode: "ERP-AMX-025",
          baseStockUnit: "盒",
        },
      ];
      const csv = `药品名称,批号,效期,数量,单位,单价,摆放货位\n阿莫西林胶囊,20261001,2028-09-30,50,盒,18.5,A-01\n未知降压药,20261002,2027-10-01,10,盒,25.0,B-02`;
      const lines = parseIntakeSpreadsheet(csv, known);
      expect(lines).toHaveLength(2);
      expect(lines[0]!.drugName).toBe("阿莫西林胶囊");
      expect(lines[0]!.catalogItemId).toBeNull();
      expect(lines[0]!.erpItemCode).toBe("");
      expect(lines[0]!.batchId).toBe("20261001");
      expect(lines[0]!.expiryDate).toBe("2028-09-30");
      expect(lines[0]!.quantity).toBe("50");
      expect(lines[0]!.matchStatus).toBe("AMBIGUOUS");
      expect(lines[0]!.confidence).toBeLessThan(0.7);

      expect(lines[1]!.matchStatus).toBe("UNRESOLVED");
      expect(lines[1]!.catalogItemId).toBeNull();
    });
  });

  describe("parseIntakeOcrText", () => {
    it("extracts delivery invoice lines from photo OCR text", () => {
      const known = [
        {
          id: "drug-1111-2222",
          name: "阿莫西林胶囊",
          erpItemCode: "ERP-AMX-025",
          baseStockUnit: "盒",
        },
      ];
      const ocr = `阿莫西林胶囊 批号:B20260901 效期:2028-10-31 数量:100盒 货位:A-01`;
      const lines = parseIntakeOcrText(ocr, known);
      expect(lines).toHaveLength(1);
      expect(lines[0]!.drugName).toBe("阿莫西林胶囊");
      expect(lines[0]!.matchStatus).toBe("AMBIGUOUS");
      expect(lines[0]!.shelfLocation).toBe("A-01");
      expect(lines[0]!.unitPrice).toBe("");
      expect(lines[0]!.errors).toContain("未识别出单价");
    });

    it("does not invent batch, expiry, quantity, unit or price from unclear text", () => {
      const [line] = parseIntakeOcrText("阿莫西林胶囊", []);
      expect(line).toMatchObject({
        erpItemCode: "",
        batchId: "",
        expiryDate: "",
        quantity: "",
        uom: "",
        unitPrice: "",
        matchStatus: "UNRESOLVED",
      });
      expect(line?.errors.length).toBeGreaterThan(0);
    });
  });

  describe("postIntakeSchema", () => {
    it("requires human confirmation and valid lines", () => {
      const input = {
        draftId: "123e4567-e89b-12d3-a456-426614174000",
        idempotencyKey: "intake-post-20261006-001",
        warehouseCode: "WH-CENTRAL",
        lines: [
          {
            drugName: "阿莫西林胶囊",
            erpItemCode: "ERP-AMX-025",
            batchId: "B202610",
            expiryDate: "2028-10-31",
            quantity: "100",
            uom: "盒",
            unitPrice: "15.00",
            shelfLocation: "A-01",
          },
        ],
        humanConfirmed: true,
      };
      const valid = postIntakeSchema.parse(input);
      expect(valid.warehouseCode).toBe("WH-CENTRAL");
      expect(valid.lines[0]!.quantity).toBe("100");
    });
  });

  describe("normalizers", () => {
    it("normalizes different date formats to YYYY-MM-DD", () => {
      expect(normalizeDateString("2027/04/18")).toBe("2027-04-18");
      expect(normalizeDateString("2027.04.18")).toBe("2027-04-18");
      expect(normalizeDateString("20270418")).toBe("2027-04-18");
      expect(normalizeDateString("2027年4月18日")).toBe("2027-04-18");
      expect(normalizeDateString("2027-04")).toBe("2027-04");
      expect(normalizeDateString("2027-02-31")).toBe("2027-02-31");
      // Excel serial date 46495 -> 2027-04-18
      expect(normalizeDateString("46495")).toBe("2027-04-18");
    });

    it("normalizes quantities and extracts numerical values", () => {
      expect(normalizeQuantityString(" 10.00 ")).toBe("10.00");
      expect(normalizeQuantityString("20盒")).toBe("20");
      expect(normalizeQuantityString("100支装")).toBe("100");
      expect(normalizeQuantityString("1,000")).toBe("1000");
      expect(normalizeQuantityString("20盒赠5")).toBe("20盒赠5");
    });

    it("normalizes prices and cleans currency symbols", () => {
      expect(normalizePriceString("￥18.50")).toBe("18.50");
      expect(normalizePriceString(" 1,250.00 元 ")).toBe("1250.00");
      expect(normalizePriceString("$9.99")).toBe("9.99");
      expect(normalizePriceString("15.123456")).toBe("15.123456");
      expect(normalizePriceString("15.1234567")).toBe("15.1234567");
    });
  });

  it("rejects an incomplete or nonexistent expiry instead of inventing a date", () => {
    const csv = `药品名称,批号,效期,数量,单位,单价\n阿莫西林,LOT-1,2027-04,10,盒,15.50\n布洛芬,LOT-2,2027-02-31,10,盒,15.50`;
    const lines = parseIntakeSpreadsheet(csv, []);
    expect(lines).toHaveLength(2);
    expect(
      lines.every((line) =>
        line.errors.includes("效期须为真实的 YYYY-MM-DD 日期"),
      ),
    ).toBe(true);
  });

  describe("adaptive spreadsheet layout detection (real-world multi-column invoice)", () => {
    const mockJCDDMatrix = [
      ["四川聚创医药 销售结算清单 （单据编号：XHC26092921008L）"],
      [
        "订单提交日期",
        "出库日期",
        "往来单位名称",
        "商品名称",
        "商品规格",
        "生产厂家",
        "单位",
        "批准文号",
        "质量标准",
        "国家码",
        "批号",
        "生产日期",
        "效期",
        "数量",
        "价格",
        "折扣价",
        "折扣金额",
        "金额",
      ],
      [
        "2026/09/29",
        "2026/09/29",
        "成都市武侯区某某诊所",
        "曲咪新乳膏",
        "15g/支",
        "福元药业有限公司",
        "支",
        "国药准字H20058888",
        "GMP",
        "86901234567890",
        "240801",
        "2024/08/10",
        "2026/08/09",
        "10",
        "6.50",
        "6.50",
        "0.00",
        "65.00",
      ],
      [
        "2026/09/29",
        "2026/09/29",
        "成都市武侯区某某诊所",
        "注射用氨曲南",
        "0.5g/支",
        "海南某某制药",
        "盒",
        "国药准字H20069999",
        "GMP",
        "86909876543210",
        "20240902",
        "2024/09/15",
        "2027/09/14",
        "20",
        "15.80",
        "15.80",
        "0.00",
        "316.00",
      ],
      ["总金额：381.00元", "对公账号：1234567890123456"],
    ];

    it("detects header row index, matches only target columns, and ignores interference columns", () => {
      const layout = detectIntakeSpreadsheetLayout(mockJCDDMatrix);

      // Row 0 is title banner -> skipped. Row 1 is real header.
      expect(layout.headerRowIndex).toBe(1);

      // Verify essential target columns are correctly mapped
      expect(layout.fieldIndices.drugName).toBe(3); // 商品名称
      expect(layout.fieldIndices.specification).toBe(4); // 商品规格
      expect(layout.fieldIndices.manufacturer).toBe(5); // 生产厂家
      expect(layout.fieldIndices.uom).toBe(6); // 单位 (not 往来单位名称)
      expect(layout.fieldIndices.batchId).toBe(10); // 批号 (not 批准文号)
      expect(layout.fieldIndices.expiryDate).toBe(12); // 效期 (not 订单提交日期 / 出库日期 / 生产日期)
      expect(layout.fieldIndices.quantity).toBe(13); // 数量 (not 质量标准)
      expect(layout.fieldIndices.unitPrice).toBe(14); // 价格 (not 折扣价 / 折扣金额 / 金额)

      // Verify ignored columns list contains all 10+ irrelevant columns
      const ignoredNames = layout.ignoredColumns.map((c) => c.name);
      expect(ignoredNames).toContain("订单提交日期");
      expect(ignoredNames).toContain("出库日期");
      expect(ignoredNames).toContain("往来单位名称");
      expect(ignoredNames).toContain("批准文号");
      expect(ignoredNames).toContain("质量标准");
      expect(ignoredNames).toContain("国家码");
      expect(ignoredNames).toContain("生产日期");
      expect(ignoredNames).toContain("折扣价");
      expect(ignoredNames).toContain("折扣金额");
      expect(ignoredNames).toContain("金额");
    });

    it("parses invoice matrix into clean intake lines, ignoring title and footer rows", () => {
      const result = parseIntakeMatrix(mockJCDDMatrix, []);
      expect(result.lines).toHaveLength(2); // exactly 2 valid drugs, footer skipped

      const line1 = result.lines[0]!;
      expect(line1.drugName).toBe("曲咪新乳膏");
      expect(line1.batchId).toBe("240801");
      expect(line1.expiryDate).toBe("2026-08-09");
      expect(line1.quantity).toBe("10");
      expect(line1.uom).toBe("支");
      expect(line1.unitPrice).toBe("6.50");
      expect(line1.errors).toEqual([]);
      expect(line1.confidence).toBe(0.6);

      const line2 = result.lines[1]!;
      expect(line2.drugName).toBe("注射用氨曲南");
      expect(line2.batchId).toBe("20240902");
      expect(line2.expiryDate).toBe("2027-09-14");
      expect(line2.quantity).toBe("20");
      expect(line2.uom).toBe("盒");
      expect(line2.unitPrice).toBe("15.80");
      expect(line2.errors).toEqual([]);
    });

    it("honors custom mapping overrides when provided by user", () => {
      // User manually decides column 15 (折扣价) should be used as unitPrice instead
      const customMapping = { unitPrice: 15 };
      const result = parseIntakeMatrix(mockJCDDMatrix, [], customMapping);
      expect(result.layout.fieldIndices.unitPrice).toBe(15);
    });

    it("keeps ERP identity empty and suggests a shelf only for the same name and specification", () => {
      const matrix = [
        ["商品名称", "商品规格", "批号", "效期", "数量", "单位", "价格"],
        ["同名药", "10mg*10片", "LOT-1", "2028-12-31", "5", "盒", "2.00"],
        ["同名药", "20mg*10片", "LOT-2", "2028-12-31", "5", "盒", "2.00"],
      ];
      const locations = new Map([["同名药::10mg*10片", "A柜1层"]]);
      const { lines } = parseIntakeMatrix(matrix, [], undefined, locations);
      expect(lines).toHaveLength(2);
      expect(lines[0]).toMatchObject({
        erpItemCode: "",
        shelfLocation: "A柜1层",
      });
      expect(lines[1]).toMatchObject({ erpItemCode: "", shelfLocation: null });
    });
  });
});
