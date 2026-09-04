export const clinicRoles = ["DOCTOR", "NURSE", "CLINIC_ADMIN"] as const;

export type ClinicRole = (typeof clinicRoles)[number];

export const clinicalQualificationTypes = ["PHYSICIAN"] as const;

export type ClinicalQualificationType =
  (typeof clinicalQualificationTypes)[number];

export const authorizationActionIds = {
  DOCTOR_WORKSPACE_READ: "DOCTOR_WORKSPACE_READ",
  CLINICAL_NOTE_DRAFT_READ: "CLINICAL_NOTE_DRAFT_READ",
  CLINICAL_NOTE_DRAFT_WRITE: "CLINICAL_NOTE_DRAFT_WRITE",
  PATIENT_SEARCH: "PATIENT_SEARCH",
  PATIENT_CREATE: "PATIENT_CREATE",
  ENCOUNTER_CREATE: "ENCOUNTER_CREATE",
} as const;

export type AuthorizationAction =
  (typeof authorizationActionIds)[keyof typeof authorizationActionIds];

export type AuthorizationResourceKind = "PATIENT" | "ENCOUNTER";

export interface AuthorizationActionDefinition {
  resourceKind: AuthorizationResourceKind;
  allowedRoles: readonly ClinicRole[];
  requiredQualification: ClinicalQualificationType | null;
}

/**
 * The sole registration point for server-side protected business actions.
 * A role assignment never becomes an authorization decision without this entry.
 */
export const authorizationActionCatalog: Record<
  AuthorizationAction,
  AuthorizationActionDefinition
> = {
  [authorizationActionIds.DOCTOR_WORKSPACE_READ]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.CLINICAL_NOTE_DRAFT_READ]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.CLINICAL_NOTE_DRAFT_WRITE]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.PATIENT_SEARCH]: {
    resourceKind: "PATIENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PATIENT_CREATE]: {
    resourceKind: "PATIENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.ENCOUNTER_CREATE]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
};

export const authorizationActions = Object.freeze(
  Object.values(authorizationActionIds),
);

export function isAuthorizationAction(
  action: string,
): action is AuthorizationAction {
  return Object.hasOwn(authorizationActionCatalog, action);
}

export function authorizationActionDefinition(
  action: AuthorizationAction,
): AuthorizationActionDefinition {
  return authorizationActionCatalog[action];
}
