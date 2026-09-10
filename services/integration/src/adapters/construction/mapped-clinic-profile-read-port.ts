import type { ClinicProfileReadResult } from "../../domain/clinic-admin.js";
import type { ResourceScope } from "../../domain/authorization.js";
import type { ClinicProfileReadPort } from "../../ports/clinic-profile-read-port.js";
import {
  lookupClinicErpMapping,
  type ClinicErpMapping,
} from "../../clinic-erp-mapping.js";

export class MappedClinicProfileReadPort implements ClinicProfileReadPort {
  constructor(private readonly mapping: ClinicErpMapping) {}

  async read(scope: ResourceScope): Promise<ClinicProfileReadResult> {
    const lookup = lookupClinicErpMapping(this.mapping, scope);
    if (lookup.status !== "mapped") {
      return { state: "not-configured", profile: null };
    }
    return {
      state: "configured",
      profile: {
        displayName: lookup.mapping.clinicId,
        timezone: lookup.mapping.timezone,
      },
    };
  }
}
