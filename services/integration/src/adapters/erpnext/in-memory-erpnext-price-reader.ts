import type { ErpItemPriceSnapshot } from "../../domain/billing.js";
import type { RequestContext } from "../../domain/patient.js";
import type { ErpNextPriceReader } from "../../ports/erpnext-price-reader.js";

export const syntheticTestItemPrices: ErpItemPriceSnapshot[] = [
  {
    serviceItemId: "consultation",
    erpItemCode: "ITEM-CONSULT",
    code: "CONSULT",
    displayName: "普通门诊",
    active: true,
    currency: "CNY",
    unitAmountMinor: 3000,
    priceListName: "SYNTHETIC_TEST_ONLY",
    priceListVersion: "aci0129-erpnext-item-price-v1",
    validFrom: "2026-01-01",
  },
  {
    serviceItemId: "injection",
    erpItemCode: "ITEM-INJ",
    code: "INJ",
    displayName: "肌肉注射",
    active: true,
    currency: "CNY",
    unitAmountMinor: 5000,
    priceListName: "SYNTHETIC_TEST_ONLY",
    priceListVersion: "aci0129-erpnext-item-price-v1",
    validFrom: "2026-01-01",
  },
  {
    serviceItemId: "herbal-granule",
    erpItemCode: "ITEM-GRANULE",
    code: "GRANULE",
    displayName: "颗粒剂调配",
    active: true,
    currency: "CNY",
    unitAmountMinor: 1800,
    priceListName: "SYNTHETIC_TEST_ONLY",
    priceListVersion: "aci0129-erpnext-item-price-v1",
    validFrom: "2026-01-01",
  },
];

export class InMemoryErpNextPriceReader implements ErpNextPriceReader {
  constructor(
    private readonly prices: readonly ErpItemPriceSnapshot[] = syntheticTestItemPrices,
  ) {}

  async searchPrices(
    context: RequestContext,
    search: { q?: string; active?: boolean },
  ): Promise<ErpItemPriceSnapshot[]> {
    return this.prices.filter((item) => {
      if (search.active !== undefined && item.active !== search.active) {
        return false;
      }
      if (search.q) {
        const q = search.q.toLowerCase();
        if (
          !item.displayName.toLowerCase().includes(q) &&
          !item.code.toLowerCase().includes(q) &&
          !item.serviceItemId.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return item.erpItemCode.length > 0 && context.tenantId.length > 0;
    });
  }

  async getPrice(
    _context: RequestContext,
    serviceItemId: string,
  ): Promise<ErpItemPriceSnapshot | undefined> {
    return this.prices.find((item) => item.serviceItemId === serviceItemId);
  }
}
