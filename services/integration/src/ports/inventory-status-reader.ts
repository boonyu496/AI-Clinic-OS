import type { ResourceScope } from "../domain/authorization.js";
import type { InventoryStatusSnapshot } from "../domain/inventory-status.js";

export interface InventoryStatusReader {
  findByDrugId(
    scope: ResourceScope,
    drugId: string,
  ): Promise<InventoryStatusSnapshot>;
}
