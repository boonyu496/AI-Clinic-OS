import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import {
  InMemoryErpNextIntakeWriter,
  InMemoryErpNextItemWriter,
} from "../adapters/erpnext/in-memory-erpnext-item-intake-writer.js";
import { LocalDrugCatalogWriter } from "../database/local-drug-catalog-writer.js";
import type { DrugCatalogSqlExecutor } from "../database/local-drug-catalog-provider.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";

class MockDatabase implements DrugCatalogSqlExecutor {
  async transaction<T>(
    work: (tx: DrugCatalogSqlExecutor) => Promise<T>,
  ): Promise<T> {
    const snapshot = structuredClone({
      catalog: this.catalog,
      shelfLocations: this.shelfLocations,
      shelfAudits: this.shelfAudits,
      erpMappings: this.erpMappings,
      erpMappingAudits: this.erpMappingAudits,
      intakeDrafts: this.intakeDrafts,
      intakeAudits: this.intakeAudits,
    });
    try {
      return await work(this);
    } catch (error) {
      Object.assign(this, snapshot);
      throw error;
    }
  }
  public catalog: Array<Record<string, unknown>> = [];
  public shelfLocations: Array<Record<string, unknown>> = [];
  public shelfAudits: Array<Record<string, unknown>> = [];
  public erpMappings: Array<Record<string, unknown>> = [];
  public erpMappingAudits: Array<Record<string, unknown>> = [];
  public intakeDrafts: Array<Record<string, unknown>> = [];
  public intakeAudits: Array<Record<string, unknown>> = [];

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
        rows: this.catalog.filter(
          (r) =>
            r.tenant_id === values[0] &&
            r.clinic_id === values[1] &&
            r.id === values[2],
        ) as unknown as Row[],
      };
    }

    if (trimmed.startsWith("SELECT id FROM drug_catalog_item")) {
      const match = this.catalog.filter(
        (r) =>
          r.tenant_id === values[0] &&
          r.clinic_id === values[1] &&
          r.name === values[2] &&
          (r.specification === values[3] || (!values[3] && !r.specification)) &&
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
        status: "ACTIVE",
        source_system: "LOCAL_MVP",
        created_at: values[11],
        updated_at: values[11],
      };
      this.catalog.push(row);
      return { rows: [] };
    }

    if (trimmed.startsWith("SELECT shelf_location, notes")) {
      const match = this.shelfLocations.filter(
        (r) =>
          r.tenant_id === values[0] &&
          r.clinic_id === values[1] &&
          r.drug_catalog_item_id === values[2],
      );
      return { rows: match as unknown as Row[] };
    }

    if (trimmed.startsWith("INSERT INTO drug_shelf_location_audit")) {
      this.shelfAudits.push({
        id: values[0],
        old: values[4],
        new: values[5],
      });
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO drug_shelf_location")) {
      const idx = this.shelfLocations.findIndex(
        (r) =>
          r.tenant_id === values[0] &&
          r.clinic_id === values[1] &&
          r.drug_catalog_item_id === values[2],
      );
      const row = {
        tenant_id: values[0],
        clinic_id: values[1],
        drug_catalog_item_id: values[2],
        shelf_location: values[3],
        notes: values[4],
        updated_by: values[5],
        updated_at: values[6],
      };
      if (idx >= 0) this.shelfLocations[idx] = row;
      else this.shelfLocations.push(row);
      return { rows: [] };
    }

    if (trimmed.startsWith("DELETE FROM drug_shelf_location")) {
      this.shelfLocations = this.shelfLocations.filter(
        (r) =>
          !(
            r.tenant_id === values[0] &&
            r.clinic_id === values[1] &&
            r.drug_catalog_item_id === values[2]
          ),
      );
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO clinical_drug_erp_item_mapping (")) {
      this.erpMappings.push({
        id: values[0],
        catalog_item_id: values[3],
        erp_item_code: values[4],
      });
      return { rows: [] };
    }

    if (
      trimmed.startsWith("INSERT INTO clinical_drug_erp_item_mapping_audit")
    ) {
      this.erpMappingAudits.push({ id: values[0] });
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO drug_intake_draft")) {
      this.intakeDrafts.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        draft_type: values[3],
        status: "DRAFT",
        warehouse_code: values[4],
        supplier_name: values[5],
        source_file_name: values[6],
        source_file_sha256: values[7],
        lines_json: values[8],
        idempotency_key: values[9],
        actor_id: values[10],
        created_at: values[11],
        updated_at: values[11],
      });
      return { rows: [] };
    }

    if (trimmed.startsWith("INSERT INTO drug_intake_audit")) {
      this.intakeAudits.push({
        id: values[0],
        action: values[4],
      });
      return { rows: [] };
    }

    if (trimmed.startsWith("SELECT * FROM drug_intake_draft")) {
      const match = this.intakeDrafts.filter(
        (r) =>
          r.tenant_id === values[0] &&
          r.clinic_id === values[1] &&
          r.id === values[2],
      );
      return { rows: match as unknown as Row[] };
    }

    if (
      trimmed.startsWith(
        "SELECT catalog_item_id FROM clinical_drug_erp_item_mapping",
      )
    ) {
      const match = this.erpMappings.filter(
        (r) => r.erp_item_code === values[2],
      );
      return { rows: match as unknown as Row[] };
    }

    if (trimmed.startsWith("UPDATE drug_intake_draft")) {
      const draft = this.intakeDrafts.find(
        (r) =>
          r.tenant_id === values[2] &&
          r.clinic_id === values[3] &&
          r.id === values[4],
      );
      if (draft) {
        draft.status = "POSTED";
        draft.erp_stock_entry_id = values[0];
        draft.updated_at = values[1];
      }
      return { rows: [] };
    }

    return { rows: [] };
  }
}

