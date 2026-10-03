import { erpBatchInventorySnapshotSchema } from "../../domain/inventory-batch-read-model.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
  type ErpNextInventoryReadInput,
} from "../../ports/erpnext-inventory-reader.js";

export interface ErpNextInventoryTransport {
  readBatchInventory(input: ErpNextInventoryReadInput): Promise<unknown>;
}

export class ValidatedErpNextInventoryReader implements ErpNextInventoryReader {
  constructor(private readonly transport: ErpNextInventoryTransport) {}

  async readBatchInventory(input: ErpNextInventoryReadInput) {
    try {
      const response = await this.transport.readBatchInventory(input);
      const parsed = erpBatchInventorySnapshotSchema.safeParse(response);
      if (
        !parsed.success ||
        parsed.data.tenantId !== input.scope.tenantId ||
        parsed.data.clinicId !== input.scope.clinicId ||
        parsed.data.erpItemCode !== input.erpItemCode
      ) {
        throw new ErpNextInventoryReadError(
          "ERPNEXT_INVENTORY_INVALID_RESPONSE",
          false,
        );
      }
      return parsed.data;
    } catch (error) {
      if (error instanceof ErpNextInventoryReadError) throw error;
      throw new ErpNextInventoryReadError(
        "ERPNEXT_INVENTORY_UNAVAILABLE",
        true,
      );
    }
  }
}
