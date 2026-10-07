import { describe, expect, it } from "vitest";
import {
  InMemoryErpNextIntakeWriter,
  InMemoryErpNextItemWriter,
} from "../adapters/erpnext/in-memory-erpnext-item-intake-writer.js";
import { LocalDrugCatalogWriter } from "./local-drug-catalog-writer.js";
import type { DrugCatalogSqlExecutor } from "./local-drug-catalog-provider.js";

interface RowRecord {
  [key: string]: unknown;
}

class FakeDatabase implements DrugCatalogSqlExecutor {
  async transaction<T>(
    work: (tx: DrugCatalogSqlExecutor) => Promise<T>,
  ): Promise<T> {
    const snapshot = structuredClone(this.tables);
    try {
      return await work(this);
    } catch (error) {
      this.tables = snapshot;
      throw error;
    }
  }
  public tables: Record<string, RowRecord[]> = {
    drug_catalog_item: [],
    drug_shelf_location: [],
    drug_shelf_location_audit: [],
    clinical_drug_erp_item_mapping: [],
    clinical_drug_erp_item_mapping_audit: [],
    drug_intake_draft: [],
    drug_intake_audit: [],
  };

  async query<Row>(
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }> {
    const trimmed = text.trim();
    if (
      trimmed.startsWith("SELECT id FROM drug_catalog_item") &&
      trimmed.includes("AND id = $3")
    ) {
      return {
        rows: this.tables.drug_catalog_item!.filter(
          (r) =>
            r.tenant_id === values[0] &&
            r.clinic_id === values[1] &&
            r.id === values[2],
        ) as unknown as Row[],
      };
    }
    if (trimmed.startsWith("SELECT id FROM drug_catalog_item")) {
      const tenantId = values[0];
      const clinicId = values[1];
      const name = values[2];
      const spec = values[3];
      const match = this.tables.drug_catalog_item!.filter(
        (r) =>
          r.tenant_id === tenantId &&
          r.clinic_id === clinicId &&
          r.name === name &&
          (r.specification === spec || (!spec && !r.specification)) &&
          (r.manufacturer ?? "") === (values[4] ?? ""),
      );
      return { rows: match as unknown as Row[] };
    }

    if (trimmed.startsWith("INSERT INTO drug_catalog_item")) {
      const row = {
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        name: values[3],
        generic_name: values[4],
        brand_name: values[5],
        search_terms: values[6],
        specification: values[7],
        dosage_form: values[8],
        category: values[9],
        base_stock_unit: values[10],
        manufacturer: values[12],
        inventory_source_item_code: values[13],
        status: "ACTIVE",
        created_at: values[11],
        updated_at: values[11],
      };
      this.tables.drug_catalog_item!.push(row);
      return { rows: [] };
    }

    if (trimmed.startsWith("SELECT shelf_location, notes")) {
      const tenantId = values[0];
      const clinicId = values[1];
      const drugId = values[2];
      const match = this.tables.drug_shelf_location!.filter(
        (r) =>
          r.tenant_id === tenantId &&
          r.clinic_id === clinicId &&
          r.drug_catalog_item_id === drugId,
      );
      return { rows: match as unknown as Row[] };
    }

    if (trimmed.startsWith("INSERT INTO drug_shelf_location_audit")) {
      this.tables.drug_shelf_location_audit!.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        drug_catalog_item_id: values[3],
        old_shelf_location: values[4],
        new_shelf_location: values[5],
        actor_id: values[6],
        actor_role: values[7],
        correlation_id: values[8],
        recorded_at: values[9],
      });
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO drug_shelf_location")) {
      const tenantId = values[0];
      const clinicId = values[1];
      const drugId = values[2];
      const loc = values[3];
      const notes = values[4];
      const updatedBy = values[5];
      const updatedAt = values[6];

