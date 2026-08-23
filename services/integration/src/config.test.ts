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

  it("accepts only a 32-byte hex MFA encryption key", () => {
    expect(
      parseEnvironment({ MFA_ENCRYPTION_KEY_HEX: "a".repeat(64) })
        .MFA_ENCRYPTION_KEY_HEX,
    ).toBe("a".repeat(64));
    expect(() =>
      parseEnvironment({ MFA_ENCRYPTION_KEY_HEX: "not-a-key" }),
    ).toThrow();
  });
});
