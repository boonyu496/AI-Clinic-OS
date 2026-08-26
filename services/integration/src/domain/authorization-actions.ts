export const clinicRoles = ["DOCTOR", "NURSE", "CLINIC_ADMIN"] as const;

export type ClinicRole = (typeof clinicRoles)[number];

export const clinicalQualificationTypes = ["PHYSICIAN"] as const;

export type ClinicalQualificationType =
  (typeof clinicalQualificationTypes)[number];

export const authorizationActionIds = {
  DOCTOR_WORKSPACE_READ: "DOCTOR_WORKSPACE_READ",
  DOCTOR_WORKSPACE_SHELL_READ: "DOCTOR_WORKSPACE_SHELL_READ",
  CLINIC_ADMIN_WORKSPACE_SHELL_READ: "CLINIC_ADMIN_WORKSPACE_SHELL_READ",
  NURSE_WORKSPACE_SHELL_READ: "NURSE_WORKSPACE_SHELL_READ",
  CLINICAL_NOTE_DRAFT_READ: "CLINICAL_NOTE_DRAFT_READ",
  CLINICAL_NOTE_DRAFT_WRITE: "CLINICAL_NOTE_DRAFT_WRITE",
  CLINICAL_NOTE_CONFIRM: "CLINICAL_NOTE_CONFIRM",
  CLINICAL_NOTE_CORRECT: "CLINICAL_NOTE_CORRECT",
  AI_DRAFT_GENERATE: "AI_DRAFT_GENERATE",
  AI_DRAFT_READ: "AI_DRAFT_READ",
  AI_DRAFT_REVIEW: "AI_DRAFT_REVIEW",
  AI_DRAFT_APPLY_TO_NOTE: "AI_DRAFT_APPLY_TO_NOTE",
  PATIENT_SEARCH: "PATIENT_SEARCH",
  PATIENT_CREATE: "PATIENT_CREATE",
  ENCOUNTER_CREATE: "ENCOUNTER_CREATE",
  VITAL_SIGN_CREATE: "VITAL_SIGN_CREATE",
  ALLERGY_READ: "ALLERGY_READ",
  ALLERGY_CREATE: "ALLERGY_CREATE",
  DRUG_CATALOG_READ: "DRUG_CATALOG_READ",
  INVENTORY_STATUS_READ: "INVENTORY_STATUS_READ",
  BILLING_SERVICE_ITEM_READ: "BILLING_SERVICE_ITEM_READ",
  BILLING_CHARGE_CREATE: "BILLING_CHARGE_CREATE",
  BILLING_CHARGE_READ: "BILLING_CHARGE_READ",
  BILLING_CHARGE_POST: "BILLING_CHARGE_POST",
  BILLING_CHARGE_VOID: "BILLING_CHARGE_VOID",
  BILLING_DAILY_SUMMARY_READ: "BILLING_DAILY_SUMMARY_READ",
  CLINIC_PROFILE_READ: "CLINIC_PROFILE_READ",
  CLINIC_STAFF_ROSTER_READ: "CLINIC_STAFF_ROSTER_READ",
  CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ:
    "CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ",
  STAFF_INVITATION_CREATE: "STAFF_INVITATION_CREATE",
  MFA_TOTP_MANAGE: "MFA_TOTP_MANAGE",
  STAFF_SESSION_CREATE: "STAFF_SESSION_CREATE",
  STAFF_SESSION_REVOKE: "STAFF_SESSION_REVOKE",
  DISPLAY_PREFERENCES_READ: "DISPLAY_PREFERENCES_READ",
  DISPLAY_PREFERENCES_WRITE: "DISPLAY_PREFERENCES_WRITE",
} as const;

export type AuthorizationAction =
  (typeof authorizationActionIds)[keyof typeof authorizationActionIds];

export const authorizationActionCatalog: Record<
  AuthorizationAction,
  {
    resourceKind:
      | "PATIENT"
      | "ENCOUNTER"
      | "DRUG_CATALOG"
      | "INVENTORY_STATUS"
      | "BILLING"
      | "CLINIC_PROFILE"
      | "CLINIC_STAFF_ROSTER"
      | "CLINIC_WORKSPACE_CAPABILITY_SCOPE"
      | "INTERNAL_WORKSPACE"
      | "STAFF_IDENTITY"
      | "DISPLAY_PREFERENCES";
    allowedRoles: readonly ClinicRole[];
    requiredQualification: ClinicalQualificationType | null;
  }
> = {
  [authorizationActionIds.DOCTOR_WORKSPACE_READ]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.DOCTOR_WORKSPACE_SHELL_READ]: {
    resourceKind: "INTERNAL_WORKSPACE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.CLINIC_ADMIN_WORKSPACE_SHELL_READ]: {
    resourceKind: "INTERNAL_WORKSPACE",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.NURSE_WORKSPACE_SHELL_READ]: {
    resourceKind: "INTERNAL_WORKSPACE",
    allowedRoles: ["NURSE"],
    requiredQualification: null,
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
  // ACI-0115 R1/R4：确认与补正为医生专属正式动作；护士/管理员/AI 一律拒绝。
  [authorizationActionIds.CLINICAL_NOTE_CONFIRM]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.CLINICAL_NOTE_CORRECT]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.AI_DRAFT_GENERATE]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.AI_DRAFT_READ]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.AI_DRAFT_REVIEW]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.AI_DRAFT_APPLY_TO_NOTE]: {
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
  [authorizationActionIds.VITAL_SIGN_CREATE]: {
    resourceKind: "PATIENT",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.ALLERGY_READ]: {
    resourceKind: "PATIENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.ALLERGY_CREATE]: {
    resourceKind: "PATIENT",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.DRUG_CATALOG_READ]: {
    resourceKind: "DRUG_CATALOG",
    allowedRoles: ["DOCTOR"],
    requiredQualification: null,
  },
  [authorizationActionIds.INVENTORY_STATUS_READ]: {
    resourceKind: "INVENTORY_STATUS",
    allowedRoles: ["DOCTOR"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_SERVICE_ITEM_READ]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_CHARGE_CREATE]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_CHARGE_READ]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_CHARGE_POST]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_CHARGE_VOID]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_DAILY_SUMMARY_READ]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_PROFILE_READ]: {
    resourceKind: "CLINIC_PROFILE",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_STAFF_ROSTER_READ]: {
    resourceKind: "CLINIC_STAFF_ROSTER",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ]: {
    resourceKind: "CLINIC_WORKSPACE_CAPABILITY_SCOPE",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STAFF_INVITATION_CREATE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.MFA_TOTP_MANAGE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STAFF_SESSION_CREATE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STAFF_SESSION_REVOKE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DISPLAY_PREFERENCES_READ]: {
    resourceKind: "DISPLAY_PREFERENCES",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DISPLAY_PREFERENCES_WRITE]: {
    resourceKind: "DISPLAY_PREFERENCES",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
};

export type AuthorizationActionDefinition =
  (typeof authorizationActionCatalog)[AuthorizationAction];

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
