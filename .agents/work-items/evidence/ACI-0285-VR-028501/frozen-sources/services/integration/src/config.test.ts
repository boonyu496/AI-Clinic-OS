import { describe, expect, it } from "vitest";
import { parseEnvironment } from "./config.js";

describe("integration environment", () => {
  it("treats blank Medplum variables as unconfigured", () => {
    const environment = parseEnvironment({
      MEDPLUM_BASE_URL: "",
      MEDPLUM_CLIENT_ID: "",
      MEDPLUM_CLIENT_SECRET: "",
    });

    expect(environment.MEDPLUM_BASE_URL).toBeUndefined();
    expect(environment.INTEGRATION_PORT).toBe(3001);
  });

  it("rejects partial Medplum credentials", () => {
    expect(() =>
      parseEnvironment({
        MEDPLUM_BASE_URL: "http://127.0.0.1:8103/",
        MEDPLUM_CLIENT_ID: "client-id",
      }),
    ).toThrow(/must be configured together/);
  });

  it("keeps MFA enforcement off by default and accepts only an explicit server-side enable flag", () => {
    expect(parseEnvironment({}).MFA_ENFORCEMENT_ENABLED).toBe(false);
    expect(
      parseEnvironment({ MFA_ENFORCEMENT_ENABLED: "true" })
        .MFA_ENFORCEMENT_ENABLED,
    ).toBe(true);
    expect(() =>
      parseEnvironment({ MFA_ENFORCEMENT_ENABLED: "yes" }),
    ).toThrow();
  });

  it("keeps clinic onboarding bootstrap off by default", () => {
    expect(parseEnvironment({}).IDENTITY_ONBOARDING_BOOTSTRAP_ENABLED).toBe(
      false,
    );
    expect(
      parseEnvironment({ IDENTITY_ONBOARDING_BOOTSTRAP_ENABLED: "true" })
        .IDENTITY_ONBOARDING_BOOTSTRAP_ENABLED,
    ).toBe(true);
  });

  it("accepts only a 32-byte hex MFA encryption key", () => {
    expect(
      parseEnvironment({ MFA_ENCRYPTION_KEY_HEX: "a".repeat(64) })
        .MFA_ENCRYPTION_KEY_HEX,
    ).toBe("a".repeat(64));
    expect(() =>
      parseEnvironment({ MFA_ENCRYPTION_KEY_HEX: "not-a-key" }),
    ).toThrow();
  });

  it("keeps provider-secret wrapping key optional and rejects non-hex values", () => {
    expect(
      parseEnvironment({}).PROVIDER_SECRET_ENCRYPTION_KEY_HEX,
    ).toBeUndefined();
    expect(
      parseEnvironment({ PROVIDER_SECRET_ENCRYPTION_KEY_HEX: "b".repeat(64) })
        .PROVIDER_SECRET_ENCRYPTION_KEY_HEX,
    ).toBe("b".repeat(64));
  });

  it("treats blank ERPNext variables as unconfigured", () => {
    const environment = parseEnvironment({
      ERPNEXT_BASE_URL: "",
      ERPNEXT_SITE_HOST: "",
      ERPNEXT_API_KEY: "",
      ERPNEXT_API_SECRET: "",
      ERPNEXT_COMPANY: "",
      ERPNEXT_RECEIVABLE_ACCOUNT: "",
      ERPNEXT_INCOME_ACCOUNT: "",
      ERPNEXT_CASH_ACCOUNT: "",
    });
    expect(environment.ERPNEXT_BASE_URL).toBeUndefined();
    expect(environment.ERPNEXT_SITE_HOST).toBeUndefined();
    expect(environment.ERPNEXT_TIMEOUT_MS).toBe(10_000);
  });

  it("rejects partial ERPNext credentials", () => {
    expect(() =>
      parseEnvironment({
        ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
        ERPNEXT_SITE_HOST: "lab.localhost",
        ERPNEXT_API_KEY: "synthetic-key",
      }),
    ).toThrow(/must be configured together/);
  });

  it("rejects production public hostnames for ERP REST", () => {
    const complete = {
      ERPNEXT_API_KEY: "synthetic-key",
      ERPNEXT_API_SECRET: "synthetic-secret",
      ERPNEXT_COMPANY: "AI Clinic Synthetic",
      ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
      ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
      ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
    };
    expect(() =>
      parseEnvironment({
        ...complete,
        ERPNEXT_BASE_URL: "https://clinic.boonai.cn/",
        ERPNEXT_SITE_HOST: "lab.localhost",
      }),
    ).toThrow(/cannot target clinic.boonai.cn/);
    expect(() =>
      parseEnvironment({
        ...complete,
        ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
        ERPNEXT_SITE_HOST: "clinic.boonai.cn",
      }),
    ).toThrow(/cannot target clinic.boonai.cn/);
  });

  it("accepts loopback ERP REST with Host lab.localhost", () => {
    const environment = parseEnvironment({
      ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
      ERPNEXT_SITE_HOST: "lab.localhost",
      ERPNEXT_API_KEY: "synthetic-key",
      ERPNEXT_API_SECRET: "synthetic-secret",
      ERPNEXT_COMPANY: "AI Clinic Synthetic",
      ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
      ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
      ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
    });
    expect(environment.ERPNEXT_BASE_URL).toBe("http://127.0.0.1:8104");
    expect(environment.ERPNEXT_SITE_HOST).toBe("lab.localhost");
  });

  it("accepts separate least-privilege inventory and billing credentials", () => {
    const environment = parseEnvironment({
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
    });
    expect(environment.ERPNEXT_INVENTORY_API_KEY).toBe("synthetic-stock-key");
    expect(environment.ERPNEXT_BILLING_API_KEY).toBe("synthetic-billing-key");
  });

  it("rejects partial or mixed split ERP credentials", () => {
    const connection = {
      ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
      ERPNEXT_SITE_HOST: "lab.localhost",
      ERPNEXT_COMPANY: "AI Clinic Synthetic",
      ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
      ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
      ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
    };
    expect(() =>
      parseEnvironment({
        ...connection,
        ERPNEXT_INVENTORY_API_KEY: "synthetic-stock-key",
      }),
    ).toThrow(/must be configured together/);
    expect(() =>
      parseEnvironment({
        ...connection,
        ERPNEXT_API_KEY: "legacy-key",
        ERPNEXT_API_SECRET: "legacy-secret",
        ERPNEXT_INVENTORY_API_KEY: "synthetic-stock-key",
        ERPNEXT_INVENTORY_API_SECRET: "synthetic-stock-secret",
        ERPNEXT_BILLING_API_KEY: "synthetic-billing-key",
        ERPNEXT_BILLING_API_SECRET: "synthetic-billing-secret",
      }),
    ).toThrow(/cannot be configured together/);
  });

  it("rejects partial clinic ERP mapping variables", () => {
    expect(() =>
      parseEnvironment({
        ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
        ERPNEXT_SITE_HOST: "lab.localhost",
        ERPNEXT_API_KEY: "synthetic-key",
        ERPNEXT_API_SECRET: "synthetic-secret",
        ERPNEXT_COMPANY: "AI Clinic Synthetic",
        ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
        ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
        ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
        CLINIC_ERP_TENANT_ID: "tenant-lab",
      }),
    ).toThrow(/must be configured together/);
  });

  it("parses a bounded inventory reminder item-code list and defaults to empty", () => {
    expect(parseEnvironment({}).INVENTORY_REMINDER_ERP_ITEM_CODES).toEqual([]);
    expect(
      parseEnvironment({
        INVENTORY_REMINDER_ERP_ITEM_CODES: " SYNTH-A, SYNTH-B, SYNTH-A ",
      }).INVENTORY_REMINDER_ERP_ITEM_CODES,
    ).toEqual(["SYNTH-A", "SYNTH-B"]);
    expect(() =>
      parseEnvironment({
        INVENTORY_REMINDER_ERP_ITEM_CODES: Array.from(
          { length: 33 },
          (_, index) => `ITEM${index}`,
        ).join(","),
      }),
    ).toThrow();
  });
});
