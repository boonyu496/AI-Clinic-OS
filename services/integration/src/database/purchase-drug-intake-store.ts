import { createHash, randomUUID } from "node:crypto";
import type { ResourceScope } from "../domain/authorization.js";
import type { PostIntakeInput } from "../domain/drug-intake-shelf.js";
import { postIntakeSchema } from "../domain/drug-intake-shelf.js";
import { AppError } from "../errors.js";
import type {
  ActorContext,
  DrugIntakeDraftStore,
  PurchaseIntakeReceipt,
} from "../ports/drug-catalog-writer.js";
import type {
  ErpNextPurchaseReceiptWriter,
  ErpPurchaseReceiptInput,
} from "../ports/erpnext-item-intake-writer.js";
import type {
  TransactionalSqlExecutor,
  SqlExecutor,
} from "./encounter-note-repository.js";
import { LocalDrugCatalogWriter } from "./local-drug-catalog-writer.js";

/** Persist the confirmation intent before ERP writes and commit evidence with audit atomically. */
export class PurchaseDrugIntakeStore implements DrugIntakeDraftStore {
  constructor(
    private readonly drafts: DrugIntakeDraftStore,
    private readonly database: TransactionalSqlExecutor,
    private readonly writer: ErpNextPurchaseReceiptWriter,
    private readonly now: () => Date = () => new Date(),
  ) {}
  createDraft: DrugIntakeDraftStore["createDraft"] = (...args) =>
    this.drafts.createDraft(...args);
  getDraft: DrugIntakeDraftStore["getDraft"] = (...args) =>
    this.drafts.getDraft(...args);
  listDrafts: DrugIntakeDraftStore["listDrafts"] = (...args) =>
    this.drafts.listDrafts(...args);
  updateDraft: NonNullable<DrugIntakeDraftStore["updateDraft"]> = (...args) => {
    if (!this.drafts.updateDraft)
      throw new AppError(
        503,
        "INTAKE_DRAFT_EDIT_UNAVAILABLE",
        "草稿编辑暂时不可用。",
        false,
      );
    return this.drafts.updateDraft(...args);
  };
  async registerSupplier(
    scope: ResourceScope,
    name: string,
    actor: ActorContext,
    correlationId: string,
  ): Promise<{ code: string; name: string }> {
    if (!this.writer.ensureSupplier)
      throw new AppError(
        503,
        "SUPPLIER_REGISTRATION_UNAVAILABLE",
        "供货公司登记暂时不可用，请保留进货草稿。",
        false,
      );
    const payloadHash = createHash("sha256")
      .update(JSON.stringify({ scope, name }))
      .digest("hex");
    const audit = async (action: string, code: string | null) =>
      this.database.query(
        `INSERT INTO drug_supplier_import_audit
      (id,tenant_id,clinic_id,supplier_code,action,payload_hash,actor_id,actor_role,correlation_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          scope.tenantId,
          scope.clinicId,
          code,
          action,
          payloadHash,
          actor.id,
          actor.role ?? "CLINIC_ADMIN",
          correlationId,
        ],
      );
    await audit("SUPPLIER_REGISTRATION_CONFIRMED", null);
    const supplier = await this.writer.ensureSupplier(scope, name);
    await audit("SUPPLIER_REGISTRATION_VERIFIED", supplier.code);
    return supplier;
  }

  async postDraft(
    scope: ResourceScope,
    input: PostIntakeInput,
    actor: ActorContext,
    correlationId: string,
  ): Promise<PurchaseIntakeReceipt> {
    postIntakeSchema.parse(input);
    if (!input.supplierCode)
      throw new AppError(
        400,
        "INTAKE_SUPPLIER_REQUIRED",
        "请选择供货公司。",
        false,
      );
    const draft = await this.drafts.getDraft(scope, input.draftId);
    if (!draft)
      throw new AppError(404, "DRAFT_NOT_FOUND", "未找到该进货草稿。");
    if (
      draft.status === "CANCELLED" ||
      input.warehouseCode !== draft.warehouseCode ||
      input.idempotencyKey !== draft.idempotencyKey ||
      input.lines.length !== draft.lines.length ||
      !draft.lines.every((line, i) => {
        const sent = input.lines[i];
        return (
          sent &&
          [
            "drugName",
            "erpItemCode",
            "batchId",
            "expiryDate",
            "quantity",
            "uom",
            "unitPrice",
          ].every(
            (key) =>
              line[key as keyof typeof line] === sent[key as keyof typeof sent],
          ) &&
          line.shelfLocation === (sent.shelfLocation ?? null)
        );
      })
    )
      throw new AppError(
        409,
        "INTAKE_DRAFT_MISMATCH",
        "内容与保存的草稿不一致，请重新核对。",
        false,
      );
    // A legacy POSTED flag is not proof of a purchase receipt. Never post it again automatically.
    if (draft.status === "POSTED") {
      const saved = await this.database.query<{
        purchase_receipt_result: PurchaseIntakeReceipt | null;
      }>(
        "SELECT purchase_receipt_result FROM drug_intake_draft WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3",
        [scope.tenantId, scope.clinicId, draft.id],
      );
      if (!saved.rows[0]?.purchase_receipt_result)
        throw new AppError(
          409,
          "INTAKE_LEGACY_RECEIPT_REQUIRES_RECONCILIATION",
          "历史入库记录需要管理员核对库存单据，请勿重复入库。",
          false,
        );
    }
    const erpInput: ErpPurchaseReceiptInput = {
      scope,
      supplierCode: input.supplierCode,
      warehouseCode: input.warehouseCode,
      sourceEventId: draft.id,
      idempotencyKey: input.idempotencyKey,
      correlationId,
      ...(input.approvedTotal === undefined
        ? {}
        : { approvedTotal: input.approvedTotal }),
      lines: input.lines.map(
        (
          {
            erpItemCode,
            batchId,
            expiryDate,
            quantity,
            uom,
            unitPrice,
            drugName,
          },
          index,
        ) => ({
          erpItemCode,
          batchId,
          expiryDate,
          quantity,
          uom,
          unitPrice,
          drugName,
          ...(draft.lines[index]?.specification
            ? { specification: draft.lines[index]!.specification }
            : {}),
          ...(draft.lines[index]?.manufacturer
            ? { manufacturer: draft.lines[index]!.manufacturer }
            : {}),
        }),
      ),
    };
    const payloadHash = createHash("sha256")
      .update(
        JSON.stringify({
          supplierCode: erpInput.supplierCode,
          warehouseCode: erpInput.warehouseCode,
          lines: erpInput.lines,
        }),
      )
      .digest("hex");
    const leaseId = randomUUID();
    await this.database.transaction(async (tx) => {
      const current = await tx.query<{ version: number }>(
        "SELECT version FROM drug_intake_draft WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3 FOR UPDATE",
        [scope.tenantId, scope.clinicId, draft.id],
      );
      if (current.rows[0]?.version !== (draft.version ?? 1))
        throw new AppError(
          409,
          "INTAKE_DRAFT_MISMATCH",
          "草稿已由其他工作人员修改，请重新打开核对。",
          false,
        );
      await tx.query(
        `INSERT INTO drug_purchase_receipt_intent (tenant_id,clinic_id,draft_id,payload_hash,supplier_code)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,clinic_id,draft_id) DO NOTHING`,
        [
          scope.tenantId,
          scope.clinicId,
          draft.id,
          payloadHash,
          input.supplierCode,
        ],
      );
      const stored = await tx.query<{
        payload_hash: string;
        last_error_code: string;
        lease_id: string | null;
        revision_from_json: ErpPurchaseReceiptInput | null;
      }>(
        "SELECT payload_hash,last_error_code,lease_id,revision_from_json FROM drug_purchase_receipt_intent WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3 FOR UPDATE",
        [scope.tenantId, scope.clinicId, draft.id],
      );
      if (stored.rows[0]?.revision_from_json)
        erpInput.revisionFrom = stored.rows[0].revision_from_json;
      const corrected =
        (stored.rows[0]?.last_error_code ===
          "DRAFT_CORRECTED_BEFORE_ERP_RECEIPT" &&
          !stored.rows[0]?.lease_id) ||
        (stored.rows[0]?.last_error_code === "RECEIPT_REVISION_PENDING" &&
          !stored.rows[0]?.lease_id);
      if (stored.rows[0]?.payload_hash !== payloadHash && !corrected)
        throw new AppError(
          409,
          "INTAKE_DRAFT_MISMATCH",
          "该草稿已核对过其他供货公司或内容，请使用原资料重试。",
          false,
        );
      const claim = await tx.query<{ draft_id: string }>(
        `UPDATE drug_purchase_receipt_intent
        SET lease_id=$4,lease_until=CURRENT_TIMESTAMP+INTERVAL '2 minutes',updated_at=CURRENT_TIMESTAMP
        WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3
        AND (lease_until IS NULL OR lease_until<CURRENT_TIMESTAMP) RETURNING draft_id`,
        [scope.tenantId, scope.clinicId, draft.id, leaseId],
      );
      if (!claim.rows[0])
        throw new AppError(
          409,
          "INTAKE_POST_IN_PROGRESS",
          "正在核对入库结果，请稍后查看原单。",
          true,
        );
      if (corrected)
        await tx.query(
          `UPDATE drug_purchase_receipt_intent SET payload_hash=$4,supplier_code=$5,last_error_code=NULL
        WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3 AND lease_id=$6`,
          [
            scope.tenantId,
            scope.clinicId,
            draft.id,
            payloadHash,
            input.supplierCode,
            leaseId,
          ],
        );
      await this.audit(
        tx,
        scope,
        draft.id,
        actor,
        correlationId,
        payloadHash,
        input.approvedTotal === undefined
          ? "PURCHASE_RECEIPT_PREVIEW_REQUESTED"
          : "PURCHASE_RECEIPT_SUBMIT_REQUESTED",
      );
    });
    let result;
    try {
      result = await this.writer.postPurchaseReceipt(erpInput);
      if (result.outcome === "UNKNOWN")
        throw new AppError(
          503,
          "INTAKE_RESULT_UNKNOWN",
          "库存系统尚未完成结果核对，请保留原单稍后重试，勿重新创建。",
          true,
        );
    } catch (error) {
      // Retain the durable operation even when the external outcome is uncertain.
      await this.database.query(
        `UPDATE drug_purchase_receipt_intent SET lease_id=NULL,lease_until=NULL,last_error_code=$5
        WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3 AND lease_id=$4`,
        [
          scope.tenantId,
          scope.clinicId,
          draft.id,
          leaseId,
          error instanceof AppError ? error.code : "ERP_IMPORT_UNAVAILABLE",
        ],
      );
      throw error;
    }
    const receipt: PurchaseIntakeReceipt =
      result.outcome === "POSTED"
        ? {
            draftId: draft.id,
            status: "POSTED",
            purchaseReceiptId: result.purchaseReceiptId,
            totalAmount: result.totalAmount,
            currency: result.currency,
            supplierCode: input.supplierCode,
            stockLedgerEntryIds: result.stockLedgerEntryIds,
            verificationHash: result.verificationHash,
            postedAt:
              draft.purchaseReceipt?.status === "POSTED"
                ? (draft.purchaseReceipt.postedAt ?? result.verifiedAt)
                : result.verifiedAt,
          }
        : {
            draftId: draft.id,
            status: "REVIEW_REQUIRED",
            purchaseReceiptId: result.purchaseReceiptId,
            totalAmount: result.totalAmount,
            currency: result.currency,
            supplierCode: input.supplierCode,
          };
    await this.database.transaction(async (tx) => {
      const claim = await tx.query<{ draft_id: string }>(
        `UPDATE drug_purchase_receipt_intent
        SET lease_id=NULL,lease_until=NULL,last_error_code=NULL,revision_from_json=NULL,updated_at=CURRENT_TIMESTAMP
        WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3 AND lease_id=$4 RETURNING draft_id`,
        [scope.tenantId, scope.clinicId, draft.id, leaseId],
      );
      if (!claim.rows[0])
        throw new AppError(
          409,
          "INTAKE_POST_IN_PROGRESS",
          "原单正在核对，请稍后查看。",
          true,
        );
      await this.audit(
        tx,
        scope,
        draft.id,
        actor,
        correlationId,
        payloadHash,
        receipt.status === "POSTED"
          ? "PURCHASE_RECEIPT_LEDGER_VERIFIED"
          : "PURCHASE_RECEIPT_AMOUNT_REVIEW",
        receipt.purchaseReceiptId,
      );
      if (receipt.status === "POSTED" && draft.status !== "POSTED") {
        for (const line of input.lines) {
          if (!line.shelfLocation) continue;
          // An explicit inventory source identity, never a name-based clinical mapping.
          const source = await tx.query<{ id: string }>(
            `SELECT id FROM drug_catalog_item
            WHERE tenant_id=$1 AND clinic_id=$2 AND inventory_source_item_code=$3 AND status='ACTIVE'`,
            [scope.tenantId, scope.clinicId, line.erpItemCode],
          );
          if (source.rows[0])
            await new LocalDrugCatalogWriter(
              tx,
              undefined,
              undefined,
              this.now,
              true,
            ).setShelfLocation(
              scope,
              source.rows[0].id,
              line.shelfLocation,
              "收货时人工登记",
              actor,
              correlationId,
            );
        }
      }
      await tx.query(
        `UPDATE drug_intake_draft SET status=$4,purchase_receipt_result=$5,updated_at=$6
        WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3`,
        [
          scope.tenantId,
          scope.clinicId,
          draft.id,
          receipt.status === "POSTED" ? "POSTED" : "DRAFT",
          JSON.stringify(receipt),
          this.now(),
        ],
      );
    });
    return receipt;
  }
  private async audit(
    tx: SqlExecutor,
    scope: ResourceScope,
    draftId: string,
    actor: ActorContext,
    correlationId: string,
    payloadHash: string,
    action: string,
    receiptId?: string,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO drug_intake_audit (id,tenant_id,clinic_id,draft_id,action,actor_id,actor_role,
      correlation_id,erp_purchase_receipt_id,payload_hash,recorded_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        randomUUID(),
        scope.tenantId,
        scope.clinicId,
        draftId,
        action,
        actor.id,
        actor.role ?? "CLINIC_ADMIN",
        correlationId,
        receiptId ?? null,
        payloadHash,
        this.now(),
      ],
    );
  }
}
