import { readFileSync, readdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "../../database/encounter-note-repository.js";
import { LocalDrugCatalogWriter } from "../../database/local-drug-catalog-writer.js";
import { PurchaseDrugIntakeStore } from "../../database/purchase-drug-intake-store.js";
import {
  ErpNextRestDrugImportWriter,
  type ErpNextRestDrugImportWriterOptions,
} from "../../adapters/erpnext/erpnext-rest-drug-import-writer.js";
import type {
  IntakeDraftLine,
  PostIntakeInput,
} from "../../domain/drug-intake-shelf.js";
import type { ErpNextPurchaseReceiptWriter } from "../../ports/erpnext-item-intake-writer.js";
import { createErpNextSiteFetch } from "../../adapters/erpnext/erpnext-rest-site-fetch.js";

const enabled =
  !!process.env.DRUG_IMPORT_DB_CONFIG && !!process.env.DRUG_IMPORT_LIVE_CONFIG;
(enabled ? describe : describe.skip)(
  "dedicated PostgreSQL drug import durability and native ERP",
  () => {
    if (!enabled) return;
    const dbConfig = JSON.parse(
      readFileSync(process.env.DRUG_IMPORT_DB_CONFIG!, "utf8"),
    ) as { databaseUrl: string };
    const url = new URL(dbConfig.databaseUrl);
    const erpConfig = JSON.parse(
      readFileSync(process.env.DRUG_IMPORT_LIVE_CONFIG!, "utf8"),
    ) as ErpNextRestDrugImportWriterOptions;
    if (
      url.hostname !== "127.0.0.1" ||
      url.port !== "15437" ||
      url.pathname !== "/clinic_drug_import_test" ||
      erpConfig.siteHost !== "import-synth.localhost" ||
      erpConfig.company !== "Grassroots Import Test" ||
      erpConfig.scope.tenantId !== "drug-import-test" ||
      erpConfig.scope.clinicId !== "small-clinic-test"
    ) {
      throw new Error(
        "Drug import durability tests require both dedicated synthetic environments",
      );
    }
    const pool = new Pool({
      connectionString: dbConfig.databaseUrl,
      connectionTimeoutMillis: 15_000,
      query_timeout: 30_000,
    });
    const database = new PostgresSqlDatabase(pool);
    const scope = erpConfig.scope;
    const actor = { id: "synthetic-clinic-admin", role: "CLINIC_ADMIN" };
    const erp = new ErpNextRestDrugImportWriter({
      ...erpConfig,
      timeoutMs: 30_000,
    });
    const drafts = new LocalDrugCatalogWriter(database, erp);
    const store = new PurchaseDrugIntakeStore(drafts, database, erp);

    beforeAll(async () => {
      await database.query(
        `CREATE TABLE IF NOT EXISTS integration_schema_migration
      (name VARCHAR(255) PRIMARY KEY,checksum CHAR(64) NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
        [],
      );
      const folder = new URL("../../../migrations/", import.meta.url);
      for (const name of readdirSync(folder)
        .filter((file) => file.endsWith(".sql"))
        .sort()) {
        const sql = readFileSync(new URL(name, folder), "utf8");
        const checksum = createHash("sha256").update(sql).digest("hex");
        const prior = await database.query<{ checksum: string }>(
          "SELECT checksum FROM integration_schema_migration WHERE name=$1",
          [name],
        );
        if (prior.rows[0]) {
          expect(prior.rows[0].checksum).toBe(checksum);
          continue;
        }
        await database.transaction(async (tx) => {
          await tx.query(sql, []);
          await tx.query(
            "INSERT INTO integration_schema_migration(name,checksum) VALUES($1,$2)",
            [name, checksum],
          );
        });
      }
    }, 300_000);
    afterAll(async () => {
      await pool.end();
    });

    it("corrects a reviewed native draft without another receipt or another stock movement", async () => {
      const { draft, input } = await draftInput();
      const preview = await store.postDraft(scope, input, actor, randomUUID());
      expect(preview.status).toBe("REVIEW_REQUIRED");
      const changedLines = draft.lines.map((line) => ({
        ...line,
        unitPrice: "12.00",
      }));
      const changed = await store.updateDraft(
        scope,
        draft.id,
        draft.version ?? 1,
        changedLines,
        actor,
        randomUUID(),
      );
      expect(changed.purchaseReceipt).toBeUndefined();
      const revisedInput = { ...input, lines: changedLines };
      const revised = await store.postDraft(
        scope,
        revisedInput,
        actor,
        randomUUID(),
      );
      expect(revised).toMatchObject({
        status: "REVIEW_REQUIRED",
        purchaseReceiptId: preview.purchaseReceiptId,
        totalAmount: "120",
      });
      const posted = await store.postDraft(
        scope,
        { ...revisedInput, approvedTotal: revised.totalAmount },
        actor,
        randomUUID(),
      );
      expect(posted).toMatchObject({
        status: "POSTED",
        purchaseReceiptId: preview.purchaseReceiptId,
        totalAmount: "120",
      });
      await expect(
        store.updateDraft(
          scope,
          draft.id,
          changed.version ?? 2,
          changedLines,
          actor,
          randomUUID(),
        ),
      ).rejects.toMatchObject({ code: "INTAKE_DRAFT_ALREADY_SUBMITTED" });
    }, 60_000);

    it("recovers the original revised receipt after a successful update and failed readback", async () => {
      const { draft, input } = await draftInput();
      const preview = await store.postDraft(scope, input, actor, randomUUID());
      const lines = draft.lines.map((line) => ({
        ...line,
        quantity: "12",
        unitPrice: "12.00",
      }));
      await store.updateDraft(
        scope,
        draft.id,
        draft.version ?? 1,
        lines,
        actor,
        randomUUID(),
      );
      let updateSucceeded = false;
      const siteFetch = createErpNextSiteFetch();
      const interrupted = new ErpNextRestDrugImportWriter({
        ...erpConfig,
        timeoutMs: 30_000,
        fetchImpl: async (url, init) => {
          if (updateSucceeded && init?.method === "GET")
            throw new Error(
              "Controlled read outage after native draft revision",
            );
          const response = await siteFetch(url, init);
          if (init?.method === "PUT" && response.ok) updateSucceeded = true;
          return response;
        },
      });
      const interruptedStore = new PurchaseDrugIntakeStore(
        drafts,
        database,
        interrupted,
      );
      await expect(
        interruptedStore.postDraft(
          scope,
          { ...input, lines },
          actor,
          randomUUID(),
        ),
      ).rejects.toThrow();
      expect(updateSucceeded).toBe(true);
      expect((await drafts.getDraft(scope, draft.id))?.status).toBe("DRAFT");
      await expect(
        store.updateDraft(scope, draft.id, 2, lines, actor, randomUUID()),
      ).rejects.toMatchObject({ code: "INTAKE_DRAFT_ALREADY_SUBMITTED" });
      const recovered = await store.postDraft(
        scope,
        { ...input, lines },
        actor,
        randomUUID(),
      );
      expect(recovered).toMatchObject({
        status: "REVIEW_REQUIRED",
        purchaseReceiptId: preview.purchaseReceiptId,
        totalAmount: "144",
      });
      const posted = await store.postDraft(
        scope,
        { ...input, lines, approvedTotal: recovered.totalAmount },
        actor,
        randomUUID(),
      );
      expect(posted).toMatchObject({
        status: "POSTED",
        purchaseReceiptId: preview.purchaseReceiptId,
        totalAmount: "144",
      });
      const replay = await store.postDraft(
        scope,
        { ...input, lines, approvedTotal: recovered.totalAmount },
        actor,
        randomUUID(),
      );
      expect(replay).toEqual(posted);
    }, 120_000);

    async function draftInput() {
      const operation = randomUUID();
      const created = await drafts.createDrug(
        scope,
        {
          name: `合成建档-${operation.slice(0, 8)}`,
          specification: "10mg*10片",
          manufacturer: "合成药厂",
          baseStockUnit: "盒",
          humanConfirmed: true,
        },
        actor,
        operation,
      );
      const source = await database.query<{
        inventory_source_item_code: string;
      }>(
        "SELECT inventory_source_item_code FROM drug_catalog_item WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3",
        [scope.tenantId, scope.clinicId, created.id],
      );
      const line: IntakeDraftLine = {
        id: randomUUID(),
        rowNumber: 1,
        catalogItemId: null,
        drugName: created.name,
        erpItemCode: source.rows[0]!.inventory_source_item_code,
        batchId: `LOT-${operation.slice(0, 8)}`,
        expiryDate: "2028-12-31",
        quantity: "10",
        uom: "盒",
        unitPrice: "15.50",
        shelfLocation: null,
        confidence: 1,
        matchStatus: "MATCHED",
        errors: [],
      };
      const choices = await erp.getImportOptions(scope);
      const draft = await drafts.createDraft(
        scope,
        "MANUAL",
        choices.warehouseCode,
        [line],
        actor,
        operation,
        `draft-${operation}`,
      );
      const input: PostIntakeInput = {
        draftId: draft.id,
        idempotencyKey: draft.idempotencyKey,
        warehouseCode: draft.warehouseCode,
        supplierCode: choices.suppliers[0]!.code,
        lines: [line],
        humanConfirmed: true,
      };
      return { draft, input, operation };
    }

    it("persists native receipt, audit, evidence and supplier across replay/reload", async () => {
      const { draft, input, operation } = await draftInput();
      const preview = await store.postDraft(scope, input, actor, operation);
      expect(preview).toMatchObject({
        status: "REVIEW_REQUIRED",
        totalAmount: "155",
        supplierCode: input.supplierCode,
      });
      expect(
        (await drafts.getDraft(scope, draft.id))?.purchaseReceipt,
      ).toMatchObject(preview);
      await expect(
        store.postDraft(
          scope,
          { ...input, supplierCode: "different-supplier" },
          actor,
          operation,
        ),
      ).rejects.toMatchObject({ code: "INTAKE_DRAFT_MISMATCH" });
      const posted = await store.postDraft(
        scope,
        { ...input, approvedTotal: preview.totalAmount },
        actor,
        operation,
      );
      expect(posted.status).toBe("POSTED");
      if (posted.status !== "POSTED")
        throw new Error("Native ledger verification is missing");
      expect(posted.stockLedgerEntryIds).toHaveLength(1);
      expect(
        (await drafts.getDraft(scope, draft.id))?.purchaseReceipt,
      ).toMatchObject(posted);
      expect(
        await drafts.getDraft({ ...scope, clinicId: "other-clinic" }, draft.id),
      ).toBeUndefined();
      const replay = await store.postDraft(
        scope,
        { ...input, approvedTotal: posted.totalAmount },
        actor,
        operation,
      );
      expect(replay).toMatchObject({
        status: "POSTED",
        purchaseReceiptId: posted.purchaseReceiptId,
        stockLedgerEntryIds: posted.stockLedgerEntryIds,
      });
      const catalogId = (
        await database.query<{ id: string }>(
          "SELECT id FROM drug_catalog_item WHERE tenant_id=$1 AND clinic_id=$2 AND inventory_source_item_code=$3",
          [scope.tenantId, scope.clinicId, input.lines[0]!.erpItemCode],
        )
      ).rows[0]!.id;
      await expect(
        database.query(
          `INSERT INTO drug_shelf_location(tenant_id,clinic_id,drug_catalog_item_id,shelf_location,updated_by)
        VALUES($1,$2,$3,'wrong-scope','synthetic')`,
          [scope.tenantId, "other-clinic", catalogId],
        ),
      ).rejects.toThrow("drug_shelf_scoped_catalog_fk");
      const audit = await database.query<{ count: string }>(
        "SELECT count(*) FROM drug_intake_audit WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3 AND action='PURCHASE_RECEIPT_LEDGER_VERIFIED'",
        [scope.tenantId, scope.clinicId, draft.id],
      );
      expect(Number(audit.rows[0]!.count)).toBeGreaterThanOrEqual(1);
      await expect(
        database.query(
          "UPDATE drug_intake_audit SET action='changed' WHERE draft_id=$1",
          [draft.id],
        ),
      ).rejects.toThrow("append-only");
    }, 180_000);
    it("registers a new supplier through native ERP, safely reuses it, and protects its audit", async () => {
      const correlation = randomUUID();
      const name = `合成供货公司-${correlation.slice(0, 8)}`;
      const supplier = await store.registerSupplier(
        scope,
        name,
        actor,
        correlation,
      );
      expect(supplier.name).toBe(name);
      expect(
        await store.registerSupplier(scope, name, actor, correlation),
      ).toEqual(supplier);
      expect((await erp.getImportOptions(scope)).suppliers).toContainEqual(
        supplier,
      );
      await expect(
        store.registerSupplier(
          { ...scope, clinicId: "other-clinic" },
          name,
          actor,
          correlation,
        ),
      ).rejects.toMatchObject({ code: "ERP_IMPORT_SCOPE_MISMATCH" });
      await expect(
        database.query(
          "DELETE FROM drug_supplier_import_audit WHERE supplier_code=$1",
          [supplier.code],
        ),
      ).rejects.toThrow("append-only");
    }, 120_000);

    it("retains incomplete drafts, resumes edits with versions, and reuses a duplicate source operation", async () => {
      const operation = randomUUID();
      const line: IntakeDraftLine = {
        id: randomUUID(),
        rowNumber: 3,
        rawText: "合成未核对来源",
        catalogItemId: null,
        drugName: "未核对药品",
        erpItemCode: "",
        batchId: "",
        expiryDate: "",
        quantity: "",
        uom: "盒",
        unitPrice: "",
        shelfLocation: null,
        confidence: 0.2,
        matchStatus: "UNRESOLVED",
        errors: ["待核对"],
      };
      const created = await drafts.createDraft(
        scope,
        "OCR_IMAGE",
        erpConfig.warehouseCode,
        [line],
        actor,
        operation,
        `source-${operation}`,
        undefined,
        "synthetic.png",
        "a".repeat(64),
      );
      expect(created.status).toBe("DRAFT");
      const reused = await drafts.createDraft(
        scope,
        "OCR_IMAGE",
        erpConfig.warehouseCode,
        [line],
        actor,
        operation,
        created.idempotencyKey,
      );
      expect(reused).toMatchObject({
        id: created.id,
        sourceAlreadyExists: true,
      });
      const changed = await drafts.updateDraft(
        scope,
        created.id,
        1,
        [{ ...line, batchId: "CONFIRMED-LOT" }],
        actor,
        operation,
      );
      expect(changed).toMatchObject({
        version: 2,
        lines: [{ batchId: "CONFIRMED-LOT" }],
      });
      await expect(
        drafts.updateDraft(scope, created.id, 1, [line], actor, operation),
      ).rejects.toMatchObject({ code: "INTAKE_DRAFT_VERSION_CONFLICT" });
      await expect(
        store.postDraft(
          scope,
          {
            draftId: created.id,
            idempotencyKey: created.idempotencyKey,
            warehouseCode: created.warehouseCode,
            supplierCode: "Synthetic Medicine Supplier",
            lines: [line],
            humanConfirmed: true,
          },
          actor,
          operation,
        ),
      ).rejects.toThrow();
      const intents = await database.query<{ count: string }>(
        "SELECT count(*) FROM drug_purchase_receipt_intent WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3",
        [scope.tenantId, scope.clinicId, created.id],
      );
      expect(intents.rows[0]!.count).toBe("0");
      const audit = await database.query<{
        draft_revision_json: {
          before: IntakeDraftLine[];
          after: IntakeDraftLine[];
        };
      }>(
        "SELECT draft_revision_json FROM drug_intake_audit WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3 AND action='DRAFT_CORRECTED'",
        [scope.tenantId, scope.clinicId, created.id],
      );
      expect(audit.rows[0]!.draft_revision_json.before[0]!.batchId).toBe("");
      expect(audit.rows[0]!.draft_revision_json.after[0]!.batchId).toBe(
        "CONFIRMED-LOT",
      );
    }, 60_000);

    it("corrects a rejected unit before any receipt exists and retains the original audit", async () => {
      const { draft, input, operation } = await draftInput();
      const corrected = await drafts.updateDraft(
        scope,
        draft.id,
        1,
        [{ ...draft.lines[0]!, uom: "箱" }],
        actor,
        operation,
      );
      await expect(
        store.postDraft(
          scope,
          { ...input, lines: corrected.lines },
          actor,
          operation,
        ),
      ).rejects.toMatchObject({ code: "ERP_IMPORT_UNIT_CONVERSION_REQUIRED" });
      const fixed = await drafts.updateDraft(
        scope,
        draft.id,
        2,
        [{ ...corrected.lines[0]!, uom: "盒", shelfLocation: "合成柜-1层" }],
        actor,
        operation,
      );
      const preview = await store.postDraft(
        scope,
        { ...input, lines: fixed.lines },
        actor,
        operation,
      );
      const posted = await store.postDraft(
        scope,
        { ...input, lines: fixed.lines, approvedTotal: preview.totalAmount },
        actor,
        operation,
      );
      expect(posted.status).toBe("POSTED");
      const shelf = await drafts.getShelfLocation(
        scope,
        (
          await database.query<{ id: string }>(
            "SELECT id FROM drug_catalog_item WHERE tenant_id=$1 AND clinic_id=$2 AND inventory_source_item_code=$3",
            [scope.tenantId, scope.clinicId, fixed.lines[0]!.erpItemCode],
          )
        ).rows[0]!.id,
      );
      expect(shelf.shelfLocation).toBe("合成柜-1层");
      await expect(
        drafts.updateDraft(
          scope,
          draft.id,
          3,
          corrected.lines,
          actor,
          operation,
        ),
      ).rejects.toMatchObject({ code: "INTAKE_DRAFT_ALREADY_SUBMITTED" });
    }, 120_000);

    it("rolls back a failed final audit and reconciles the already-posted native receipt", async () => {
      const { draft, input, operation } = await draftInput();
      const preview = await store.postDraft(scope, input, actor, operation);
      const failureDatabase: TransactionalSqlExecutor = {
        query: database.query.bind(database),
        transaction: (work) =>
          database.transaction((tx) =>
            work({
              query: async (sql, values) => {
                if (
                  sql.includes("INSERT INTO drug_intake_audit") &&
                  values.includes("PURCHASE_RECEIPT_LEDGER_VERIFIED")
                )
                  throw new Error(
                    "Controlled audit outage after native stock posting",
                  );
                return tx.query(sql, values);
              },
            }),
          ),
      };
      const failed = new PurchaseDrugIntakeStore(drafts, failureDatabase, erp);
      await expect(
        failed.postDraft(
          scope,
          { ...input, approvedTotal: preview.totalAmount },
          actor,
          operation,
        ),
      ).rejects.toThrow("Controlled audit outage");
      expect((await drafts.getDraft(scope, draft.id))?.status).toBe("DRAFT");
      await expect(
        drafts.updateDraft(scope, draft.id, 1, input.lines, actor, operation),
      ).rejects.toMatchObject({ code: "INTAKE_DRAFT_ALREADY_SUBMITTED" });
      // Simulate the documented two-minute lease expiry without waiting or changing production timing.
      await database.query(
        "UPDATE drug_purchase_receipt_intent SET lease_until=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3",
        [scope.tenantId, scope.clinicId, draft.id],
      );
      const recovered = await store.postDraft(
        scope,
        { ...input, approvedTotal: preview.totalAmount },
        actor,
        operation,
      );
      expect(recovered).toMatchObject({
        status: "POSTED",
        purchaseReceiptId: preview.purchaseReceiptId,
      });
    }, 180_000);

    it("allows one concurrent operation and retains its identity after an unknown result", async () => {
      const { draft, input, operation } = await draftInput();
      let entered!: () => void;
      const waiting = new Promise<void>((resolve) => {
        entered = resolve;
      });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const controlled: ErpNextPurchaseReceiptWriter = {
        getImportOptions: erp.getImportOptions.bind(erp),
        postPurchaseReceipt: async () => {
          entered();
          await gate;
          return { outcome: "UNKNOWN" };
        },
      };
      const pendingStore = new PurchaseDrugIntakeStore(
        drafts,
        database,
        controlled,
      );
      const first = pendingStore.postDraft(scope, input, actor, operation);
      const firstResult = expect(first).rejects.toMatchObject({
        code: "INTAKE_RESULT_UNKNOWN",
      });
      await waiting;
      await expect(
        pendingStore.postDraft(scope, input, actor, operation),
      ).rejects.toMatchObject({ code: "INTAKE_POST_IN_PROGRESS" });
      release();
      await firstResult;
      const intent = await database.query<{
        lease_id: string | null;
        last_error_code: string;
      }>(
        "SELECT lease_id,last_error_code FROM drug_purchase_receipt_intent WHERE tenant_id=$1 AND clinic_id=$2 AND draft_id=$3",
        [scope.tenantId, scope.clinicId, draft.id],
      );
      expect(intent.rows[0]).toMatchObject({
        lease_id: null,
        last_error_code: "INTAKE_RESULT_UNKNOWN",
      });
      expect((await drafts.getDraft(scope, draft.id))?.status).toBe("DRAFT");
    }, 120_000);
  },
);
