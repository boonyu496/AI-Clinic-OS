import { describe, expect, it } from "vitest";
import {
  createDrugManualSchema,
  parseDrugCatalogOcrText,
  parseDrugCatalogSpreadsheet,
  parseIntakeOcrText,
  parseIntakeSpreadsheet,
  postIntakeSchema,
  updateShelfLocationSchema,
} from "./drug-intake-shelf.js";

describe("drug-intake-shelf domain", () => {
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

  describe("parseDrugCatalogOcrText", () => {
    it("parses OCR lines into structured rows with confidence score", () => {
      const ocr = `头孢克肟胶囊 0.1g*6粒 盒 A-02\n?模糊不可辨药品***`;
      const rows = parseDrugCatalogOcrText(ocr);
      expect(rows).toHaveLength(2);
      expect(rows[0]!.name).toBe("头孢克肟胶囊");
      expect(rows[0]!.shelfLocation).toBe("A-02");
      expect(rows[0]!.status).toBe("VALID");

      expect(rows[1]!.confidence).toBeLessThan(0.7);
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
});
