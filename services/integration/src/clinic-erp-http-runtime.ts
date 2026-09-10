import { MappedClinicProfileReadPort } from "./adapters/construction/mapped-clinic-profile-read-port.js";
import { DurableErpBillingProvider } from "./adapters/billing/durable-erp-billing-provider.js";
import { ErpNextRestPriceReader } from "./adapters/erpnext/erpnext-rest-price-reader.js";
import { createErpNextSiteFetch } from "./adapters/erpnext/erpnext-rest-site-fetch.js";
import type { Environment } from "./config.js";
import { PostgresBillingAuditRepository } from "./database/billing-audit-repository.js";
import { PostgresBillingChargeStore } from "./database/billing-charge-store.js";
import { PostgresStockPostingRepository } from "./database/stock-posting-repository.js";
import type { SqlExecutor } from "./database/encounter-note-repository.js";
import { resolveClinicErpMapping } from "./clinic-erp-mapping.js";
import { resolveErpNextRestRuntime } from "./erpnext-runtime.js";
import type { BillingProvider } from "./ports/billing-provider.js";
import type { BillingAuditRepository } from "./ports/billing-audit-repository.js";
import type { ClinicProfileReadPort } from "./ports/clinic-profile-read-port.js";
import type { StockPostingRepository } from "./ports/stock-posting.js";

export interface ClinicErpHttpRuntime {
  billingProvider: BillingProvider;
  billingAuditRepository: BillingAuditRepository;
  stockPostingRepository: StockPostingRepository;
  clinicProfileReadPort: ClinicProfileReadPort;
}

export function resolveClinicErpHttpRuntime(input: {
  environment: Environment;
  database?: SqlExecutor;
  fetchImpl?: typeof fetch;
}): ClinicErpHttpRuntime | undefined {
  if (!input.database) return undefined;
  const mapping = resolveClinicErpMapping(input.environment);
  const erpRuntime = resolveErpNextRestRuntime(input.environment, {
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  if (!mapping || !erpRuntime) return undefined;
  const fetchImpl = input.fetchImpl ?? createErpNextSiteFetch();
  const priceReader = new ErpNextRestPriceReader({
    baseUrl: input.environment.ERPNEXT_BASE_URL as string,
    siteHost: input.environment.ERPNEXT_SITE_HOST as string,
    apiKey: input.environment.ERPNEXT_API_KEY as string,
    apiSecret: input.environment.ERPNEXT_API_SECRET as string,
    timeoutMs: input.environment.ERPNEXT_TIMEOUT_MS,
    fetchImpl,
  });
  return {
    billingProvider: new DurableErpBillingProvider(
      new PostgresBillingChargeStore(input.database),
      priceReader,
      erpRuntime.billingWriter,
      mapping,
    ),
    billingAuditRepository: new PostgresBillingAuditRepository(input.database),
    stockPostingRepository: new PostgresStockPostingRepository(input.database),
    clinicProfileReadPort: new MappedClinicProfileReadPort(mapping),
  };
}
