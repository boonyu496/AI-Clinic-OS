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
  ERPNEXT_COMPANY: string;
  ERPNEXT_RECEIVABLE_ACCOUNT: string;
  ERPNEXT_INCOME_ACCOUNT: string;
  ERPNEXT_CASH_ACCOUNT: string;
};

export interface ErpNextCredentialPair {
  apiKey: string;
  apiSecret: string;
}

export function resolveErpNextCredentialPair(
  environment: Environment,
  purpose: "inventory" | "billing",
): ErpNextCredentialPair | undefined {
  const apiKey =
    purpose === "inventory"
      ? environment.ERPNEXT_INVENTORY_API_KEY
      : environment.ERPNEXT_BILLING_API_KEY;
  const apiSecret =
    purpose === "inventory"
      ? environment.ERPNEXT_INVENTORY_API_SECRET
      : environment.ERPNEXT_BILLING_API_SECRET;
  if (apiKey && apiSecret) return { apiKey, apiSecret };
  if (environment.ERPNEXT_API_KEY && environment.ERPNEXT_API_SECRET) {
    return {
      apiKey: environment.ERPNEXT_API_KEY,
      apiSecret: environment.ERPNEXT_API_SECRET,
    };
  }
  return undefined;
}

function isConfigured(
  environment: Environment,
): environment is ConfiguredErpNextEnvironment {
  return Boolean(
    environment.ERPNEXT_BASE_URL &&
    resolveErpNextCredentialPair(environment, "inventory") &&
    resolveErpNextCredentialPair(environment, "billing"),
  );
}

export function resolveErpNextRestRuntime(
  environment: Environment,
  options: { fetchImpl?: typeof fetch } = {},
): ErpNextRestRuntime | undefined {
  if (!isConfigured(environment)) return undefined;
  const fetchImpl = options.fetchImpl ?? createErpNextSiteFetch();
  const inventoryCredentials = resolveErpNextCredentialPair(
    environment,
    "inventory",
  ) as ErpNextCredentialPair;
  const billingCredentials = resolveErpNextCredentialPair(
    environment,
    "billing",
  ) as ErpNextCredentialPair;
  const shared = {
    baseUrl: environment.ERPNEXT_BASE_URL,
    siteHost: environment.ERPNEXT_SITE_HOST,
    company: environment.ERPNEXT_COMPANY,
    timeoutMs: environment.ERPNEXT_TIMEOUT_MS,
    fetchImpl,
  };
  return {
    inventoryWriter: new ErpNextRestInventoryWriter({
      ...shared,
      ...inventoryCredentials,
    }),
    billingWriter: new ErpNextRestBillingWriter({
      ...shared,
      ...billingCredentials,
      receivableAccount: environment.ERPNEXT_RECEIVABLE_ACCOUNT,
      incomeAccount: environment.ERPNEXT_INCOME_ACCOUNT,
      cashAccount: environment.ERPNEXT_CASH_ACCOUNT,
      // 可选：未配置时支出写入在 writer 层 fail-closed（ERPNEXT_BILLING_WRITE_UNAVAILABLE）。
      ...(environment.ERPNEXT_EXPENSE_ACCOUNT
        ? { expenseAccount: environment.ERPNEXT_EXPENSE_ACCOUNT }
        : {}),
    }),
  };
}