      const idx = this.tables.drug_shelf_location!.findIndex(
        (r) =>
          r.tenant_id === tenantId &&
          r.clinic_id === clinicId &&
          r.drug_catalog_item_id === drugId,
      );
      const row = {
        tenant_id: tenantId,
        clinic_id: clinicId,
        drug_catalog_item_id: drugId,
        shelf_location: loc,
        notes,
        updated_by: updatedBy,
        updated_at: updatedAt,
      };
      if (idx >= 0) {
        this.tables.drug_shelf_location![idx] = row;
      } else {
        this.tables.drug_shelf_location!.push(row);
      }
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO clinical_drug_erp_item_mapping (")) {
      this.tables.clinical_drug_erp_item_mapping!.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        catalog_item_id: values[3],
        erp_item_code: values[4],
        specification: values[5],
        base_stock_unit: values[6],
        dispensing_unit: values[7],
        unit_conversion_version: values[8],
        status: "ACTIVE",
        mapping_version: 1,
        confirmed_by: values[9],
      });
      return { rows: [] };
    }

    if (
      trimmed.startsWith("INSERT INTO clinical_drug_erp_item_mapping_audit")
    ) {
      this.tables.clinical_drug_erp_item_mapping_audit!.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        actor_id: values[3],
        actor_role: values[4],
        correlation_id: values[5],
        mapping_id: values[6],
        catalog_item_id: values[7],
        erp_item_code: values[8],
      });
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO drug_intake_draft")) {
      this.tables.drug_intake_draft!.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        draft_type: values[3],
        warehouse_code: values[4],
        supplier_name: values[5],
        source_file_name: values[6],
        source_file_sha256: values[7],
        lines_json: values[8],
        idempotency_key: values[9],
        actor_id: values[10],
        status: "DRAFT",
        created_at: values[11],
        updated_at: values[11],
      });
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO drug_intake_audit")) {
      this.tables.drug_intake_audit!.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        draft_id: values[3],
        action: values[4],
        actor_id: values[5],
        actor_role: values[6],
        correlation_id: values[7],
        payload_hash: values[8],
        recorded_at: values[9],
      });
      return { rows: [] };
    }

    if (trimmed.startsWith("SELECT * FROM drug_intake_draft")) {
      const tenantId = values[0];
      const clinicId = values[1];
      const id = values[2];
      const match = this.tables.drug_intake_draft!.filter(
        (r) =>
          r.tenant_id === tenantId && r.clinic_id === clinicId && r.id === id,
      );
      return { rows: match as unknown as Row[] };
    }

    if (trimmed.startsWith("UPDATE drug_intake_draft")) {
      const stockEntryId = values[0];
      const updatedAt = values[1];
      const tenantId = values[2];
      const clinicId = values[3];
      const id = values[4];
      const draft = this.tables.drug_intake_draft!.find(
        (r) =>
          r.tenant_id === tenantId && r.clinic_id === clinicId && r.id === id,
      );
      if (draft) {
        draft.status = "POSTED";
        draft.erp_stock_entry_id = stockEntryId;
        draft.updated_at = updatedAt;
      }
      return { rows: [] };
    }

    if (
      trimmed.startsWith(
        "SELECT catalog_item_id FROM clinical_drug_erp_item_mapping",
      )
    ) {
      const erpCode = values[2];
      const match = this.tables.clinical_drug_erp_item_mapping!.filter(
        (r) => r.erp_item_code === erpCode,
      );
      return { rows: match as unknown as Row[] };
    }

    return { rows: [] };
  }
}

