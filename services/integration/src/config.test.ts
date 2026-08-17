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
});
