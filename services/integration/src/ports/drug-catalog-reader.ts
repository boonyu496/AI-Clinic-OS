import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { ResourceScope } from "../domain/authorization.js";

export interface DrugCatalogSearchInput {
  scope: ResourceScope;
  query?: string;
}

export interface DrugCatalogReader {
  search(input: DrugCatalogSearchInput): Promise<DrugCatalogItem[]>;
  findById(
    scope: ResourceScope,
    drugId: string,
  ): Promise<DrugCatalogItem | undefined>;
}
