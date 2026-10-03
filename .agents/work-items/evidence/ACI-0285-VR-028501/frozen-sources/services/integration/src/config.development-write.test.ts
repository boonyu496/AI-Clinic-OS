import { describe, expect, it } from "vitest";
import { parseEnvironment } from "./config.js";

describe("development clinical write configuration", () => {
  it("keeps clinical writes disabled by default", () => {
    expect(
      parseEnvironment({ NODE_ENV: "development" }).DEVELOPMENT_CLINICAL_WRITES,
    ).toBe(false);
  });

  it("requires database, fixed clinician identity and trusted scope when explicitly enabled", () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: "development",
        DEVELOPMENT_CLINICAL_WRITES: "true",
        DATABASE_URL: "postgres://user:pass@localhost:5432/clinic",
        DEVELOPMENT_CLINICIAN_ID: "dev-clinician",
      }),
    ).toThrow(/DEVELOPMENT_TENANT_ID/);
  });

  it("rejects the construction-only write mode outside development", () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: "production",
        DEVELOPMENT_CLINICAL_WRITES: "true",
        DATABASE_URL: "postgres://user:pass@localhost:5432/clinic",
        DEVELOPMENT_CLINICIAN_ID: "dev-clinician",
        DEVELOPMENT_TENANT_ID: "tenant-a",
        DEVELOPMENT_CLINIC_ID: "clinic-a",
      }),
    ).toThrow(/NODE_ENV=development/);
  });
});
