import { describe, expect, it } from "vitest";
import { parseEnvironment } from "./config.js";

describe("development clinical write configuration", () => {
  it("keeps clinical writes disabled by default", () => {
    expect(
      parseEnvironment({ NODE_ENV: "development" }).DEVELOPMENT_CLINICAL_WRITES,
    ).toBe(false);
  });

  it("requires database and fixed clinician identity when explicitly enabled", () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: "development",
        DEVELOPMENT_CLINICAL_WRITES: "true",
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it("rejects the construction-only write switch outside development", () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: "production",
        DEVELOPMENT_CLINICAL_WRITES: "true",
        DATABASE_URL: "postgres://user:pass@localhost:5432/clinic",
        DEVELOPMENT_CLINICIAN_ID: "dev-clinician",
      }),
    ).toThrow(/NODE_ENV=development/);
  });
});
