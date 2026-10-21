export const clinicRoles = [
  "DOCTOR",
  "NURSE",
  "CLINIC_ADMIN",
  "PLATFORM_ADMIN",
] as const;

export type ClinicRole = (typeof clinicRoles)[number];

export const clinicalQualificationTypes = [
  "PHYSICIAN",
  "REGISTERED_NURSE",
] as const;

export type ClinicalQualificationType =
  (typeof clinicalQualificationTypes)[number];

export const authorizationActionIds = {
  DOCTOR_WORKSPACE_READ: "DOCTOR_WORKSPACE_READ",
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
  PATIENT_CONFIRM_EXISTING: "PATIENT_CONFIRM_EXISTING",
  ENCOUNTER_CREATE: "ENCOUNTER_CREATE",
  ENCOUNTER_READ: "ENCOUNTER_READ",
  ENCOUNTER_COMPLETE: "ENCOUNTER_COMPLETE",
  APPOINTMENT_READ: "APPOINTMENT_READ",
  APPOINTMENT_CREATE: "APPOINTMENT_CREATE",
  APPOINTMENT_ARRIVE: "APPOINTMENT_ARRIVE",
  APPOINTMENT_CANCEL: "APPOINTMENT_CANCEL",
  FOLLOW_UP_READ: "FOLLOW_UP_READ",
  FOLLOW_UP_CREATE: "FOLLOW_UP_CREATE",
  FOLLOW_UP_COMPLETE: "FOLLOW_UP_COMPLETE",
  FOLLOW_UP_CANCEL: "FOLLOW_UP_CANCEL",
  VITAL_SIGN_READ: "VITAL_SIGN_READ",
  VITAL_SIGN_WRITE: "VITAL_SIGN_WRITE",
  VITAL_SIGN_CORRECT: "VITAL_SIGN_CORRECT",
  ALLERGY_READ: "ALLERGY_READ",
  ALLERGY_RECORD_UNCONFIRMED: "ALLERGY_RECORD_UNCONFIRMED",
  ALLERGY_VERIFY: "ALLERGY_VERIFY",
  ALLERGY_CORRECT: "ALLERGY_CORRECT",
  CONDITION_CONFIRM: "CONDITION_CONFIRM",
  CLINICAL_HISTORY_READ: "CLINICAL_HISTORY_READ",
  CLINICAL_SCRIBE_READ: "CLINICAL_SCRIBE_READ",
  CLINICAL_SCRIBE_CONTROL: "CLINICAL_SCRIBE_CONTROL",
  PRESCRIPTION_SAFETY_EVALUATE: "PRESCRIPTION_SAFETY_EVALUATE",
  MEDICATION_CANDIDATE_REQUEST: "MEDICATION_CANDIDATE_REQUEST",
  PRESCRIPTION_DRAFT_READ: "PRESCRIPTION_DRAFT_READ",
  PRESCRIPTION_DRAFT_WRITE: "PRESCRIPTION_DRAFT_WRITE",
  PRESCRIPTION_DRAFT_DECLINE: "PRESCRIPTION_DRAFT_DECLINE",
  FORMAL_PRESCRIPTION_SIGN: "FORMAL_PRESCRIPTION_SIGN",
  FORMAL_PRESCRIPTION_PRINT: "FORMAL_PRESCRIPTION_PRINT",
  DISPENSE_VERIFY: "DISPENSE_VERIFY",
  DISPENSE_LABEL_PRINT: "DISPENSE_LABEL_PRINT",
  DISPENSE_LEAFLET_READ: "DISPENSE_LEAFLET_READ",
  KNOWLEDGE_SOURCE_READ: "KNOWLEDGE_SOURCE_READ",
  PLATFORM_SOURCE_ADOPTION_READ: "PLATFORM_SOURCE_ADOPTION_READ",
  PLATFORM_SOURCE_ADOPTION_DECIDE: "PLATFORM_SOURCE_ADOPTION_DECIDE",
  KNOWLEDGE_RELEASE_READ: "KNOWLEDGE_RELEASE_READ",
  DIAGNOSIS_CATALOG_STAGE: "DIAGNOSIS_CATALOG_STAGE",
  DIAGNOSIS_CATALOG_READ: "DIAGNOSIS_CATALOG_READ",
  DIAGNOSIS_CATALOG_REVIEW: "DIAGNOSIS_CATALOG_REVIEW",
  KNOWLEDGE_RELEASE_REVIEW: "KNOWLEDGE_RELEASE_REVIEW",
  KNOWLEDGE_RELEASE_PUBLISH: "KNOWLEDGE_RELEASE_PUBLISH",
  KNOWLEDGE_CLINIC_FORMULA_AUTHOR: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR",
  KNOWLEDGE_RETRIEVAL_READ: "KNOWLEDGE_RETRIEVAL_READ",
  KNOWLEDGE_RETRIEVAL_INDEX: "KNOWLEDGE_RETRIEVAL_INDEX",
  DRUG_CATALOG_READ: "DRUG_CATALOG_READ",
  DRUG_CATALOG_WRITE: "DRUG_CATALOG_WRITE",
  DRUG_INTAKE_READ: "DRUG_INTAKE_READ",
  DRUG_INTAKE_WRITE: "DRUG_INTAKE_WRITE",
  DRUG_SHELF_LOCATION_WRITE: "DRUG_SHELF_LOCATION_WRITE",
  CLINICAL_DRUG_ERP_MAPPING_READ: "CLINICAL_DRUG_ERP_MAPPING_READ",
  CLINICAL_DRUG_ERP_MAPPING_WRITE: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
  INVENTORY_STATUS_READ: "INVENTORY_STATUS_READ",
  INVENTORY_REMINDER_READ: "INVENTORY_REMINDER_READ",
  BILLING_SERVICE_ITEM_READ: "BILLING_SERVICE_ITEM_READ",
  BILLING_CHARGE_CREATE: "BILLING_CHARGE_CREATE",
  BILLING_CHARGE_READ: "BILLING_CHARGE_READ",
  BILLING_CHARGE_POST: "BILLING_CHARGE_POST",
  BILLING_PAYMENT_RECORD: "BILLING_PAYMENT_RECORD",
  BILLING_CHARGE_VOID: "BILLING_CHARGE_VOID",
  BILLING_REFUND_RECORD: "BILLING_REFUND_RECORD",
  BILLING_DAILY_SUMMARY_READ: "BILLING_DAILY_SUMMARY_READ",
  BILLING_OPENING_RECEIVABLE_IMPORT: "BILLING_OPENING_RECEIVABLE_IMPORT",
  BILLING_EXPENSE_RECORD: "BILLING_EXPENSE_RECORD",
  BILLING_EXPENSE_READ: "BILLING_EXPENSE_READ",
  BILLING_EXPENSE_VOID: "BILLING_EXPENSE_VOID",
  TODAY_BOARD_READ: "TODAY_BOARD_READ",
  DEVICE_MAP_READ: "DEVICE_MAP_READ",
  DEVICE_MAP_WRITE: "DEVICE_MAP_WRITE",
  PRINT_RETRY: "PRINT_RETRY",
  BARCODE_SCAN: "BARCODE_SCAN",
  CLINIC_PROFILE_READ: "CLINIC_PROFILE_READ",
  CLINIC_MEDICAL_PROFILE_READ: "CLINIC_MEDICAL_PROFILE_READ",
  CLINIC_MEDICAL_PROFILE_MANAGE: "CLINIC_MEDICAL_PROFILE_MANAGE",
  CLINIC_STAFF_ROSTER_READ: "CLINIC_STAFF_ROSTER_READ",
  CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ:
    "CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ",
  STAFF_INVITATION_CREATE: "STAFF_INVITATION_CREATE",
  MFA_TOTP_MANAGE: "MFA_TOTP_MANAGE",
  STAFF_SESSION_CREATE: "STAFF_SESSION_CREATE",
  STAFF_SESSION_SELF_REVOKE: "STAFF_SESSION_SELF_REVOKE",
  STAFF_SESSION_REVOKE: "STAFF_SESSION_REVOKE",
  QUALIFICATION_VERIFY: "QUALIFICATION_VERIFY",
  CLINIC_ONBOARD: "CLINIC_ONBOARD",
  CREDENTIAL_ROTATE: "CREDENTIAL_ROTATE",
  PROVIDER_SECRET_MANAGE: "PROVIDER_SECRET_MANAGE",
  PROVIDER_SECRET_PLATFORM_MANAGE: "PROVIDER_SECRET_PLATFORM_MANAGE",
  PROVIDER_CAPABILITY_STATUS_READ: "PROVIDER_CAPABILITY_STATUS_READ",
  CLINIC_CAPABILITY_ASSIGN: "CLINIC_CAPABILITY_ASSIGN",
  PLATFORM_TENANT_PROVISION: "PLATFORM_TENANT_PROVISION",
  PLATFORM_CLINIC_DIRECTORY_READ: "PLATFORM_CLINIC_DIRECTORY_READ",
  PLATFORM_CLINIC_LIFECYCLE_MANAGE: "PLATFORM_CLINIC_LIFECYCLE_MANAGE",
  SCRIBE_CONSENT_MATERIAL_REGISTER: "SCRIBE_CONSENT_MATERIAL_REGISTER",
  DISPLAY_PREFERENCES_READ: "DISPLAY_PREFERENCES_READ",
  DISPLAY_PREFERENCES_WRITE: "DISPLAY_PREFERENCES_WRITE",
  PLATFORM_ADMIN_WORKSPACE_READ: "PLATFORM_ADMIN_WORKSPACE_READ",
  CLINIC_ADMIN_WORKSPACE_READ: "CLINIC_ADMIN_WORKSPACE_READ",
  NURSE_WORKSPACE_READ: "NURSE_WORKSPACE_READ",
  STOP_WRITE_LATCH: "STOP_WRITE_LATCH",
  STOP_WRITE_READ_ONLY_TRANSITION: "STOP_WRITE_READ_ONLY_TRANSITION",
  STOP_WRITE_RELEASE: "STOP_WRITE_RELEASE",
  STOP_WRITE_STATUS_READ: "STOP_WRITE_STATUS_READ",
  PAPER_RECONCILIATION_WRITE: "PAPER_RECONCILIATION_WRITE",
  PAPER_RECONCILIATION_READ: "PAPER_RECONCILIATION_READ",
  PAPER_RECONCILIATION_SIGNOFF: "PAPER_RECONCILIATION_SIGNOFF",
} as const;

