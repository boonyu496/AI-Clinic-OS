import type { ClinicRole } from "./authorization-actions.js";

export interface ClinicProfile {
  displayName: string;
  shortName?: string;
  timezone?: string;
  phone?: string;
  addressText?: string;
}

export type ClinicProfileState = "configured" | "not-configured";

export interface ClinicProfileReadResult {
  state: ClinicProfileState;
  profile: ClinicProfile | null;
}

export type StaffRosterAvailability = "available" | "empty";

export interface StaffRosterEntry {
  membershipId: string;
  /**
   * Optional because the current authorization projection has no Practitioner
   * display-name field. UI must render an explicit missing-name state rather
   * than infer one from an identifier.
   */
  displayName?: string;
  roles: readonly ClinicRole[];
  qualificationSummary: "physician-confirmed" | "not-confirmed";
  status: "active";
}

export interface StaffRosterView {
  state: StaffRosterAvailability;
  staff: readonly StaffRosterEntry[];
  asOf: string;
}

export interface WorkspaceCapabilityScope {
  drugCatalogVisible: boolean;
  inventoryStatusVisible: boolean;
  billingShellVisible: boolean;
}

export type WorkspaceCapabilityScopeState = "configured" | "implicit-default";

export interface WorkspaceCapabilityScopeReadResult {
  state: WorkspaceCapabilityScopeState;
  scope: WorkspaceCapabilityScope;
}

export const implicitWorkspaceCapabilityScope: WorkspaceCapabilityScope =
  Object.freeze({
    drugCatalogVisible: false,
    inventoryStatusVisible: false,
    billingShellVisible: false,
  });
