import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "./config.js";
import { resolveClinicErpHttpRuntime } from "./clinic-erp-http-runtime.js";

const complete = {
  ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
  ERPNEXT_SITE_HOST: "lab.localhost",
  ERPNEXT_INVENTORY_API_KEY: "synthetic-stock-key",
  ERPNEXT_INVENTORY_API_SECRET: "synthetic-stock-secret",
  ERPNEXT_BILLING_API_KEY: "synthetic-billing-key",
  ERPNEXT_BILLING_API_SECRET: "synthetic-billing-secret",
  ERPNEXT_COMPANY: "AI Clinic Synthetic",
  ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
  ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
  ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
  CLINIC_ERP_TENANT_ID: "tenant-lab",
  CLINIC_ERP_CLINIC_ID: "clinic-lab",
  ERPNEXT_WAREHOUSE: "Stores - ACS",
  ERPNEXT_CUSTOMER: "ACI0147-SYNTH-CUSTOMER",
  CLINIC_TIMEZONE: "Asia/Shanghai",
};

describe("resolveClinicErpHttpRuntime", () => {
  it("stays unconfigured without a database", () => {
    expect(
      resolveClinicErpHttpRuntime({
        environment: parseEnvironment(complete),
      }),
    ).toBeUndefined();
  });

  it("stays unconfigured when mapping is blank even if ERP writers could be wired", () => {
    expect(
      resolveClinicErpHttpRuntime({
        environment: parseEnvironment({
          ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
          ERPNEXT_SITE_HOST: "lab.localhost",
          ERPNEXT_API_KEY: "synthetic-key",
          ERPNEXT_API_SECRET: "synthetic-secret",
          ERPNEXT_COMPANY: "AI Clinic Synthetic",
          ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
          ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
          ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
        }),
        database: { query: vi.fn() },
      }),
    ).toBeUndefined();
  });

  it("wires billing, stock posting, batch reader, dispense store and mapped clinic profile together", () => {
    const runtime = resolveClinicErpHttpRuntime({
      environment: parseEnvironment(complete),
      database: { query: vi.fn() },
    });
    expect(runtime?.billingProvider).toBeDefined();
    expect(runtime?.billingAuditRepository).toBeDefined();
    expect(runtime?.stockPostingRepository).toBeDefined();
    expect(runtime?.clinicProfileReadPort).toBeDefined();
    expect(runtime?.erpNextInventoryReader).toBeDefined();
    expect(runtime?.dispenseVerificationRepository).toBeDefined();
  });
});
