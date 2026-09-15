export const platformClinicStatuses = [
  "PENDING_CONFIGURATION",
  "ACTIVE",
  "SUSPENDED",
] as const;

export type PlatformClinicStatus = (typeof platformClinicStatuses)[number];

export type PlatformClinicBindingProvenance =
  "PLATFORM_MANAGED_UNVERIFIED" | "PLATFORM_VERIFIED" | "LEGACY_UNVERIFIED";

export interface PlatformClinicBinding {
  medplumOrganizationRef: string | null;
  erpCompanyRef: string | null;
  verifiedAt: string | null;
  provenance: PlatformClinicBindingProvenance;
}

export interface PlatformClinicRecord {
  tenantId: string;
  clinicId: string;
  tenantDisplayName: string;
  clinicDisplayName: string;
  timezone: string;
  status: PlatformClinicStatus;
  statusVersion: number;
  binding: PlatformClinicBinding;
  suspensionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PlatformClinicTransition = "ACTIVATE" | "SUSPEND" | "RESTORE";

export function canRecordPlatformClinicBindings(
  clinic: Pick<PlatformClinicRecord, "status" | "binding">,
): boolean {
  if (clinic.status === "PENDING_CONFIGURATION") return true;
  return (
    clinic.status === "ACTIVE" &&
    clinic.binding.provenance !== "PLATFORM_VERIFIED"
  );
}

export function canVerifyPlatformClinicBindings(
  clinic: Pick<PlatformClinicRecord, "status" | "binding">,
): boolean {
  return Boolean(
    canRecordPlatformClinicBindings(clinic) &&
      clinic.binding.medplumOrganizationRef &&
      clinic.binding.erpCompanyRef,
  );
}

export function nextPlatformClinicStatus(
  current: PlatformClinicStatus,
  transition: PlatformClinicTransition,
  binding: PlatformClinicBinding,
): PlatformClinicStatus {
  if (transition === "ACTIVATE") {
    if (current !== "PENDING_CONFIGURATION") {
      throw new Error("CLINIC_LIFECYCLE_TRANSITION_INVALID");
    }
    if (
      !binding.medplumOrganizationRef ||
      !binding.erpCompanyRef ||
      !binding.verifiedAt
    ) {
      throw new Error("CLINIC_EXTERNAL_BINDINGS_UNVERIFIED");
    }
    return "ACTIVE";
  }
  if (transition === "SUSPEND") {
    if (current !== "ACTIVE") {
      throw new Error("CLINIC_LIFECYCLE_TRANSITION_INVALID");
    }
    return "SUSPENDED";
  }
  if (current !== "SUSPENDED") {
    throw new Error("CLINIC_LIFECYCLE_TRANSITION_INVALID");
  }
  return "ACTIVE";
}
