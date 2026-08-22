import type { ClinicProfileReadResult } from "../domain/clinic-admin.js";
import type { ResourceScope } from "../domain/authorization.js";

/**
 * Reads the narrow Clinic Admin presentation profile for one scoped clinic.
 * This port has no create, update, organization, or user-management methods.
 */
export interface ClinicProfileReadPort {
  read(scope: ResourceScope): Promise<ClinicProfileReadResult>;
}
