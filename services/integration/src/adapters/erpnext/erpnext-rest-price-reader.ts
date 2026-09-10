import { z } from "zod";
import { erpAmountToMinorUnits } from "./erpnext-rest-billing-writer.js";
import type {
  ErpItemPriceSnapshot,
  ServiceItemSearch,
} from "../../domain/billing.js";
import { AppError } from "../../errors.js";
import type { RequestContext } from "../../domain/patient.js";
import type { ErpNextPriceReader } from "../../ports/erpnext-price-reader.js";

const PRICE_PATH = "/api/resource/Item%20Price";
const PRICE_LIST_VERSION = "aci0129-erpnext-item-price-v1";
const entityId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const itemPriceRowSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  item_code: z.string().trim().min(1).max(128),
  item_name: z.string().trim().min(1).max(120).optional(),
  price_list: z.string().trim().min(1).max(120).optional(),
  price_list_rate: z.unknown(),
  currency: z.string().trim().min(1).max(8).optional(),
  selling: z.unknown().optional(),
  valid_from: z.string().optional(),
  valid_upto: z.string().optional(),
});

const listResponseSchema = z.object({
  data: z.array(z.unknown()).max(200),
});

export interface ErpNextRestPriceReaderOptions {
  baseUrl: string;
  siteHost: string;
  apiKey: string;
  apiSecret: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function toSnapshot(
  row: z.infer<typeof itemPriceRowSchema>,
): ErpItemPriceSnapshot | undefined {
  if (!entityId.test(row.item_code)) return undefined;
  const unitAmountMinor = erpAmountToMinorUnits(row.price_list_rate);
  if (unitAmountMinor === undefined) return undefined;
  const currency = (row.currency ?? "CNY").toUpperCase();
  if (currency !== "CNY") return undefined;
  const validFrom = /^\d{4}-\d{2}-\d{2}$/.test(row.valid_from ?? "")
    ? (row.valid_from as string)
    : "2026-01-01";
  const validUntil = /^\d{4}-\d{2}-\d{2}$/.test(row.valid_upto ?? "")
    ? row.valid_upto
    : undefined;
  return {
    serviceItemId: row.item_code,
    erpItemCode: row.item_code,
    code: row.item_code.slice(0, 64),
    displayName: (row.item_name ?? row.item_code).slice(0, 120),
    active: row.selling === 0 || row.selling === "0" ? false : true,
    currency: "CNY",
    unitAmountMinor,
    priceListName: row.price_list ?? "Standard Selling",
    priceListVersion: PRICE_LIST_VERSION,
    validFrom,
    ...(validUntil ? { validUntil } : {}),
  };
}

export class ErpNextRestPriceReader implements ErpNextPriceReader {
  private readonly baseUrl: string;
  private readonly siteHost: string;
  private readonly authorization: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ErpNextRestPriceReaderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.siteHost = options.siteHost;
    this.authorization = `token ${options.apiKey}:${options.apiSecret}`;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async searchPrices(
    context: RequestContext,
    search: ServiceItemSearch,
  ): Promise<ErpItemPriceSnapshot[]> {
    void context;
    const prices = await this.loadSellingPrices();
    return prices.filter((item) => {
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
      return true;
    });
  }

  async getPrice(
    context: RequestContext,
    serviceItemId: string,
  ): Promise<ErpItemPriceSnapshot | undefined> {
    const prices = await this.searchPrices(context, {});
    return prices.find((item) => item.serviceItemId === serviceItemId);
  }

  private async loadSellingPrices(): Promise<ErpItemPriceSnapshot[]> {
    const params = new URLSearchParams({
      fields: JSON.stringify([
        "name",
        "item_code",
        "item_name",
        "price_list",
        "price_list_rate",
        "currency",
        "selling",
        "valid_from",
        "valid_upto",
      ]),
      filters: JSON.stringify([["selling", "=", 1]]),
      limit_page_length: "100",
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}${PRICE_PATH}?${params}`,
        {
          method: "GET",
          headers: {
            Host: this.siteHost,
            Authorization: this.authorization,
            Accept: "application/json",
          },
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        throw new AppError(
          503,
          "ERPNEXT_PRICE_UNAVAILABLE",
          "ERP 价目暂不可用。",
          response.status >= 500,
        );
      }
      const parsed = listResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        throw new AppError(
          502,
          "ERPNEXT_PRICE_INVALID_RESPONSE",
          "ERP 价目响应无效。",
          false,
        );
      }
      return parsed.data.data.flatMap((row) => {
        const item = itemPriceRowSchema.safeParse(row);
        if (!item.success) return [];
        const snapshot = toSnapshot(item.data);
        return snapshot ? [snapshot] : [];
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "ERPNEXT_PRICE_UNAVAILABLE",
        "ERP 价目暂不可用。",
        true,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
