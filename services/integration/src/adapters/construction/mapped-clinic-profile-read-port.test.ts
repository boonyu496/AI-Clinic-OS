import { describe, expect, it } from "vitest";
import { MappedClinicProfileReadPort } from "./mapped-clinic-profile-read-port.js";
import type { ClinicErpMapping } from "../../clinic-erp-mapping.js";

const mapping: ClinicErpMapping = {
  tenantId: "tenant-lab",
  clinicId: "clinic-lab",
  company: "AI Clinic Synthetic",
  warehouseCode: "Stores - ACS",
  customerCode: "ACI0147-SYNTH-CUSTOMER",
  timezone: "Asia/Shanghai",
  mappingVersion: "aci0165-clinic-erp-mapping-v1",
};

describe("MappedClinicProfileReadPort", () => {
  it("returns timezone only for the mapped clinic", async () => {
    const port = new MappedClinicProfileReadPort(mapping);
    await expect(
      port.read({ tenantId: "tenant-lab", clinicId: "clinic-lab" }),
    ).resolves.toEqual({
      state: "configured",
      profile: {
        displayName: "clinic-lab",
        timezone: "Asia/Shanghai",
      },
    });
    await expect(
      port.read({ tenantId: "tenant-other", clinicId: "clinic-lab" }),
    ).resolves.toEqual({ state: "not-configured", profile: null });
  });
});
