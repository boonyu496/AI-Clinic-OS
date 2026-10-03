import { MappedClinicProfileReadPort } from "./adapters/construction/mapped-clinic-profile-read-port.js";
import { DurableErpBillingProvider } from "./adapters/billing/durable-erp-billing-provider.js";
import { ErpNextRestInventoryReader } from "./adapters/erpnext/erpnext-rest-inventory-reader.js";
import { ErpNextRestPriceReader } from "./adapters/erpnext/erpnext-rest-price-reader.js";
import { ValidatedErpNextInventoryReader } from "./adapters/erpnext/validated-erpnext-inventory-reader.js";
import { createErpNextSiteFetch } from "./adapters/erpnext/erpnext-rest-site-fetch.js";
import type { Environment } from "./config.js";
import { PostgresBillingAuditRepository } from "./database/billing-audit-repository.js";
import { PostgresBillingChargeStore } from "./database/billing-charge-store.js";
import { PostgresDispenseVerificationRepository } from "./database/dispense-verification-repository.js";
import { PostgresStockPostingRepository } from "./database/stock-posting-repository.js";
import type { SqlExecutor } from "./database/encounter-note-repository.js";
import { resolveClinicErpMapping } from "./clinic-erp-mapping.js";
import {
  resolveErpNextCredentialPair,
  resolveErpNextRestRuntime,
} from "./erpnext-runtime.js";
import type { BillingProvider } from "./ports/billing-provider.js";
import type { BillingAuditRepository } from "./ports/billing-audit-repository.js";
import type { ClinicProfileReadPort } from "./ports/clinic-profile-read-port.js";
import type { DispenseVerificationRepository } from "./ports/dispense-verification-repository.js";
import type { ErpNextInventoryReader } from "./ports/erpnext-inventory-reader.js";
import type { StockPostingRepository } from "./ports/stock-posting.js";

export interface ClinicErpHttpRuntime {
  billingProvider: BillingProvider;
  billingAuditRepository: BillingAuditRepository;
  stockPostingRepository: StockPostingRepository;
  clinicProfileReadPort: ClinicProfileReadPort;
  erpNextInventoryReader: ErpNextInventoryReader;
  dispenseVerificationRepository: DispenseVerificationRepository;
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
  const inventoryCredentials = resolveErpNextCredentialPair(
    input.environment,
    "inventory",
  );
  const billingCredentials = resolveErpNextCredentialPair(
    input.environment,
    "billing",
  );
  if (!mapping || !erpRuntime || !inventoryCredentials || !billingCredentials)
    return undefined;
  const fetchImpl = input.fetchImpl ?? createErpNextSiteFetch();
  const priceReader = new ErpNextRestPriceReader({
    baseUrl: input.environment.ERPNEXT_BASE_URL as string,
    siteHost: input.environment.ERPNEXT_SITE_HOST as string,
    ...billingCredentials,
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
    erpNextInventoryReader: new ValidatedErpNextInventoryReader(
      new ErpNextRestInventoryReader({
        baseUrl: input.environment.ERPNEXT_BASE_URL as string,
        siteHost: input.environment.ERPNEXT_SITE_HOST as string,
        ...inventoryCredentials,
        timeoutMs: input.environment.ERPNEXT_TIMEOUT_MS,
        fetchImpl,
        mapping,
      }),
    ),
    dispenseVerificationRepository: new PostgresDispenseVerificationRepository(
      input.database,
    ),
  };
}
