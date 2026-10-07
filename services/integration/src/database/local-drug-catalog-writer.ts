import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ResourceScope } from "../domain/authorization.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import {
  drugShelfLookupKey,
  isIntakeFailureBeforeReceipt,
  type CreateDrugManualInput,
  type DrugCatalogImportDraftRow,
  type IntakeDraft,
  type IntakeDraftLine,
  type PostIntakeInput,
} from "../domain/drug-intake-shelf.js";
import { AppError } from "../errors.js";
import type {
  ActorContext,
  DrugCatalogBatchResult,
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
import type { TransactionalSqlExecutor } from "./encounter-note-repository.js";

export class LocalDrugCatalogWriter
  implements DrugCatalogWriter, DrugIntakeDraftStore
{
  constructor(
    private readonly database: DrugCatalogSqlExecutor &
      Partial<TransactionalSqlExecutor>,
    private readonly erpItemWriter?: ErpNextItemWriter,
    private readonly erpIntakeWriter?: ErpNextIntakeWriter,
    private readonly now: () => Date = () => new Date(),
    private readonly inTransaction = false,
  ) {}

  async createDrug(
    scope: ResourceScope,
    input: CreateDrugManualInput,
    actor: ActorContext,
    correlationId: string,
  ): Promise<DrugCatalogItem> {
    if (!this.erpItemWriter) {
      throw new AppError(
        503,
        "ERP_ITEM_WRITER_UNCONFIGURED",
        "ERP 商品写入与人工确认编码尚未就绪，药品资料未创建。",
        false,
      );
    }
    if (!this.database.transaction)
      throw new AppError(
        503,
        "DRUG_IMPORT_TRANSACTION_REQUIRED",
        "药品保存连接尚未就绪，请保留资料后重试。",
        false,
      );
    // Internal identity is scoped and deterministic; staff need not invent ERP codes.
    const effectiveErpCode = `DI-${createHash("sha256")
      .update(
        JSON.stringify([
          scope.tenantId,
          scope.clinicId,
          input.name,
          input.specification ?? "",
          input.manufacturer ?? "",
          input.baseStockUnit,
        ]),
      )
      .digest("hex")
      .slice(0, 24)
      .toUpperCase()}`;
    const existing = await this.database.query<{ id: string }>(
      `SELECT id FROM drug_catalog_item
       WHERE tenant_id = $1 AND clinic_id = $2 AND name = $3
         AND (($4::text IS NULL AND specification IS NULL) OR specification = $4::text)
         AND COALESCE(manufacturer,'') = COALESCE($5::text,'')`,
      [
        scope.tenantId,
        scope.clinicId,
        input.name,
        input.specification ?? null,
        input.manufacturer ?? null,
      ],
    );

    if (existing.rows.length > 0) {
      throw new AppError(
        409,
        "DUPLICATE_DRUG_ITEM",
        "该药品名称与规格已存在于当前诊所目录，不能重复创建。",
        false,
      );
    }

    const payloadHash = createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex");
    await this.database.query(
      `INSERT INTO drug_item_import_audit
      (id,tenant_id,clinic_id,erp_item_code,action,payload_hash,actor_id,actor_role,correlation_id)
      VALUES ($1,$2,$3,$4,'ITEM_IMPORT_CONFIRMED',$5,$6,$7,$8)`,
      [
        randomUUID(),
        scope.tenantId,
        scope.clinicId,
        effectiveErpCode,
        payloadHash,
        actor.id,
        actor.role ?? "CLINIC_ADMIN",
        correlationId,
      ],
    );
    await this.erpItemWriter.ensureItem(
      scope,
      effectiveErpCode,
      input.name,
      input.baseStockUnit,
      correlationId,
      input.specification,
      input.manufacturer,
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

    await this.database.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO drug_catalog_item (
        id, tenant_id, clinic_id, name, generic_name, brand_name,
        search_terms, specification, dosage_form, category, base_stock_unit,
        status, source_system, created_at, updated_at, manufacturer, inventory_source_item_code
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE', 'LOCAL_MVP', $12, $12, $13, $14)`,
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
          input.manufacturer ?? null,
          effectiveErpCode,
        ],
      );

      await tx.query(
        `INSERT INTO drug_item_import_audit
      (id,tenant_id,clinic_id,erp_item_code,catalog_item_id,action,payload_hash,actor_id,actor_role,correlation_id)
      VALUES ($1,$2,$3,$4,$5,'CATALOG_READMODEL_CREATED',$6,$7,$8,$9)`,
        [
          randomUUID(),
          scope.tenantId,
          scope.clinicId,
          effectiveErpCode,
          drugId,
          payloadHash,
          actor.id,
          actor.role ?? "CLINIC_ADMIN",
          correlationId,
        ],
      );
      if (input.shelfLocation) {
        await new LocalDrugCatalogWriter(
          tx,
          undefined,
          undefined,
          this.now,
          true,
        ).setShelfLocation(
          scope,
          drugId,
          input.shelfLocation,
          "创建药品时初始登记",
          actor,
          correlationId,
        );
      }
    });

    return {
      id: drugId,
      name: input.name,
      ...(input.genericName ? { genericName: input.genericName } : {}),
      ...(input.brandName ? { brandName: input.brandName } : {}),
      ...(input.specification ? { specification: input.specification } : {}),
      ...(input.manufacturer ? { manufacturer: input.manufacturer } : {}),
      inventoryItemCode: effectiveErpCode,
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
  ): Promise<DrugCatalogBatchResult> {
    const items: DrugCatalogItem[] = [];
    const failedRows: NonNullable<DrugCatalogBatchResult["failedRows"]> = [];
    let existingCount = 0;
    for (const [index, row] of rows.entries()) {
      if (row.status === "INVALID" || !row.name) continue;
      const effectiveErpCode = row.erpItemCode?.trim();
      try {
        const item = await this.createDrug(
          scope,
          {
            name: row.name,
            genericName: row.genericName,
            specification: row.specification,
            manufacturer: row.manufacturer,
            dosageForm: row.dosageForm,
            baseStockUnit: row.baseStockUnit,
            shelfLocation: row.shelfLocation,
            erpItemCode: effectiveErpCode,
            humanConfirmed: true,
          },
          actor,
          correlationId,
        );
        items.push(item);
      } catch (err) {
        // If duplicate in batch, skip safely
        if (err instanceof AppError && err.code === "DUPLICATE_DRUG_ITEM") {
          existingCount++;
          continue;
        }
        failedRows.push({
          rowNumber: row.rowNumber,
          code:
            err instanceof AppError ? err.code : "DRUG_IMPORT_RESULT_UNKNOWN",
          message:
            err instanceof AppError
              ? err.message
              : "创建结果待核对，请保留原清单后重试。",
        });
        if (!(err instanceof AppError) || err.statusCode >= 500) {
          failedRows.push(
            ...rows.slice(index + 1).map((remaining) => ({
              rowNumber: remaining.rowNumber,
              code: "DRUG_IMPORT_NOT_ATTEMPTED",
              message: "连接恢复后重试，该行尚未创建。",
            })),
          );
          break;
        }
      }
    }
    return { createdCount: items.length, items, existingCount, failedRows };
  }

  async getExistingShelfLocationsMap(
    scope: ResourceScope,
  ): Promise<Map<string, string>> {
    const result = await this.database.query<{
      name: string;
      specification: string;
      manufacturer: string | null;
      shelf_location: string;
    }>(
      `SELECT dci.name, dci.specification, dci.manufacturer, MIN(dsl.shelf_location) AS shelf_location
       FROM drug_shelf_location dsl
       JOIN drug_catalog_item dci
         ON dci.tenant_id = dsl.tenant_id
        AND dci.clinic_id = dsl.clinic_id
        AND dci.id = dsl.drug_catalog_item_id
       WHERE dsl.tenant_id = $1
         AND dsl.clinic_id = $2
         AND dsl.shelf_location IS NOT NULL
         AND dsl.shelf_location <> ''
         AND dci.specification IS NOT NULL
         AND dci.status = 'ACTIVE'
       GROUP BY dci.name, dci.specification, dci.manufacturer
       HAVING COUNT(*) = 1`,
      [scope.tenantId, scope.clinicId],
    );

    const map = new Map<string, string>();
    for (const row of result.rows) {
      const loc = row.shelf_location?.trim();
      if (!loc) continue;
      map.set(
        drugShelfLookupKey(row.name, row.specification, row.manufacturer),
        loc,
      );
    }
    return map;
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
    if (!this.inTransaction) {
      if (!this.database.transaction)
        throw new AppError(
          503,
          "DRUG_IMPORT_TRANSACTION_REQUIRED",
          "货位保存连接尚未就绪。",
          false,
        );
      return this.database.transaction((tx) =>
        new LocalDrugCatalogWriter(
          tx,
          undefined,
          undefined,
          this.now,
          true,
        ).setShelfLocation(
          scope,
          drugId,
          shelfLocation,
          notes,
          actor,
          correlationId,
        ),
      );
    }
    const scopedDrug = await this.database.query<{ id: string }>(
      `SELECT id FROM drug_catalog_item WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3 FOR UPDATE`,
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
    sourceSheetName?: string,
  ): Promise<IntakeDraft> {
    if (!this.inTransaction) {
      if (!this.database.transaction)
        throw new AppError(
          503,
          "DRUG_IMPORT_TRANSACTION_REQUIRED",
          "草稿保存连接尚未就绪。",
          false,
        );
      return this.database.transaction((tx) =>
        new LocalDrugCatalogWriter(
          tx,
          undefined,
          undefined,
          this.now,
          true,
        ).createDraft(
          scope,
          draftType,
          warehouseCode,
          lines,
          actor,
          correlationId,
          idempotencyKey,
          supplierName,
          sourceFileName,
          sourceFileSha256,
          sourceSheetName,
        ),
      );
    }
    await this.database.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
      [JSON.stringify([scope.tenantId, scope.clinicId, idempotencyKey])],
    );
    const existing = await this.database.query<{ id: string }>(
      "SELECT id FROM drug_intake_draft WHERE tenant_id=$1 AND clinic_id=$2 AND idempotency_key=$3 FOR UPDATE",
      [scope.tenantId, scope.clinicId, idempotencyKey],
    );
    if (existing.rows[0]) {
      const prior = await this.getDraft(scope, existing.rows[0].id);
      if (!prior)
        throw new AppError(
          409,
          "INTAKE_DRAFT_MISMATCH",
          "原清单记录正在核对，请稍后查看。",
          true,
        );
      if (
        sourceFileSha256
          ? prior.sourceFileSha256 !== sourceFileSha256 ||
            prior.sourceSheetName !== sourceSheetName
          : prior.draftType !== draftType ||
            prior.warehouseCode !== warehouseCode ||
            prior.supplierName !== supplierName ||
            !isDeepStrictEqual(prior.lines, JSON.parse(JSON.stringify(lines)))
      ) {
        throw new AppError(
          409,
          "INTAKE_DRAFT_MISMATCH",
          "相同单号已保存其他内容，请打开原草稿核对。",
          false,
        );
      }
      return { ...prior, sourceAlreadyExists: true };
    }
    const draftId = randomUUID();
    const currentTime = this.now();

    await this.database.query(
      `INSERT INTO drug_intake_draft (
        id, tenant_id, clinic_id, draft_type, status, warehouse_code,
        supplier_name, source_file_name, source_file_sha256, lines_json,
        idempotency_key, actor_id, created_at, updated_at, source_sheet_name
      ) VALUES ($1, $2, $3, $4, 'DRAFT', $5, $6, $7, $8, $9, $10, $11, $12, $12, $13)`,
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
        sourceSheetName ?? null,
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
      version: 1,
      sourceSheetName,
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
      purchase_receipt_result?: IntakeDraft["purchaseReceipt"];
      version?: number;
      source_sheet_name?: string | null;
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
      purchaseReceipt: row.purchase_receipt_result ?? undefined,
      version: row.version ?? 1,
      sourceSheetName: row.source_sheet_name ?? undefined,
      idempotencyKey: row.idempotency_key,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  async listDrafts(
    scope: ResourceScope,
    limit: number = 20,
    offset: number = 0,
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
      purchase_receipt_result?: IntakeDraft["purchaseReceipt"];
      version?: number;
      source_sheet_name?: string | null;
      idempotency_key: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT * FROM drug_intake_draft
       WHERE tenant_id = $1 AND clinic_id = $2
       ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4`,
      [scope.tenantId, scope.clinicId, limit, offset],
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
      purchaseReceipt: row.purchase_receipt_result ?? undefined,
      version: row.version ?? 1,
      sourceSheetName: row.source_sheet_name ?? undefined,
      idempotencyKey: row.idempotency_key,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    }));
  }

  async updateDraft(
    scope: ResourceScope,
    draftId: string,
    expectedVersion: number,
    lines: IntakeDraftLine[],
    actor: ActorContext,
    correlationId: string,
  ): Promise<IntakeDraft> {
    if (!this.database.transaction)
      throw new AppError(
        503,
        "DRUG_IMPORT_TRANSACTION_REQUIRED",
        "草稿编辑连接尚未就绪。",
        false,
      );
    return this.database.transaction(async (tx) => {
      const state = await tx.query<{
        status: string;
        version: number;
        purchase_receipt_result?: { status: string };
      }>(
        "SELECT status,version,purchase_receipt_result FROM drug_intake_draft WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3 FOR UPDATE",
        [scope.tenantId, scope.clinicId, draftId],
      );
      if (!state.rows[0])
        throw new AppError(404, "DRAFT_NOT_FOUND", "未找到该进货草稿。", false);
      if (state.rows[0].version !== expectedVersion)
        throw new AppError(
          409,
          "INTAKE_DRAFT_VERSION_CONFLICT",
          "草稿已被修改，请重新打开核对。",
          false,
        );
      const intent = await tx.query<{
        draft_id: string;
        last_error_code: string;
        lease_id: string | null;
        supplier_code: string;
        revision_from_json: unknown;
      }>(
        "SELECT draft_id,last_error_code,lease_id,supplier_code,revision_from_json FROM drug_purchase_receipt_intent WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3 FOR UPDATE",
        [scope.tenantId, scope.clinicId, draftId],
      );
      const reviewed =
        !!intent.rows[0] &&
        ((!intent.rows[0].last_error_code &&
          state.rows[0].purchase_receipt_result?.status ===
            "REVIEW_REQUIRED") ||
          (intent.rows[0].last_error_code === "RECEIPT_REVISION_PENDING" &&
            !!intent.rows[0].revision_from_json));
      if (
        state.rows[0].status !== "DRAFT" ||
        (intent.rows[0] &&
          (intent.rows[0].lease_id ||
            (!reviewed &&
              !isIntakeFailureBeforeReceipt(intent.rows[0].last_error_code))))
      )
        throw new AppError(
          409,
          "INTAKE_DRAFT_ALREADY_SUBMITTED",
          "此单已进入收货核对，不能直接改写；请先核对原单结果，避免重复入库。",
          false,
        );
      const transactional = new LocalDrugCatalogWriter(
        tx,
        undefined,
        undefined,
        this.now,
        true,
      );
      const before = await transactional.getDraft(scope, draftId);
      const payload = {
        before: before!.lines,
        after: lines,
        version: expectedVersion + 1,
      };
      const hash = createHash("sha256")
        .update(JSON.stringify(payload))
        .digest("hex");
      await tx.query(
        `INSERT INTO drug_intake_audit (id,tenant_id,clinic_id,draft_id,action,actor_id,actor_role,
        correlation_id,payload_hash,draft_revision_json) VALUES($1,$2,$3,$4,'DRAFT_CORRECTED',$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          scope.tenantId,
          scope.clinicId,
          draftId,
          actor.id,
          actor.role ?? "CLINIC_ADMIN",
          correlationId,
          hash,
          JSON.stringify(payload),
        ],
      );
      await tx.query(
        "UPDATE drug_intake_draft SET lines_json=$4,version=version+1,updated_at=$5,purchase_receipt_result=NULL WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3",
        [
          scope.tenantId,
          scope.clinicId,
          draftId,
          JSON.stringify(lines),
          this.now(),
        ],
      );
      if (intent.rows[0])
        await tx.query(
          `UPDATE drug_purchase_receipt_intent
        SET last_error_code=$4,revision_from_json=COALESCE(revision_from_json,$5::jsonb),updated_at=CURRENT_TIMESTAMP
        WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3`,
          [
            scope.tenantId,
            scope.clinicId,
            draftId,
            reviewed
              ? "RECEIPT_REVISION_PENDING"
              : "DRAFT_CORRECTED_BEFORE_ERP_RECEIPT",
            reviewed
              ? JSON.stringify({
                  scope,
                  supplierCode: intent.rows[0].supplier_code,
                  warehouseCode: before!.warehouseCode,
                  sourceEventId: before!.id,
                  idempotencyKey: before!.idempotencyKey,
                  correlationId,
                  lines: before!.lines.map(
                    ({
                      erpItemCode,
                      batchId,
                      expiryDate,
                      quantity,
                      uom,
                      unitPrice,
                      drugName,
                      specification,
                      manufacturer,
                    }) => ({
                      erpItemCode,
                      batchId,
                      expiryDate,
                      quantity,
                      uom,
                      unitPrice,
                      drugName,
                      specification,
                      manufacturer,
                    }),
                  ),
                })
              : null,
          ],
        );
      return (await transactional.getDraft(scope, draftId))!;
    });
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
