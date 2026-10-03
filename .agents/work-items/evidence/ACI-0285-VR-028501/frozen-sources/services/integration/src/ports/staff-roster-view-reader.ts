import type { ResourceScope } from "../domain/authorization.js";
import type { StaffRosterView } from "../domain/clinic-admin.js";

/**
 * Read-only staff roster projection for Clinic Admin. It must aggregate
 * existing membership, role-assignment, and qualification projections only.
 */
export interface StaffRosterViewReader {
  read(scope: ResourceScope): Promise<StaffRosterView>;
}
