import type {
  ErpItemPriceSnapshot,
  ServiceItemSearch,
} from "../domain/billing.js";
import type { RequestContext } from "../domain/patient.js";

export interface ErpNextPriceReader {
  searchPrices(
    context: RequestContext,
    search: ServiceItemSearch,
  ): Promise<ErpItemPriceSnapshot[]>;
  getPrice(
    context: RequestContext,
    serviceItemId: string,
  ): Promise<ErpItemPriceSnapshot | undefined>;
}
