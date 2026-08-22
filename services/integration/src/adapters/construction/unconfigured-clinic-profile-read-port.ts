import type { ClinicProfileReadResult } from "../../domain/clinic-admin.js";
import type { ClinicProfileReadPort } from "../../ports/clinic-profile-read-port.js";

/**
 * Explicit 03A fallback while ClinicProfile persistence is deferred to 03B.
 * It does not synthesize a clinic record and has no mutation capability.
 */
export class UnconfiguredClinicProfileReadPort implements ClinicProfileReadPort {
  async read(): Promise<ClinicProfileReadResult> {
    return { state: "not-configured", profile: null };
  }
}
