import { clinicOpsDeviceCopy } from "../../domain/clinic-ops-devices.js";
import { AppError } from "../../errors.js";
import type { ClinicOpsDeviceProvider } from "../../ports/clinic-ops-device-provider.js";

const DEVICE_MAP_UNCONFIGURED = "DEVICE_MAP_UNCONFIGURED";

function unavailable(): never {
  throw new AppError(
    503,
    DEVICE_MAP_UNCONFIGURED,
    clinicOpsDeviceCopy.unconfigured,
    false,
  );
}

export class UnconfiguredClinicOpsDeviceProvider implements ClinicOpsDeviceProvider {
  async getDeviceMap(): Promise<never> {
    return unavailable();
  }

  async upsertDeviceMap(): Promise<never> {
    return unavailable();
  }

  async listPrintJobs(): Promise<never> {
    return unavailable();
  }

  async recordPrintAttempt(): Promise<never> {
    return unavailable();
  }

  async retryPrint(): Promise<never> {
    return unavailable();
  }

  async scanBarcode(): Promise<never> {
    return unavailable();
  }
}
