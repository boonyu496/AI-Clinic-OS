import { randomUUID } from "node:crypto";
import {
  addDecimalStrings,
  compareDecimalStrings,
  subtractDecimalStrings,
} from "../../domain/inventory-batch-read-model.js";
import type {
  ErpNextInventoryWriter,
  ErpStockMovementInput,
  ErpStockMovementQueryInput,
  ErpStockMovementReceipt,
} from "../../ports/erpnext-inventory-writer.js";

export type InMemoryErpWriterMode =
  "succeed" | "timeout-after-success" | "timeout-unknown" | "reject-negative";

function balanceKey(itemCode: string, batchId: string): string {
  return `${itemCode}:${batchId}`;
}

export class InMemoryErpNextInventoryWriter implements ErpNextInventoryWriter {
  readonly documents = new Map<string, ErpStockMovementReceipt>();
  readonly balances = new Map<string, string>();
  postCalls = 0;
  queryCalls = 0;

  constructor(
    readonly mode: InMemoryErpWriterMode = "succeed",
    initialBalances: ReadonlyArray<{
      erpItemCode: string;
      batchId: string;
      quantity: string;
    }> = [
      { erpItemCode: "SYNTH-DRUG-A", batchId: "batch-safe", quantity: "30" },
    ],
  ) {
    for (const row of initialBalances) {
      this.balances.set(balanceKey(row.erpItemCode, row.batchId), row.quantity);
    }
  }

  private documentKey(input: {
    scope: { tenantId: string; clinicId: string };
    idempotencyKey: string;
  }): string {
    return `${input.scope.tenantId}:${input.scope.clinicId}:${input.idempotencyKey}`;
  }

  async postMovement(
    input: ErpStockMovementInput,
  ): Promise<ErpStockMovementReceipt> {
    this.postCalls += 1;
    const key = this.documentKey(input);
    const existing = this.documents.get(key);
    if (existing) return existing;
    if (this.mode === "timeout-unknown") {
      return { outcome: "UNKNOWN" };
    }
    const applied = this.apply(input);
    if (applied.outcome === "REJECTED") return applied;
    this.documents.set(key, applied);
    if (this.mode === "timeout-after-success") {
      return { outcome: "UNKNOWN" };
    }
    return applied;
  }

  async queryMovement(
    input: ErpStockMovementQueryInput,
  ): Promise<ErpStockMovementReceipt | undefined> {
    this.queryCalls += 1;
    return this.documents.get(this.documentKey(input));
  }

  private apply(input: ErpStockMovementInput): ErpStockMovementReceipt {
    const next = new Map(this.balances);
    for (const line of input.lines) {
      const key = balanceKey(line.erpItemCode, line.batchId);
      const current = next.get(key) ?? "0";
      try {
        const updated =
          input.operation === "DEDUCT"
            ? subtractDecimalStrings(current, line.baseQuantity)
            : addDecimalStrings(current, line.baseQuantity);
        if (
          input.operation === "DEDUCT" &&
          compareDecimalStrings(current, line.baseQuantity) < 0
        ) {
          return {
            outcome: "REJECTED",
            rejectionCode: "NEGATIVE_STOCK_FORBIDDEN",
          };
        }
        next.set(key, updated);
      } catch {
        return {
          outcome: "REJECTED",
          rejectionCode: "NEGATIVE_STOCK_FORBIDDEN",
        };
      }
    }
    if (this.mode === "reject-negative") {
      return {
        outcome: "REJECTED",
        rejectionCode: "NEGATIVE_STOCK_FORBIDDEN",
      };
    }
    this.balances.clear();
    for (const [key, value] of next) this.balances.set(key, value);
    return {
      outcome: "POSTED",
      erpDocumentId: `erp-stock-${randomUUID()}`,
    };
  }
}
