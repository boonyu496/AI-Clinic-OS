import { describe, expect, it } from "vitest";
import { FixedDevelopmentPrincipalResolver } from "./fixed-principal-resolver.js";

describe("FixedDevelopmentPrincipalResolver", () => {
  it("uses only its explicit construction configuration, never request input", async () => {
    const resolver = new FixedDevelopmentPrincipalResolver(
      "dev-clinician-1",
      "tenant-a",
      "clinic-a",
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-clinician-id": "attacker",
          "x-role": "ADMIN",
          "x-tenant-id": "tenant-other",
          "x-clinic-id": "clinic-other",
        },
      }),
    ).resolves.toEqual({
      id: "dev-clinician-1",
      roles: ["CLINICIAN"],
      tenantId: "tenant-a",
      clinicIds: ["clinic-a"],
    });
  });
});