describe("LocalDrugCatalogWriter", () => {
  const scope = { tenantId: "tenant-test", clinicId: "clinic-test" };
  const actor = { id: "admin-1", role: "CLINIC_ADMIN" };

  it("creates catalog item and shelf without silently activating a clinical ERP mapping", async () => {
    const db = new FakeDatabase();
    const erpItemWriter = new InMemoryErpNextItemWriter();
    const erpIntakeWriter = new InMemoryErpNextIntakeWriter();
    const writer = new LocalDrugCatalogWriter(
      db,
      erpItemWriter,
      erpIntakeWriter,
    );

    const drug = await writer.createDrug(
      scope,
      {
        name: "阿莫西林克拉维酸钾片",
        specification: "0.375g*14片",
        baseStockUnit: "盒",
        shelfLocation: "A-01",
        erpItemCode: "ERP-AMX-POT",
        humanConfirmed: true,
      },
      actor,
      "corr-001",
    );

    expect(drug.id).toBeDefined();
    expect(drug.name).toBe("阿莫西林克拉维酸钾片");

    // Shelf location read
    const loc = await writer.getShelfLocation(scope, drug.id);
    expect(loc.shelfLocation).toBe("A-01");
    expect(loc.displayLocation).toBe("A-01");

    // Audit verify
    expect(db.tables.drug_shelf_location_audit).toHaveLength(1);
    expect(db.tables.drug_shelf_location_audit![0]!.new_shelf_location).toBe(
      "A-01",
    );

    expect(db.tables.clinical_drug_erp_item_mapping).toHaveLength(0);
    expect(db.tables.clinical_drug_erp_item_mapping_audit).toHaveLength(0);
  });

  it("returns '未登记' when shelf location is empty or unset", async () => {
    const db = new FakeDatabase();
    const writer = new LocalDrugCatalogWriter(
      db,
      new InMemoryErpNextItemWriter(),
    );

    const drug = await writer.createDrug(
      scope,
      {
        name: "对乙酰氨基酚片",
        baseStockUnit: "盒",
        erpItemCode: "ERP-APAP-001",
        humanConfirmed: true,
      },
      actor,
      "corr-002",
    );

    const loc = await writer.getShelfLocation(scope, drug.id);
    expect(loc.shelfLocation).toBeNull();
    expect(loc.displayLocation).toBe("未登记");
  });

  it("refuses local catalog creation without an ERP writer and refuses cross-clinic shelf writes", async () => {
    const db = new FakeDatabase();
    const input = {
      name: "对乙酰氨基酚片",
      baseStockUnit: "盒",
      erpItemCode: "ERP-APAP-001",
      humanConfirmed: true as const,
    };
    await expect(
      new LocalDrugCatalogWriter(db).createDrug(
        scope,
        input,
        actor,
        "corr-no-erp",
      ),
    ).rejects.toMatchObject({ code: "ERP_ITEM_WRITER_UNCONFIGURED" });
    expect(db.tables.drug_catalog_item).toHaveLength(0);

    const writer = new LocalDrugCatalogWriter(
      db,
      new InMemoryErpNextItemWriter(),
    );
    const drug = await writer.createDrug(scope, input, actor, "corr-create");
    await expect(
      writer.setShelfLocation(
        { tenantId: scope.tenantId, clinicId: "other-clinic" },
        drug.id,
        "A-01",
        undefined,
        actor,
        "corr-cross",
      ),
    ).rejects.toMatchObject({ code: "DRUG_NOT_FOUND" });
    expect(db.tables.drug_shelf_location_audit).toHaveLength(0);
  });

  it("does not activate a local catalog drug when ERP Item confirmation fails", async () => {
    const db = new FakeDatabase();
    const writer = new LocalDrugCatalogWriter(db, {
      ensureItem: async () => {
        throw new Error("ERP unavailable");
      },
    });
    await expect(
      writer.createDrug(
        scope,
        {
          name: "待核验药品",
          baseStockUnit: "盒",
          erpItemCode: "ERP-PENDING-01",
          humanConfirmed: true,
        },
        actor,
        "corr-erp-down",
      ),
    ).rejects.toThrow("ERP unavailable");
    expect(db.tables.drug_catalog_item).toHaveLength(0);
    expect(db.tables.clinical_drug_erp_item_mapping).toHaveLength(0);
  });

  it("handles intake drafting, human confirmation, and ERP stock entry posting", async () => {
    const db = new FakeDatabase();
    const erpIntakeWriter = new InMemoryErpNextIntakeWriter();
    const writer = new LocalDrugCatalogWriter(db, undefined, erpIntakeWriter);

    // Create intake draft
    const draft = await writer.createDraft(
      scope,
      "MANUAL",
      "WH-MAIN",
      [
        {
          id: "line-1",
          rowNumber: 1,
          catalogItemId: "item-1",
          drugName: "阿莫西林",
          erpItemCode: "ERP-AMX",
          batchId: "202610A",
          expiryDate: "2028-10-31",
          quantity: "20",
          uom: "盒",
          unitPrice: "18.5",
          shelfLocation: "B-03",
          confidence: 1.0,
          matchStatus: "MATCHED",
          errors: [],
        },
      ],
      actor,
      "corr-003",
      "idemp-draft-001",
    );

    expect(draft.id).toBeDefined();
    expect(draft.status).toBe("DRAFT");

    // Post intake draft
    const receipt = await writer.postDraft(
      scope,
      {
        draftId: draft.id,
        idempotencyKey: draft.idempotencyKey,
        warehouseCode: "WH-MAIN",
        lines: [
          {
            drugName: "阿莫西林",
            erpItemCode: "ERP-AMX",
            batchId: "202610A",
            expiryDate: "2028-10-31",
            quantity: "20",
            uom: "盒",
            unitPrice: "18.5",
            shelfLocation: "B-03",
          },
        ],
        humanConfirmed: true,
      },
      actor,
      "corr-004",
    );

    expect(receipt.status).toBe("POSTED");
    expect(receipt.erpStockEntryId).toMatch(/^STE-MAT-REC-/);

    // Verify audit
    expect(db.tables.drug_intake_audit).toHaveLength(2);
    expect(db.tables.drug_intake_audit![1]!.action).toBe("INTAKE_POSTED");
  });

  it("rejects a changed posting key or line before calling ERP", async () => {
    const db = new FakeDatabase();
    const erpIntakeWriter = new InMemoryErpNextIntakeWriter();
    const writer = new LocalDrugCatalogWriter(db, undefined, erpIntakeWriter);
    const draft = await writer.createDraft(
      scope,
      "MANUAL",
      "WH-MAIN",
      [
        {
          id: "line-1",
          rowNumber: 1,
          catalogItemId: null,
          drugName: "阿莫西林",
          erpItemCode: "ERP-AMX",
          batchId: "LOT-1",
          expiryDate: "2028-10-31",
          quantity: "20",
          uom: "盒",
          unitPrice: "18.5",
          shelfLocation: null,
          confidence: 1,
          matchStatus: "UNRESOLVED",
          errors: [],
        },
      ],
      actor,
      "corr-create",
      "original-key-001",
    );
    const post = {
      draftId: draft.id,
      idempotencyKey: draft.idempotencyKey,
      warehouseCode: draft.warehouseCode,
      humanConfirmed: true as const,
      lines: [
        {
          drugName: "阿莫西林",
          erpItemCode: "ERP-AMX",
          batchId: "LOT-1",
          expiryDate: "2028-10-31",
          quantity: "20",
          uom: "盒",
          unitPrice: "18.5",
          shelfLocation: null,
        },
      ],
    };
    await expect(
      writer.postDraft(
        scope,
        { ...post, idempotencyKey: "new-key-002" },
        actor,
        "corr-key",
      ),
    ).rejects.toMatchObject({ code: "INTAKE_DRAFT_MISMATCH" });
    await expect(
      writer.postDraft(
        scope,
        { ...post, lines: [{ ...post.lines[0]!, quantity: "200" }] },
        actor,
        "corr-line",
      ),
    ).rejects.toMatchObject({ code: "INTAKE_DRAFT_MISMATCH" });
    expect(db.tables.drug_intake_draft![0]!.status).toBe("DRAFT");
    expect(db.tables.drug_intake_audit).toHaveLength(1);
  });

  it("never records a posted receipt when the ERP writer is absent", async () => {
    const db = new FakeDatabase();
    const writer = new LocalDrugCatalogWriter(db);
    const line = {
      id: "line-1",
      rowNumber: 1,
      catalogItemId: null,
      drugName: "阿莫西林",
      erpItemCode: "ERP-AMX",
      batchId: "LOT-1",
      expiryDate: "2028-10-31",
      quantity: "20",
      uom: "盒",
      unitPrice: "18.5",
      shelfLocation: null,
      confidence: 1,
      matchStatus: "UNRESOLVED" as const,
      errors: [],
    };
    const draft = await writer.createDraft(
      scope,
      "SPREADSHEET",
      "WH-MAIN",
      [line],
      actor,
      "corr-draft",
      "intake-key-001",
    );
    await expect(
      writer.postDraft(
        scope,
        {
          draftId: draft.id,
          idempotencyKey: draft.idempotencyKey,
          warehouseCode: draft.warehouseCode,
          lines: [
            {
              drugName: line.drugName,
              erpItemCode: line.erpItemCode,
              batchId: line.batchId,
              expiryDate: line.expiryDate,
              quantity: line.quantity,
              uom: line.uom,
              unitPrice: line.unitPrice,
              shelfLocation: null,
            },
          ],
          humanConfirmed: true,
        },
        actor,
        "corr-post",
      ),
    ).rejects.toMatchObject({ code: "ERP_INTAKE_WRITER_UNCONFIGURED" });
    expect(db.tables.drug_intake_draft![0]!.status).toBe("DRAFT");
    expect(db.tables.drug_intake_audit).toHaveLength(1);
  });
});