export type AuthorizationAction =
  (typeof authorizationActionIds)[keyof typeof authorizationActionIds];

export const authorizationActionCatalog: Record<
  AuthorizationAction,
  {
    resourceKind:
      | "PATIENT"
      | "ENCOUNTER"
      | "APPOINTMENT"
      | "FOLLOW_UP"
      | "OBSERVATION"
      | "ALLERGY_INTOLERANCE"
      | "DRUG_CATALOG"
      | "CLINICAL_ERP_MAPPING"
      | "INVENTORY_STATUS"
      | "INVENTORY_REMINDER"
      | "BILLING"
      | "TODAY_TASK_BOARD"
      | "CLINIC_OPS_DEVICE"
      | "CLINIC_PROFILE"
      | "CLINIC_STAFF_ROSTER"
      | "CLINIC_WORKSPACE_CAPABILITY_SCOPE"
      | "STAFF_IDENTITY"
      | "SCRIBE_RUNTIME"
      | "PLATFORM_OPERATIONS"
      | "DISPLAY_PREFERENCES"
      | "PRESCRIPTION_SAFETY"
      | "PRESCRIPTION"
      | "DISPENSE"
      | "KNOWLEDGE_SOURCE"
      | "KNOWLEDGE_REFERENCE"
      | "INTERNAL_WORKSPACE"
      | "STOP_WRITE_LATCH";
    allowedRoles: readonly ClinicRole[];
    requiredQualification: ClinicalQualificationType | null;
  }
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
  [authorizationActionIds.PATIENT_CONFIRM_EXISTING]: {
    resourceKind: "PATIENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.ENCOUNTER_CREATE]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.ENCOUNTER_READ]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.ENCOUNTER_COMPLETE]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.APPOINTMENT_READ]: {
    resourceKind: "APPOINTMENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.APPOINTMENT_CREATE]: {
    resourceKind: "APPOINTMENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.APPOINTMENT_ARRIVE]: {
    resourceKind: "APPOINTMENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.APPOINTMENT_CANCEL]: {
    resourceKind: "APPOINTMENT",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.FOLLOW_UP_READ]: {
    resourceKind: "FOLLOW_UP",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.FOLLOW_UP_CREATE]: {
    resourceKind: "FOLLOW_UP",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.FOLLOW_UP_COMPLETE]: {
    resourceKind: "FOLLOW_UP",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.FOLLOW_UP_CANCEL]: {
    resourceKind: "FOLLOW_UP",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.VITAL_SIGN_READ]: {
    resourceKind: "OBSERVATION",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.VITAL_SIGN_WRITE]: {
    resourceKind: "OBSERVATION",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.VITAL_SIGN_CORRECT]: {
    resourceKind: "OBSERVATION",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.ALLERGY_READ]: {
    resourceKind: "ALLERGY_INTOLERANCE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.ALLERGY_RECORD_UNCONFIRMED]: {
    resourceKind: "ALLERGY_INTOLERANCE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.ALLERGY_VERIFY]: {
    resourceKind: "ALLERGY_INTOLERANCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.ALLERGY_CORRECT]: {
    resourceKind: "ALLERGY_INTOLERANCE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.CONDITION_CONFIRM]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.CLINICAL_HISTORY_READ]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.CLINICAL_SCRIBE_READ]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.CLINICAL_SCRIBE_CONTROL]: {
    resourceKind: "ENCOUNTER",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.PRESCRIPTION_SAFETY_EVALUATE]: {
    resourceKind: "PRESCRIPTION_SAFETY",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.MEDICATION_CANDIDATE_REQUEST]: {
    resourceKind: "PRESCRIPTION_SAFETY",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.PRESCRIPTION_DRAFT_READ]: {
    resourceKind: "PRESCRIPTION",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.PRESCRIPTION_DRAFT_WRITE]: {
    resourceKind: "PRESCRIPTION",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.PRESCRIPTION_DRAFT_DECLINE]: {
    resourceKind: "PRESCRIPTION",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.FORMAL_PRESCRIPTION_SIGN]: {
    resourceKind: "PRESCRIPTION",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.FORMAL_PRESCRIPTION_PRINT]: {
    resourceKind: "PRESCRIPTION",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.DISPENSE_VERIFY]: {
    resourceKind: "DISPENSE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.DISPENSE_LABEL_PRINT]: {
    resourceKind: "DISPENSE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.DISPENSE_LEAFLET_READ]: {
    resourceKind: "DISPENSE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.KNOWLEDGE_SOURCE_READ]: {
    resourceKind: "KNOWLEDGE_SOURCE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.PLATFORM_SOURCE_ADOPTION_READ]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.PLATFORM_SOURCE_ADOPTION_DECIDE]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.KNOWLEDGE_RELEASE_READ]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.DIAGNOSIS_CATALOG_STAGE]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DIAGNOSIS_CATALOG_READ]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.DIAGNOSIS_CATALOG_REVIEW]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.KNOWLEDGE_RELEASE_REVIEW]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.KNOWLEDGE_RELEASE_PUBLISH]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.KNOWLEDGE_CLINIC_FORMULA_AUTHOR]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.KNOWLEDGE_RETRIEVAL_READ]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.KNOWLEDGE_RETRIEVAL_INDEX]: {
    resourceKind: "KNOWLEDGE_REFERENCE",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
  },
  [authorizationActionIds.DRUG_CATALOG_READ]: {
    resourceKind: "DRUG_CATALOG",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DRUG_CATALOG_WRITE]: {
    resourceKind: "DRUG_CATALOG",
    allowedRoles: ["CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DRUG_INTAKE_READ]: {
    resourceKind: "INVENTORY_STATUS",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DRUG_INTAKE_WRITE]: {
    resourceKind: "INVENTORY_STATUS",
    allowedRoles: ["NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DRUG_SHELF_LOCATION_WRITE]: {
    resourceKind: "DRUG_CATALOG",
    allowedRoles: ["NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINICAL_DRUG_ERP_MAPPING_READ]: {
    resourceKind: "CLINICAL_ERP_MAPPING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINICAL_DRUG_ERP_MAPPING_WRITE]: {
    resourceKind: "CLINICAL_ERP_MAPPING",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.INVENTORY_STATUS_READ]: {
    resourceKind: "INVENTORY_STATUS",
    allowedRoles: ["DOCTOR"],
    requiredQualification: null,
  },
  [authorizationActionIds.INVENTORY_REMINDER_READ]: {
    resourceKind: "INVENTORY_REMINDER",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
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
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_CHARGE_POST]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_PAYMENT_RECORD]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_CHARGE_VOID]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_REFUND_RECORD]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_DAILY_SUMMARY_READ]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_OPENING_RECEIVABLE_IMPORT]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_EXPENSE_RECORD]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_EXPENSE_READ]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.BILLING_EXPENSE_VOID]: {
    resourceKind: "BILLING",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.TODAY_BOARD_READ]: {
    resourceKind: "TODAY_TASK_BOARD",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DEVICE_MAP_READ]: {
    resourceKind: "CLINIC_OPS_DEVICE",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.DEVICE_MAP_WRITE]: {
    resourceKind: "CLINIC_OPS_DEVICE",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PRINT_RETRY]: {
    resourceKind: "CLINIC_OPS_DEVICE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.BARCODE_SCAN]: {
    resourceKind: "CLINIC_OPS_DEVICE",
    allowedRoles: ["DOCTOR", "NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_PROFILE_READ]: {
    resourceKind: "CLINIC_PROFILE",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_MEDICAL_PROFILE_READ]: {
    resourceKind: "CLINIC_PROFILE",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_MEDICAL_PROFILE_MANAGE]: {
    resourceKind: "PLATFORM_OPERATIONS",
    allowedRoles: ["PLATFORM_ADMIN"],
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
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STAFF_SESSION_CREATE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STAFF_SESSION_SELF_REVOKE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STAFF_SESSION_REVOKE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.QUALIFICATION_VERIFY]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_ONBOARD]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CREDENTIAL_ROTATE]: {
    resourceKind: "STAFF_IDENTITY",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PROVIDER_SECRET_MANAGE]: {
    resourceKind: "SCRIBE_RUNTIME",
    allowedRoles: [],
    requiredQualification: null,
  },
  [authorizationActionIds.PROVIDER_SECRET_PLATFORM_MANAGE]: {
    resourceKind: "PLATFORM_OPERATIONS",
    allowedRoles: ["PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PROVIDER_CAPABILITY_STATUS_READ]: {
    resourceKind: "SCRIBE_RUNTIME",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_CAPABILITY_ASSIGN]: {
    resourceKind: "PLATFORM_OPERATIONS",
    allowedRoles: ["PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PLATFORM_TENANT_PROVISION]: {
    resourceKind: "PLATFORM_OPERATIONS",
    allowedRoles: ["PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PLATFORM_CLINIC_DIRECTORY_READ]: {
    resourceKind: "PLATFORM_OPERATIONS",
    allowedRoles: ["PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PLATFORM_CLINIC_LIFECYCLE_MANAGE]: {
    resourceKind: "PLATFORM_OPERATIONS",
    allowedRoles: ["PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.SCRIBE_CONSENT_MATERIAL_REGISTER]: {
    resourceKind: "SCRIBE_RUNTIME",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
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
  [authorizationActionIds.PLATFORM_ADMIN_WORKSPACE_READ]: {
    resourceKind: "INTERNAL_WORKSPACE",
    allowedRoles: ["PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.CLINIC_ADMIN_WORKSPACE_READ]: {
    resourceKind: "INTERNAL_WORKSPACE",
    allowedRoles: ["CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.NURSE_WORKSPACE_READ]: {
    resourceKind: "INTERNAL_WORKSPACE",
    allowedRoles: ["NURSE"],
    requiredQualification: null,
  },
  [authorizationActionIds.STOP_WRITE_LATCH]: {
    resourceKind: "STOP_WRITE_LATCH",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STOP_WRITE_READ_ONLY_TRANSITION]: {
    resourceKind: "STOP_WRITE_LATCH",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STOP_WRITE_RELEASE]: {
    resourceKind: "STOP_WRITE_LATCH",
    allowedRoles: ["DOCTOR", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.STOP_WRITE_STATUS_READ]: {
    resourceKind: "STOP_WRITE_LATCH",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PAPER_RECONCILIATION_WRITE]: {
    resourceKind: "STOP_WRITE_LATCH",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PAPER_RECONCILIATION_READ]: {
    resourceKind: "STOP_WRITE_LATCH",
    allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
    requiredQualification: null,
  },
  [authorizationActionIds.PAPER_RECONCILIATION_SIGNOFF]: {
    resourceKind: "STOP_WRITE_LATCH",
    allowedRoles: ["DOCTOR"],
    requiredQualification: "PHYSICIAN",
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
