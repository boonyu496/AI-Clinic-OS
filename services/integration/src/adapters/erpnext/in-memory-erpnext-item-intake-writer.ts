import { createHash } from "node:crypto";
import type { ResourceScope } from "../../domain/authorization.js";
import type {
  ErpNextIntakePostInput,
  ErpNextIntakePostOutput,
  ErpNextIntakeWriter,
  ErpNextItemRecord,
  ErpNextItemWriter,
} from "../../ports/erpnext-item-intake-writer.js";

export class InMemoryErpNextItemWriter implements ErpNextItemWriter {
  private readonly items = new Map<string, ErpNextItemRecord>();

  async ensureItem(
    _scope: ResourceScope,
    itemCode: string,
    itemName: string,
    stockUom: string,
  ): Promise<ErpNextItemRecord> {
    const existing = this.items.get(itemCode);
    if (existing) {
      return existing;
    }
    const item: ErpNextItemRecord = {
      itemCode,
      itemName,
      stockUom,
    };
    this.items.set(itemCode, item);
    return item;
  }
}

export class InMemoryErpNextIntakeWriter implements ErpNextIntakeWriter {
  private readonly postedEntries = new Map<string, ErpNextIntakePostOutput>();

  async postMaterialReceipt(
    input: ErpNextIntakePostInput,
  ): Promise<ErpNextIntakePostOutput> {
    const key = `${input.scope.tenantId}:${input.scope.clinicId}:${input.idempotencyKey}`;
    const existing = this.postedEntries.get(key);
    if (existing) {
      return existing;
    }

    const hash = createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex")
      .slice(0, 10);
    const stockEntryId = `STE-MAT-REC-${hash.toUpperCase()}`;

    const receipt: ErpNextIntakePostOutput = {
      stockEntryId,
      docstatus: 1,
      purpose: "Material Receipt",
      postedAt: new Date().toISOString(),
    };
    this.postedEntries.set(key, receipt);
    return receipt;
  }
}
