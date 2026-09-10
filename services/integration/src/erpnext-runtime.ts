import { ErpNextRestBillingWriter } from "./adapters/erpnext/erpnext-rest-billing-writer.js";
import { ErpNextRestInventoryWriter } from "./adapters/erpnext/erpnext-rest-inventory-writer.js";
import { createErpNextSiteFetch } from "./adapters/erpnext/erpnext-rest-site-fetch.js";
import type { Environment } from "./config.js";

export interface ErpNextRestRuntime {
  inventoryWriter: ErpNextRestInventoryWriter;
  billingWriter: ErpNextRestBillingWriter;
}

type ConfiguredErpNextEnvironment = Environment & {
  ERPNEXT_BASE_URL: string;
  ERPNEXT_SITE_HOST: string;
  ERPNEXT_API_KEY: string;
  ERPNEXT_API_SECRET: string;
  ERPNEXT_COMPANY: string;
  ERPNEXT_RECEIVABLE_ACCOUNT: string;
  ERPNEXT_INCOME_ACCOUNT: string;
  ERPNEXT_CASH_ACCOUNT: string;
};

function isConfigured(
  environment: Environment,
): environment is ConfiguredErpNextEnvironment {
  return Boolean(environment.ERPNEXT_BASE_URL);
}

export function resolveErpNextRestRuntime(
  environment: Environment,
  options: { fetchImpl?: typeof fetch } = {},
): ErpNextRestRuntime | undefined {
  if (!isConfigured(environment)) return undefined;
  const fetchImpl = options.fetchImpl ?? createErpNextSiteFetch();
  const shared = {
    baseUrl: environment.ERPNEXT_BASE_URL,
    siteHost: environment.ERPNEXT_SITE_HOST,
    apiKey: environment.ERPNEXT_API_KEY,
    apiSecret: environment.ERPNEXT_API_SECRET,
    company: environment.ERPNEXT_COMPANY,
    timeoutMs: environment.ERPNEXT_TIMEOUT_MS,
    fetchImpl,
  };
  return {
    inventoryWriter: new ErpNextRestInventoryWriter(shared),
    billingWriter: new ErpNextRestBillingWriter({
      ...shared,
      receivableAccount: environment.ERPNEXT_RECEIVABLE_ACCOUNT,
      incomeAccount: environment.ERPNEXT_INCOME_ACCOUNT,
      cashAccount: environment.ERPNEXT_CASH_ACCOUNT,
    }),
  };
}
