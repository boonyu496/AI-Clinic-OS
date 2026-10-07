import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ErpNextRestDrugImportWriter,
  type ErpNextRestDrugImportWriterOptions,
} from "../../adapters/erpnext/erpnext-rest-drug-import-writer.js";
import type { ErpPurchaseReceiptInput } from "../../ports/erpnext-item-intake-writer.js";
import { createErpNextSiteFetch } from "../../adapters/erpnext/erpnext-rest-site-fetch.js";
import { parseIntakeMatrix } from "../../domain/drug-intake-shelf.js";

const configPath = process.env.DRUG_IMPORT_LIVE_CONFIG;
const suite = configPath ? describe : describe.skip;

suite("native ERP drug import on the dedicated synthetic site", () => {
  function options(): ErpNextRestDrugImportWriterOptions {
    const config = JSON.parse(
      readFileSync(configPath!, "utf8"),
    ) as ErpNextRestDrugImportWriterOptions;
    if (
      config.siteHost !== "import-synth.localhost" ||
      config.company !== "Grassroots Import Test" ||
      config.scope.tenantId !== "drug-import-test" ||
      config.scope.clinicId !== "small-clinic-test"
    ) {
      throw new Error(
        "Live import tests require the dedicated synthetic fixture",
      );
    }
    return { ...config, timeoutMs: 30_000 };
  }

  async function input(
    writer: ErpNextRestDrugImportWriter,
  ): Promise<ErpPurchaseReceiptInput> {
    const config = options();
    const operation = randomUUID();
    const code = `DIT-${operation.slice(0, 18).toUpperCase()}`;
    await writer.ensureItem(
      config.scope,
      code,
      "合成测试药品",
      "盒",
      operation,
      "0.25g*24粒",
    );
    const choices = await writer.getImportOptions(config.scope);
    return {
      scope: config.scope,
      supplierCode: choices.suppliers[0]!.code,
      warehouseCode: choices.warehouseCode,
      sourceEventId: operation,
      idempotencyKey: `import-${operation}`,
      correlationId: operation,
      lines: [
        {
          erpItemCode: code,
          batchId: "SOURCE-LOT-202610",
          expiryDate: "2028-12-31",
          quantity: "10",
          uom: "盒",
          unitPrice: "15.50",
        },
      ],
    };
  }

  it("creates a native draft, requires amount approval, reads ledger and safely replays", async () => {
    const writer = new ErpNextRestDrugImportWriter(options());
    const source = await input(writer);
    const preview = await writer.postPurchaseReceipt(source);
    expect(preview.outcome).toBe("REVIEW_REQUIRED");
    if (preview.outcome !== "REVIEW_REQUIRED")
      throw new Error("Receipt preview is missing");
    expect(preview.totalAmount).toBe("155");
    expect(preview.currency).toBe("CNY");
    const wrongAmount = await writer.postPurchaseReceipt({
      ...source,
      approvedTotal: "150.00",
    });
    expect(wrongAmount.outcome).toBe("REVIEW_REQUIRED");
    const posted = await writer.postPurchaseReceipt({
      ...source,
      approvedTotal: preview.totalAmount,
    });
    expect(posted.outcome).toBe("POSTED");
    if (posted.outcome !== "POSTED")
      throw new Error("Ledger verification is missing");
    expect(posted.purchaseReceiptId).toBe(preview.purchaseReceiptId);
    expect(posted.stockLedgerEntryIds).toHaveLength(1);
    expect(posted.verificationHash).toMatch(/^[a-f0-9]{64}$/);
    const replay = await writer.postPurchaseReceipt({
      ...source,
      approvedTotal: preview.totalAmount,
    });
    expect(replay).toMatchObject({
      outcome: "POSTED",
      purchaseReceiptId: posted.purchaseReceiptId,
      stockLedgerEntryIds: posted.stockLedgerEntryIds,
    });
    await expect(
      writer.postPurchaseReceipt({
        ...source,
        lines: [{ ...source.lines[0]!, quantity: "11" }],
      }),
    ).rejects.toMatchObject({ code: "ERP_IMPORT_IDEMPOTENCY_CONFLICT" });
  }, 120_000);

  it("reconciles timeout after native submit without a second stock entry", async () => {
    const config = options();
    const writer = new ErpNextRestDrugImportWriter(config);
    const source = await input(writer);
    const preview = await writer.postPurchaseReceipt(source);
    if (preview.outcome !== "REVIEW_REQUIRED")
      throw new Error("Receipt preview is missing");
    const timeoutWriter = new ErpNextRestDrugImportWriter({
      ...config,
      fetchImpl: async (url, init) => {
        const response = await createErpNextSiteFetch()(url, init);
        if (String(url).endsWith("/method/submit"))
          throw new Error("Controlled timeout after successful submit");
        return response;
      },
    });
    const posted = await timeoutWriter.postPurchaseReceipt({
      ...source,
      approvedTotal: preview.totalAmount,
    });
    expect(posted.outcome).toBe("POSTED");
    const replay = await writer.postPurchaseReceipt({
      ...source,
      approvedTotal: preview.totalAmount,
    });
    if (posted.outcome !== "POSTED" || replay.outcome !== "POSTED")
      throw new Error("Ledger verification is missing");
    expect(replay.purchaseReceiptId).toBe(posted.purchaseReceiptId);
    expect(replay.stockLedgerEntryIds).toEqual(posted.stockLedgerEntryIds);
  }, 120_000);

  it("denies cross-clinic and unconfigured unit conversion before posting", async () => {
    const writer = new ErpNextRestDrugImportWriter(options());
    const source = await input(writer);
    await expect(
      writer.postPurchaseReceipt({
        ...source,
        scope: { ...source.scope, clinicId: "other-clinic" },
      }),
    ).rejects.toMatchObject({ code: "ERP_IMPORT_SCOPE_MISMATCH" });
    await expect(
      writer.postPurchaseReceipt({
        ...source,
        lines: [{ ...source.lines[0]!, uom: "箱" }],
      }),
    ).rejects.toMatchObject({ code: "ERP_IMPORT_UNIT_CONVERSION_REQUIRED" });
    await expect(
      writer.postPurchaseReceipt({
        ...source,
        lines: [{ ...source.lines[0]!, drugName: "错误药名" }],
      }),
    ).rejects.toMatchObject({ code: "ERP_IMPORT_ITEM_UNCONFIRMED" });
    await expect(
      writer.ensureItem(
        options().scope,
        `INVALID-${randomUUID().slice(0, 8)}`,
        "合成无效单位",
        "&",
        source.correlationId,
      ),
    ).rejects.toMatchObject({ code: "ERP_IMPORT_UNIT_UNCONFIRMED" });
  }, 120_000);
  it("requires explicit review of a genuine zero-price receipt", async () => {
    const writer = new ErpNextRestDrugImportWriter(options());
    const source = await input(writer);
    source.lines = source.lines.map((line) => ({ ...line, unitPrice: "0" }));
    expect(await writer.postPurchaseReceipt(source)).toMatchObject({
      outcome: "REVIEW_REQUIRED",
      totalAmount: "0",
    });
    const posted = await writer.postPurchaseReceipt({
      ...source,
      approvedTotal: "0",
    });
    expect(posted).toMatchObject({ outcome: "POSTED", totalAmount: "0" });
  }, 120_000);

  if (process.env.DRUG_IMPORT_SAMPLE_MATRIX)
    it("receives all 15 rows of the supplier sample and verifies its 548.28 total", async () => {
      const matrix = JSON.parse(
        readFileSync(process.env.DRUG_IMPORT_SAMPLE_MATRIX!, "utf8"),
      ) as string[][];
      const parsed = parseIntakeMatrix(matrix, []);
      expect(parsed.lines).toHaveLength(15);
      expect(parsed.lines.every((line) => line.errors.length === 0)).toBe(true);
      const writer = new ErpNextRestDrugImportWriter(options());
      const operation = randomUUID();
      const sourceLines = [];
      for (const line of parsed.lines) {
        const code = `DIT-SAMPLE-${operation.slice(0, 8)}-${line.rowNumber}`;
        const specification =
          matrix[line.rowNumber - 1]![
            parsed.layout.fieldIndices.specification!
          ]!;
        await writer.ensureItem(
          options().scope,
          code,
          line.drugName,
          line.uom,
          operation,
          specification,
        );
        sourceLines.push({
          erpItemCode: code,
          batchId: line.batchId,
          expiryDate: line.expiryDate,
          quantity: line.quantity,
          uom: line.uom,
          unitPrice: line.unitPrice,
        });
      }
      const choices = await writer.getImportOptions(options().scope);
      const source: ErpPurchaseReceiptInput = {
        scope: options().scope,
        supplierCode: choices.suppliers[0]!.code,
        warehouseCode: choices.warehouseCode,
        sourceEventId: operation,
        idempotencyKey: `sample-${operation}`,
        correlationId: operation,
        lines: sourceLines,
      };
      const preview = await writer.postPurchaseReceipt(source);
      expect(preview).toMatchObject({
        outcome: "REVIEW_REQUIRED",
        totalAmount: "548.28",
      });
      const posted = await writer.postPurchaseReceipt({
        ...source,
        approvedTotal: "548.28",
      });
      expect(posted).toMatchObject({
        outcome: "POSTED",
        totalAmount: "548.28",
      });
      if (posted.outcome !== "POSTED")
        throw new Error("Supplier sample ledger was not verified");
      expect(posted.stockLedgerEntryIds).toHaveLength(15);
      const replay = await writer.postPurchaseReceipt({
        ...source,
        approvedTotal: "548.28",
      });
      expect(replay).toMatchObject({
        outcome: "POSTED",
        purchaseReceiptId: posted.purchaseReceiptId,
        stockLedgerEntryIds: posted.stockLedgerEntryIds,
      });
    }, 300_000);
});