class MockDrugCatalogReader implements DrugCatalogReader {
  constructor(private readonly db: MockDatabase) {}
  async search(): Promise<DrugCatalogItem[]> {
    return this.db.catalog.map((c) => ({
      id: c.id,
      name: c.name,
      specification: c.specification,
      baseStockUnit: c.base_stock_unit,
      status: "ACTIVE",
      sourceSystem: "LOCAL_MVP",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
  }
  async findById(
    scope: { tenantId: string; clinicId: string },
    drugId: string,
  ): Promise<DrugCatalogItem | undefined> {
    const row = this.db.catalog.find(
      (c) =>
        c.id === drugId &&
        c.tenant_id === scope.tenantId &&
        c.clinic_id === scope.clinicId,
    );
    if (!row) return undefined;
    return {
      id: row.id,
      name: row.name,
      specification: row.specification,
      baseStockUnit: row.base_stock_unit,
      status: "ACTIVE",
      sourceSystem: "LOCAL_MVP",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }
}

describe("Clinic Admin Drug and Intake Routes", () => {
  const tenantId = "tenant-alpha";
  const clinicId = "clinic-alpha";

  function createPrincipal(
    role: "CLINIC_ADMIN" | "NURSE" | "DOCTOR",
    id: string,
  ): AuthenticatedPrincipal {
    const scope = { tenantId, clinicId };
    return {
      id,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications: [],
    };
  }

  function createTestApp(principal: AuthenticatedPrincipal) {
    const db = new MockDatabase();
    const erpItemWriter = new InMemoryErpNextItemWriter();
    const erpIntakeWriter = new InMemoryErpNextIntakeWriter();
    const drugCatalogWriter = new LocalDrugCatalogWriter(
      db,
      erpItemWriter,
      erpIntakeWriter,
    );
    const drugCatalogReader = new MockDrugCatalogReader(db);

    const principalResolver: PrincipalResolver = {
      resolve: async () => principal,
    };

    const app = buildApp({
      principalResolver,
      drugCatalogReader,
      drugCatalogWriter,
      drugIntakeDraftStore: drugCatalogWriter,
    });

    return { app, db };
  }

  it("allows CLINIC_ADMIN to create drug manually with optional shelf location and erp code", async () => {
    const admin = createPrincipal("CLINIC_ADMIN", "admin-1");
    const { app, db } = createTestApp(admin);

    const res = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/drugs",
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
        "x-correlation-id": "test-corr-1",
      },
      payload: {
        name: "阿莫西林胶囊",
        specification: "0.25g*24粒",
        baseStockUnit: "盒",
        shelfLocation: "A柜1层",
        erpItemCode: "ERP-AMX-025",
        humanConfirmed: true,
      },
    });

    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.drug.id).toBeDefined();
    expect(data.drug.name).toBe("阿莫西林胶囊");
    expect(db.catalog).toHaveLength(1);
    expect(db.shelfLocations).toHaveLength(1);
    expect(db.shelfLocations[0].shelf_location).toBe("A柜1层");
    expect(db.erpMappings).toHaveLength(0); // mapping requires a separate explicit confirmation

    // Duplicate creation blocked with 409
    const dupRes = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/drugs",
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
      payload: {
        name: "阿莫西林胶囊",
        specification: "0.25g*24粒",
        baseStockUnit: "盒",
        erpItemCode: "ERP-AMX-025",
        humanConfirmed: true,
      },
    });
    expect(dupRes.statusCode).toBe(409);
  });

  it("allows parsing spreadsheet and OCR text into drug catalog import drafts", async () => {
    const admin = createPrincipal("CLINIC_ADMIN", "admin-1");
    const { app } = createTestApp(admin);

    // Spreadsheet import draft
    const csvRes = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/drugs/import-draft",
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
      payload: {
        type: "SPREADSHEET",
        content: "药品名称,规格,单位,货位\n头孢拉定胶囊,0.25g*12粒,盒,B-01",
      },
    });
    expect(csvRes.statusCode).toBe(200);
    const csvData = csvRes.json().data;
    expect(csvData.totalCount).toBe(1);
    expect(csvData.validCount).toBe(1);
    expect(csvData.rows[0].name).toBe("头孢拉定胶囊");
    expect(csvData.rows[0].shelfLocation).toBe("B-01");

    // OCR text import draft
    const ocrRes = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/drugs/import-draft",
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
      payload: {
        type: "OCR_IMAGE",
        content: "布洛芬缓释胶囊 0.3g*20粒 盒 A-02",
      },
    });
    expect(ocrRes.statusCode).toBe(200);
    const ocrData = ocrRes.json().data;
    expect(ocrData.totalCount).toBe(1);
    expect(ocrData.rows[0].name).toBe("布洛芬缓释胶囊");
  });

  it("updates shelf location with audit and reads '未登记' when empty", async () => {
    const nurse = createPrincipal("NURSE", "nurse-1");
    const { app, db } = createTestApp(nurse);

    // Seed drug in DB
    const drugId = "a0000000-0000-4000-8000-000000000001";
    db.catalog.push({
      id: drugId,
      tenant_id: tenantId,
      clinic_id: clinicId,
      name: "复方甘草片",
      base_stock_unit: "瓶",
      status: "ACTIVE",
    });

    // Read initial location: should be "未登记"
    const readInitial = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}/shelf-location`,
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
    });
    expect(readInitial.statusCode).toBe(200);
    expect(readInitial.json().data.record.displayLocation).toBe("未登记");

    // Update shelf location as Nurse
    const updateRes = await app.inject({
      method: "PUT",
      url: `/v1/clinic-admin/drugs/${drugId}/shelf-location`,
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
      payload: {
        shelfLocation: "中药房C柜3层",
        notes: "调拨货位",
        humanConfirmed: true,
      },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().data.record.shelfLocation).toBe("中药房C柜3层");
    expect(db.shelfAudits).toHaveLength(1);

    // Read updated location
    const readUpdated = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}/shelf-location`,
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
    });
    expect(readUpdated.statusCode).toBe(200);
    expect(readUpdated.json().data.record.displayLocation).toBe("中药房C柜3层");
  });

  it("creates intake draft and posts to ERP Stock Entry with docstatus 1", async () => {
    const admin = createPrincipal("CLINIC_ADMIN", "admin-1");
    const { app, db } = createTestApp(admin);

    // 1. Create intake draft
    const draftRes = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/inventory/intake-draft",
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
      payload: {
        draftType: "MANUAL",
        warehouseCode: "WH-CENTRAL",
        supplierName: "华东医药",
        lines: [
          {
            id: "line-1",
            rowNumber: 1,
            catalogItemId: null,
            drugName: "阿莫西林",
            erpItemCode: "ERP-AMX-025",
            batchId: "LOT-202610",
            expiryDate: "2028-10-31",
            quantity: "50",
            uom: "盒",
            unitPrice: "12.5",
            shelfLocation: "A-01",
            confidence: 1,
            matchStatus: "UNRESOLVED",
            errors: [],
          },
        ],
      },
    });
    expect(draftRes.statusCode).toBe(200);
    const draft = draftRes.json().data.draft;
    expect(draft.id).toBeDefined();

    // 2. Post intake draft
    const postRes = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/inventory/intake-post",
      headers: {
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
      payload: {
        draftId: draft.id,
        idempotencyKey: draft.idempotencyKey,
        warehouseCode: "WH-CENTRAL",
        lines: [
          {
            drugName: "阿莫西林",
            erpItemCode: "ERP-AMX-025",
            batchId: "LOT-202610",
            expiryDate: "2028-10-31",
            quantity: "50",
            uom: "盒",
            unitPrice: "12.5",
            shelfLocation: "A-01",
          },
        ],
        humanConfirmed: true,
      },
    });

    expect(postRes.statusCode).toBe(200);
    const receipt = postRes.json().data.receipt;
    expect(receipt.status).toBe("POSTED");
    expect(receipt.erpStockEntryId).toMatch(/^STE-MAT-REC-/);
    expect(receipt.lineCount).toBe(1);

    // Check draft status updated to POSTED
    expect(db.intakeDrafts[0].status).toBe("POSTED");
    expect(db.intakeDrafts[0].erp_stock_entry_id).toBe(receipt.erpStockEntryId);
    expect(db.intakeAudits.some((a) => a.action === "INTAKE_POSTED")).toBe(
      true,
    );
  });
});
