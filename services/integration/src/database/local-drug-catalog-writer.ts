import { createHash, randomUUID } from "node:crypto";
import type { ResourceScope } from "../domain/authorization.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type {
  CreateDrugManualInput,
  DrugCatalogImportDraftRow,
  IntakeDraft,
  IntakeDraftLine,
  PostIntakeInput,
} from "../domain/drug-intake-shelf.js";
import { AppError } from "../errors.js";
import type {
  ActorContext,
  DrugCatalogWriter,
  DrugIntakeDraftStore,
  IntakePostingReceipt,
  ShelfLocationRecord,
} from "../ports/drug-catalog-writer.js";
import type {
  ErpNextIntakeWriter,
  ErpNextItemWriter,
} from "../ports/erpnext-item-intake-writer.js";
import type { DrugCatalogSqlExecutor } from "./local-drug-catalog-provider.js";

export class LocalDrugCatalogWriter
  implements DrugCatalogWriter, DrugIntakeDraftStore
{
  constructor(
    private readonly database: DrugCatalogSqlExecutor,
    private readonly erpItemWriter?: ErpNextItemWriter,
    private readonly erpIntakeWriter?: ErpNextIntakeWriter,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async createDrug(
    scope: ResourceScope,
    input: CreateDrugManualInput,
    actor: ActorContext,
    correlationId: string,
  ): Promise<DrugCatalogItem> {
    if (!this.erpItemWriter || !input.erpItemCode) {
      throw new AppError(
        503,
        "ERP_ITEM_WRITER_UNCONFIGURED",
        "ERP 商品写入与人工确认编码尚未就绪，药品资料未创建。",
        false,
      );
    }
    const existing = await this.database.query<{ id: string }>(
      `SELECT id FROM drug_catalog_item
       WHERE tenant_id = $1 AND clinic_id = $2 AND name = $3
         AND (($4::text IS NULL AND specification IS NULL) OR specification = $4::text)`,
      [scope.tenantId, scope.clinicId, input.name, input.specification ?? null],
    );

    if (existing.rows.length > 0) {
      throw new AppError(
        409,
        "DUPLICATE_DRUG_ITEM",
        "该药品名称与规格已存在于当前诊所目录，不能重复创建。",
        false,
      );
    }

    await this.erpItemWriter.ensureItem(
      scope,
      input.erpItemCode,
      input.name,
      input.baseStockUnit,
      correlationId,
    );

    const drugId = randomUUID();
    const currentTime = this.now();
    const searchTerms = [
      input.name,
      input.genericName ?? "",
      input.brandName ?? "",
      input.category ?? "",
    ]
      .filter(Boolean)
      .join(" ");

    await this.database.query(
      `INSERT INTO drug_catalog_item (
        id, tenant_id, clinic_id, name, generic_name, brand_name,
        search_terms, specification, dosage_form, category, base_stock_unit,
        status, source_system, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE', 'LOCAL_MVP', $12, $12)`,
      [
        drugId,
        scope.tenantId,
        scope.clinicId,
        input.name,
        input.genericName ?? null,
        input.brandName ?? null,
        searchTerms,
        input.specification ?? null,
        input.dosageForm ?? null,
        input.category ?? null,
        input.baseStockUnit,
        currentTime,
      ],
    );

    if (input.shelfLocation) {
      await this.setShelfLocation(
        scope,
        drugId,
        input.shelfLocation,
        "创建药品时初始登记",
        actor,
        correlationId,
      );
    }

    if (input.erpItemCode) {
      const mappingId = randomUUID();
      await this.database.query(
        `INSERT INTO clinical_drug_erp_item_mapping (
          id, tenant_id, clinic_id, catalog_item_id, erp_item_code,
          specification, base_stock_unit, dispensing_unit, unit_conversion_version,
          status, mapping_version, confirmed_by, confirmed_at, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ACTIVE', 1, $10, $11, $11, $11)`,
        [
          mappingId,
          scope.tenantId,
          scope.clinicId,
          drugId,
          input.erpItemCode,
          input.specification ?? "标准规格",
          input.baseStockUnit,
          input.dispensingUnit ?? "tablet",
          input.unitConversionVersion ?? "v1",
          actor.id,
          currentTime,
        ],
      );

      await this.database.query(
        `INSERT INTO clinical_drug_erp_item_mapping_audit (
          id, tenant_id, clinic_id, event_type, actor_id, actor_role,
          correlation_id, mapping_id, catalog_item_id, erp_item_code, mapping_version, recorded_at
        ) VALUES ($1, $2, $3, 'MAPPING_CONFIRMED', $4, $5, $6, $7, $8, $9, 1, $10)`,
        [
          randomUUID(),
          scope.tenantId,
          scope.clinicId,
          actor.id,
          actor.role ?? "CLINIC_ADMIN",
          correlationId,
          mappingId,
          drugId,
          input.erpItemCode,
          currentTime,
        ],
      );
    }

    return {
      id: drugId,
      name: input.name,
      ...(input.genericName ? { genericName: input.genericName } : {}),
      ...(input.brandName ? { brandName: input.brandName } : {}),
      ...(input.specification ? { specification: input.specification } : {}),
      ...(input.dosageForm ? { dosageForm: input.dosageForm } : {}),
      ...(input.category ? { category: input.category } : {}),
      baseStockUnit: input.baseStockUnit,
      status: "ACTIVE",
      sourceSystem: "LOCAL_MVP",
      createdAt: currentTime.toISOString(),
      updatedAt: currentTime.toISOString(),
    };
  }

  async batchCreateDrugs(
    scope: ResourceScope,
    rows: DrugCatalogImportDraftRow[],
    actor: ActorContext,
    correlationId: string,
  ): Promise<{ createdCount: number; items: DrugCatalogItem[] }> {
    const items: DrugCatalogItem[] = [];
    for (const row of rows) {
      if (row.status === "INVALID" || !row.name) continue;
      if (!row.erpItemCode) {
        throw new AppError(
          400,
          "ERP_ITEM_CODE_REQUIRED",
          "批量建档须逐行核对 ERP 商品编码。",
          false,
        );
      }
      try {
        const item = await this.createDrug(
          scope,
          {
            name: row.name,
            genericName: row.genericName,
            specification: row.specification,
            dosageForm: row.dosageForm,
            baseStockUnit: row.baseStockUnit,
            shelfLocation: row.shelfLocation,
            erpItemCode: row.erpItemCode,
            humanConfirmed: true,
          },
          actor,
          correlationId,
        );
        items.push(item);
      } catch (err) {
        // If duplicate in batch, skip safely
        if (err instanceof AppError && err.code === "DUPLICATE_DRUG_ITEM") {
          continue;
        }
        throw err;
      }
    }
    return { createdCount: items.length, items };
  }

  async getShelfLocation(
    scope: ResourceScope,
    drugId: string,
  ): Promise<ShelfLocationRecord> {
    const result = await this.database.query<{
      shelf_location: string;
      notes: string | null;
      updated_by: string;
      updated_at: Date;
    }>(
      `SELECT shelf_location, notes, updated_by, updated_at
       FROM drug_shelf_location
       WHERE tenant_id = $1 AND clinic_id = $2 AND drug_catalog_item_id = $3`,
      [scope.tenantId, scope.clinicId, drugId],
    );

    const row = result.rows[0];
    if (!row) {
      return {
        drugId,
        shelfLocation: null,
        displayLocation: "未登记",
      };
    }

    return {
      drugId,
      shelfLocation: row.shelf_location,
      displayLocation: row.shelf_location || "未登记",
      notes: row.notes ?? undefined,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at.toISOString(),
    };
  }

  async setShelfLocation(
    scope: ResourceScope,
    drugId: string,
    shelfLocation: string | null,
    notes: string | undefined,
    actor: ActorContext,
    correlationId: string,
  ): Promise<ShelfLocationRecord> {
    const scopedDrug = await this.database.query<{ id: string }>(
      `SELECT id FROM drug_catalog_item WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`,
      [scope.tenantId, scope.clinicId, drugId],
    );
    if (scopedDrug.rows.length !== 1) {
      throw new AppError(
        404,
        "DRUG_NOT_FOUND",
        "当前诊所未找到该药品。",
        false,
      );
    }
    const oldRec = await this.getShelfLocation(scope, drugId);
    const currentTime = this.now();

    if (shelfLocation && shelfLocation.trim().length > 0) {
      const loc = shelfLocation.trim();
      await this.database.query(
        `INSERT INTO drug_shelf_location (tenant_id, clinic_id, drug_catalog_item_id, shelf_location, notes, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tenant_id, clinic_id, drug_catalog_item_id)
         DO UPDATE SET shelf_location = EXCLUDED.shelf_location, notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
        [
          scope.tenantId,
          scope.clinicId,
          drugId,
          loc,
          notes ?? null,
          actor.id,
          currentTime,
        ],
      );

      await this.database.query(
        `INSERT INTO drug_shelf_location_audit (id, tenant_id, clinic_id, drug_catalog_item_id, old_shelf_location, new_shelf_location, actor_id, actor_role, correlation_id, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          randomUUID(),
          scope.tenantId,
          scope.clinicId,
          drugId,
          oldRec.shelfLocation,
          loc,
          actor.id,
          actor.role ?? "CLINIC_ADMIN",
          correlationId,
          currentTime,
        ],
      );

      return {
        drugId,
        shelfLocation: loc,
        displayLocation: loc,
        notes,
        updatedBy: actor.id,
        updatedAt: currentTime.toISOString(),
      };
    } else {
      await this.database.query(
        `DELETE FROM drug_shelf_location WHERE tenant_id = $1 AND clinic_id = $2 AND drug_catalog_item_id = $3`,
        [scope.tenantId, scope.clinicId, drugId],
      );

      if (oldRec.shelfLocation) {
        await this.database.query(
          `INSERT INTO drug_shelf_location_audit (id, tenant_id, clinic_id, drug_catalog_item_id, old_shelf_location, new_shelf_location, actor_id, actor_role, correlation_id, recorded_at)
           VALUES ($1, $2, $3, $4, $5, '未登记', $6, $7, $8, $9)`,
          [
            randomUUID(),
            scope.tenantId,
            scope.clinicId,
            drugId,
            oldRec.shelfLocation,
            actor.id,
            actor.role ?? "CLINIC_ADMIN",
            correlationId,
            currentTime,
          ],
        );
      }

      return {
        drugId,
        shelfLocation: null,
        displayLocation: "未登记",
        notes,
        updatedBy: actor.id,
        updatedAt: currentTime.toISOString(),
      };
    }
  }

  async createDraft(
    scope: ResourceScope,
    draftType: "MANUAL" | "SPREADSHEET" | "OCR_IMAGE",
    warehouseCode: string,
    lines: IntakeDraftLine[],
    actor: ActorContext,
    correlationId: string,
    idempotencyKey: string = `draft-${Date.now()}-${randomUUID().slice(0, 8)}`,
    supplierName?: string,
    sourceFileName?: string,
    sourceFileSha256?: string,
  ): Promise<IntakeDraft> {
    const draftId = randomUUID();
    const currentTime = this.now();

    await this.database.query(
      `INSERT INTO drug_intake_draft (
        id, tenant_id, clinic_id, draft_type, status, warehouse_code,
        supplier_name, source_file_name, source_file_sha256, lines_json,
        idempotency_key, actor_id, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, 'DRAFT', $5, $6, $7, $8, $9, $10, $11, $12, $12)`,
      [
        draftId,
        scope.tenantId,
        scope.clinicId,
        draftType,
        warehouseCode,
        supplierName ?? null,
        sourceFileName ?? null,
        sourceFileSha256 ?? null,
        JSON.stringify(lines),
        idempotencyKey,
        actor.id,
        currentTime,
      ],
    );

    const payloadHash = createHash("sha256")
      .update(JSON.stringify(lines))
      .digest("hex");

    await this.database.query(
      `INSERT INTO drug_intake_audit (
        id, tenant_id, clinic_id, draft_id, action, actor_id, actor_role,
        correlation_id, payload_hash, recorded_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        randomUUID(),
        scope.tenantId,
        scope.clinicId,
        draftId,
        "DRAFT_CREATED",
        actor.id,
        actor.role ?? "CLINIC_ADMIN",
        correlationId,
        payloadHash,
        currentTime,
      ],
    );

    return {
      id: draftId,
      draftType,
      status: "DRAFT",
      warehouseCode,
      supplierName,
      sourceFileName,
      sourceFileSha256,
      lines,
      idempotencyKey,
      createdAt: currentTime.toISOString(),
      updatedAt: currentTime.toISOString(),
    };
  }

  async getDraft(
    scope: ResourceScope,
    draftId: string,
  ): Promise<IntakeDraft | undefined> {
    const result = await this.database.query<{
      id: string;
      draft_type: "MANUAL" | "SPREADSHEET" | "OCR_IMAGE";
      status: "DRAFT" | "CONFIRMED" | "POSTED" | "CANCELLED";
      warehouse_code: string;
      supplier_name: string | null;
      source_file_name: string | null;
      source_file_sha256: string | null;
      lines_json: unknown;
      erp_stock_entry_id: string | null;
      idempotency_key: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT * FROM drug_intake_draft
       WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`,
      [scope.tenantId, scope.clinicId, draftId],
    );

    const row = result.rows[0];
    if (!row) return undefined;

    return {
      id: row.id,
      draftType: row.draft_type,
      status: row.status,
      warehouseCode: row.warehouse_code,
      supplierName: row.supplier_name ?? undefined,
      sourceFileName: row.source_file_name ?? undefined,
      sourceFileSha256: row.source_file_sha256 ?? undefined,
      lines: (typeof row.lines_json === "string"
        ? JSON.parse(row.lines_json)
        : row.lines_json) as IntakeDraftLine[],
      erpStockEntryId: row.erp_stock_entry_id ?? undefined,
      idempotencyKey: row.idempotency_key,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  async listDrafts(
    scope: ResourceScope,
    limit: number = 20,
  ): Promise<IntakeDraft[]> {
    const result = await this.database.query<{
      id: string;
      draft_type: "MANUAL" | "SPREADSHEET" | "OCR_IMAGE";
      status: "DRAFT" | "CONFIRMED" | "POSTED" | "CANCELLED";
      warehouse_code: string;
      supplier_name: string | null;
      source_file_name: string | null;
      source_file_sha256: string | null;
      lines_json: unknown;
      erp_stock_entry_id: string | null;
      idempotency_key: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT * FROM drug_intake_draft
       WHERE tenant_id = $1 AND clinic_id = $2
       ORDER BY created_at DESC LIMIT $3`,
      [scope.tenantId, scope.clinicId, limit],
    );

    return result.rows.map((row) => ({
      id: row.id,
      draftType: row.draft_type,
      status: row.status,
      warehouseCode: row.warehouse_code,
      supplierName: row.supplier_name ?? undefined,
      sourceFileName: row.source_file_name ?? undefined,
      sourceFileSha256: row.source_file_sha256 ?? undefined,
      lines: (typeof row.lines_json === "string"
        ? JSON.parse(row.lines_json)
        : row.lines_json) as IntakeDraftLine[],
      erpStockEntryId: row.erp_stock_entry_id ?? undefined,
      idempotencyKey: row.idempotency_key,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    }));
  }

  async postDraft(
    scope: ResourceScope,
    input: PostIntakeInput,
    actor: ActorContext,
    correlationId: string,
  ): Promise<IntakePostingReceipt> {
    const draft = await this.getDraft(scope, input.draftId);
    if (!draft) {
      throw new AppError(404, "DRAFT_NOT_FOUND", "未找到该进货草稿。");
    }

    const sameLines =
      draft.lines.length === input.lines.length &&
      draft.lines.every((line, index) => {
        const submitted = input.lines[index];
        return (
          submitted !== undefined &&
          line.drugName === submitted.drugName &&
          line.erpItemCode === submitted.erpItemCode &&
          line.batchId === submitted.batchId &&
          line.expiryDate === submitted.expiryDate &&
          line.quantity === submitted.quantity &&
          line.uom === submitted.uom &&
          line.unitPrice === submitted.unitPrice &&
          line.shelfLocation === (submitted.shelfLocation ?? null)
        );
      });
    if (
      input.idempotencyKey !== draft.idempotencyKey ||
      input.warehouseCode !== draft.warehouseCode ||
      !sameLines
    ) {
      throw new AppError(
        409,
        "INTAKE_DRAFT_MISMATCH",
        "过账内容与已保存草稿或原操作键不一致，请重新核对。",
        false,
      );
    }

    if (draft.status === "POSTED" && draft.erpStockEntryId) {
      return {
        draftId: draft.id,
        erpStockEntryId: draft.erpStockEntryId,
        status: "POSTED",
        warehouseCode: draft.warehouseCode,
        lineCount: draft.lines.length,
        postedAt: draft.updatedAt,
        correlationId,
      };
    }

    if (draft.status !== "DRAFT") {
      throw new AppError(
        409,
        "INTAKE_DRAFT_NOT_POSTABLE",
        "该草稿当前状态不允许过账。",
        false,
      );
    }

    if (!this.erpIntakeWriter) {
      throw new AppError(
        503,
        "ERP_INTAKE_WRITER_UNCONFIGURED",
        "ERP 进货过账服务尚未配置。",
      );
    }

    const postingResult = await this.erpIntakeWriter.postMaterialReceipt({
      scope,
      warehouseCode: input.warehouseCode,
      lines: input.lines.map((l) => ({
        erpItemCode: l.erpItemCode,
        batchId: l.batchId,
        expiryDate: l.expiryDate,
        quantity: l.quantity,
        uom: l.uom,
        unitPrice: l.unitPrice,
      })),
      idempotencyKey: input.idempotencyKey,
      correlationId,
      sourceEventId: draft.id,
    });

    const currentTime = this.now();
    await this.database.query(
      `UPDATE drug_intake_draft
       SET status = 'POSTED', erp_stock_entry_id = $1, updated_at = $2
       WHERE tenant_id = $3 AND clinic_id = $4 AND id = $5`,
      [
        postingResult.stockEntryId,
        currentTime,
        scope.tenantId,
        scope.clinicId,
        draft.id,
      ],
    );

    const payloadHash = createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex");

    await this.database.query(
      `INSERT INTO drug_intake_audit (
        id, tenant_id, clinic_id, draft_id, action, actor_id, actor_role,
        correlation_id, erp_stock_entry_id, payload_hash, recorded_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        randomUUID(),
        scope.tenantId,
        scope.clinicId,
        draft.id,
        "INTAKE_POSTED",
        actor.id,
        actor.role ?? "CLINIC_ADMIN",
        correlationId,
        postingResult.stockEntryId,
        payloadHash,
        currentTime,
      ],
    );

    // Also update shelf locations for lines that specified shelfLocation
    for (const line of input.lines) {
      if (line.shelfLocation) {
        // find drug by erpItemCode
        const mappingRes = await this.database.query<{
          catalog_item_id: string;
        }>(
          `SELECT catalog_item_id FROM clinical_drug_erp_item_mapping
           WHERE tenant_id = $1 AND clinic_id = $2 AND erp_item_code = $3 AND status = 'ACTIVE' LIMIT 1`,
          [scope.tenantId, scope.clinicId, line.erpItemCode],
        );
        if (mappingRes.rows[0]?.catalog_item_id) {
          await this.setShelfLocation(
            scope,
            mappingRes.rows[0].catalog_item_id,
            line.shelfLocation,
            `进货过账更新货位 (单据 ${postingResult.stockEntryId})`,
            actor,
            correlationId,
          );
        }
      }
    }

    return {
      draftId: draft.id,
      erpStockEntryId: postingResult.stockEntryId,
      status: "POSTED",
      warehouseCode: input.warehouseCode,
      lineCount: input.lines.length,
      postedAt: currentTime.toISOString(),
      correlationId,
    };
  }
}
