import { describe, expect, it } from "vitest";
import { UnconfiguredClinicOpsDeviceProvider } from "./unconfigured-clinic-ops-device-provider.js";

describe("UnconfiguredClinicOpsDeviceProvider", () => {
  it("fails closed without inventing device, print or scan facts", async () => {
    const provider = new UnconfiguredClinicOpsDeviceProvider();
    await expect(provider.getDeviceMap()).rejects.toMatchObject({
      statusCode: 503,
      code: "DEVICE_MAP_UNCONFIGURED",
    });
    await expect(provider.scanBarcode()).rejects.toMatchObject({
      code: "DEVICE_MAP_UNCONFIGURED",
    });
  });
});
