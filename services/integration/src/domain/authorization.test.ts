import { describe, expect, it } from "vitest";
import {
  authorizationActionCatalog,
  authorizationActions,
  clinicRoles,
} from "./authorization-actions.js";
import {
  evaluateAuthorization,
  type AuthenticatedPrincipal,
  type ResourceScope,
} from "./authorization.js";
import { staffRoles } from "./staff-identity-lifecycle.js";

const scope: ResourceScope = { tenantId: "tenant-a", clinicId: "clinic-a" };

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
}

describe("authorization action catalog", () => {
  it("is the single complete registration source for all currently protected actions", () => {
    expect(authorizationActions).toEqual([
      "DOCTOR_WORKSPACE_READ",
      "CLINICAL_NOTE_DRAFT_READ",
      "CLINICAL_NOTE_DRAFT_WRITE",
      "CLINICAL_NOTE_CONFIRM",
      "CLINICAL_NOTE_CORRECT",
      "AI_DRAFT_GENERATE",
      "AI_DRAFT_READ",
      "AI_DRAFT_REVIEW",
      "AI_DRAFT_APPLY_TO_NOTE",
      "PATIENT_SEARCH",
      "PATIENT_CREATE",
      "PATIENT_CONFIRM_EXISTING",
      "ENCOUNTER_CREATE",
      "ENCOUNTER_READ",
      "ENCOUNTER_COMPLETE",
      "APPOINTMENT_READ",
      "APPOINTMENT_CREATE",
      "APPOINTMENT_ARRIVE",
      "APPOINTMENT_CANCEL",
      "FOLLOW_UP_READ",
      "FOLLOW_UP_CREATE",
      "FOLLOW_UP_COMPLETE",
      "FOLLOW_UP_CANCEL",
      "VITAL_SIGN_READ",
      "VITAL_SIGN_WRITE",
      "VITAL_SIGN_CORRECT",
      "ALLERGY_READ",
      "ALLERGY_RECORD_UNCONFIRMED",
      "ALLERGY_VERIFY",
      "ALLERGY_CORRECT",
      "CONDITION_CONFIRM",
      "CLINICAL_HISTORY_READ",
      "CLINICAL_SCRIBE_READ",
      "CLINICAL_SCRIBE_CONTROL",
      "PRESCRIPTION_SAFETY_EVALUATE",
      "MEDICATION_CANDIDATE_REQUEST",
      "PRESCRIPTION_DRAFT_READ",
      "PRESCRIPTION_DRAFT_WRITE",
      "PRESCRIPTION_DRAFT_DECLINE",
      "FORMAL_PRESCRIPTION_SIGN",
      "FORMAL_PRESCRIPTION_PRINT",
      "DISPENSE_VERIFY",
      "DISPENSE_LABEL_PRINT",
      "DISPENSE_LEAFLET_READ",
      "KNOWLEDGE_SOURCE_READ",
      "PLATFORM_SOURCE_ADOPTION_READ",
      "PLATFORM_SOURCE_ADOPTION_DECIDE",
      "KNOWLEDGE_RELEASE_READ",
      "DIAGNOSIS_CATALOG_STAGE",
      "DIAGNOSIS_CATALOG_READ",
      "DIAGNOSIS_CATALOG_REVIEW",
      "KNOWLEDGE_RELEASE_REVIEW",
      "KNOWLEDGE_RELEASE_PUBLISH",
      "KNOWLEDGE_CLINIC_FORMULA_AUTHOR",
      "KNOWLEDGE_RETRIEVAL_READ",
      "KNOWLEDGE_RETRIEVAL_INDEX",
      "DRUG_CATALOG_READ",
      "DRUG_CATALOG_WRITE",
      "DRUG_INTAKE_READ",
      "DRUG_INTAKE_WRITE",
      "DRUG_SHELF_LOCATION_WRITE",
      "CLINICAL_DRUG_ERP_MAPPING_READ",
      "CLINICAL_DRUG_ERP_MAPPING_WRITE",
      "INVENTORY_STATUS_READ",
      "INVENTORY_REMINDER_READ",
      "BILLING_SERVICE_ITEM_READ",
      "BILLING_CHARGE_CREATE",
      "BILLING_CHARGE_READ",
      "BILLING_CHARGE_POST",
      "BILLING_PAYMENT_RECORD",
      "BILLING_CHARGE_VOID",
      "BILLING_REFUND_RECORD",
      "BILLING_DAILY_SUMMARY_READ",
      "BILLING_OPENING_RECEIVABLE_IMPORT",
      "BILLING_EXPENSE_RECORD",
      "BILLING_EXPENSE_READ",
      "BILLING_EXPENSE_VOID",
      "TODAY_BOARD_READ",
      "DEVICE_MAP_READ",
      "DEVICE_MAP_WRITE",
      "PRINT_RETRY",
      "BARCODE_SCAN",
      "CLINIC_PROFILE_READ",
      "CLINIC_MEDICAL_PROFILE_READ",
      "CLINIC_MEDICAL_PROFILE_MANAGE",
      "CLINIC_STAFF_ROSTER_READ",
      "CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ",
      "STAFF_INVITATION_CREATE",
      "MFA_TOTP_MANAGE",
      "STAFF_SESSION_CREATE",
      "STAFF_SESSION_SELF_REVOKE",
      "STAFF_SESSION_REVOKE",
      "QUALIFICATION_VERIFY",
      "CLINIC_ONBOARD",
      "CREDENTIAL_ROTATE",
      "PROVIDER_SECRET_MANAGE",
      "PROVIDER_SECRET_PLATFORM_MANAGE",
      "PROVIDER_CAPABILITY_STATUS_READ",
      "CLINIC_CAPABILITY_ASSIGN",
      "PLATFORM_TENANT_PROVISION",
      "PLATFORM_CLINIC_DIRECTORY_READ",
      "PLATFORM_CLINIC_LIFECYCLE_MANAGE",
      "SCRIBE_CONSENT_MATERIAL_REGISTER",
      "DISPLAY_PREFERENCES_READ",
      "DISPLAY_PREFERENCES_WRITE",
      "PLATFORM_ADMIN_WORKSPACE_READ",
      "CLINIC_ADMIN_WORKSPACE_READ",
      "NURSE_WORKSPACE_READ",
      "STOP_WRITE_LATCH",
      "STOP_WRITE_READ_ONLY_TRANSITION",
      "STOP_WRITE_RELEASE",
      "STOP_WRITE_STATUS_READ",
      "PAPER_RECONCILIATION_WRITE",
      "PAPER_RECONCILIATION_READ",
      "PAPER_RECONCILIATION_SIGNOFF",
    ]);
    expect(Object.keys(authorizationActionCatalog)).toEqual(
      authorizationActions,
    );
  });

  it("declares doctor qualification only for physician-only actions", () => {
    expect(
      authorizationActionCatalog.DOCTOR_WORKSPACE_READ.requiredQualification,
    ).toBe("PHYSICIAN");
    expect(
      authorizationActionCatalog.CLINICAL_NOTE_DRAFT_WRITE
        .requiredQualification,
    ).toBe("PHYSICIAN");
    expect(
      authorizationActionCatalog.CLINICAL_NOTE_CONFIRM.requiredQualification,
    ).toBe("PHYSICIAN");
    expect(
      authorizationActionCatalog.CLINICAL_NOTE_CORRECT.requiredQualification,
    ).toBe("PHYSICIAN");
    for (const action of [
      "AI_DRAFT_GENERATE",
      "AI_DRAFT_READ",
      "AI_DRAFT_REVIEW",
      "AI_DRAFT_APPLY_TO_NOTE",
    ] as const) {
      expect(authorizationActionCatalog[action]).toEqual({
        resourceKind: "ENCOUNTER",
        allowedRoles: ["DOCTOR"],
        requiredQualification: "PHYSICIAN",
      });
    }
    expect(
      authorizationActionCatalog.PATIENT_CREATE.requiredQualification,
    ).toBeNull();
    expect(authorizationActionCatalog.ENCOUNTER_CREATE.allowedRoles).toEqual([
      "DOCTOR",
      "NURSE",
      "CLINIC_ADMIN",
    ]);
    expect(authorizationActionCatalog.ENCOUNTER_READ).toEqual({
      resourceKind: "ENCOUNTER",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.ALLERGY_VERIFY).toEqual({
      resourceKind: "ALLERGY_INTOLERANCE",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.CLINICAL_HISTORY_READ).toEqual({
      resourceKind: "ENCOUNTER",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    for (const action of [
      "CLINICAL_SCRIBE_READ",
      "CLINICAL_SCRIBE_CONTROL",
    ] as const) {
      expect(authorizationActionCatalog[action]).toEqual({
        resourceKind: "ENCOUNTER",
        allowedRoles: ["DOCTOR"],
        requiredQualification: "PHYSICIAN",
      });
    }
    expect(authorizationActionCatalog.PRESCRIPTION_SAFETY_EVALUATE).toEqual({
      resourceKind: "PRESCRIPTION_SAFETY",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.MEDICATION_CANDIDATE_REQUEST).toEqual({
      resourceKind: "PRESCRIPTION_SAFETY",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.PRESCRIPTION_DRAFT_WRITE).toEqual({
      resourceKind: "PRESCRIPTION",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.FORMAL_PRESCRIPTION_SIGN).toEqual({
      resourceKind: "PRESCRIPTION",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.FORMAL_PRESCRIPTION_PRINT).toEqual({
      resourceKind: "PRESCRIPTION",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DISPENSE_VERIFY).toEqual({
      resourceKind: "DISPENSE",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DISPENSE_LABEL_PRINT).toEqual({
      resourceKind: "DISPENSE",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DISPENSE_LEAFLET_READ).toEqual({
      resourceKind: "DISPENSE",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.KNOWLEDGE_SOURCE_READ).toEqual({
      resourceKind: "KNOWLEDGE_SOURCE",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.PLATFORM_SOURCE_ADOPTION_READ).toEqual({
      resourceKind: "KNOWLEDGE_REFERENCE",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.PLATFORM_SOURCE_ADOPTION_DECIDE).toEqual({
      resourceKind: "KNOWLEDGE_REFERENCE",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.KNOWLEDGE_RELEASE_REVIEW).toEqual({
      resourceKind: "KNOWLEDGE_REFERENCE",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.KNOWLEDGE_CLINIC_FORMULA_AUTHOR).toEqual({
      resourceKind: "KNOWLEDGE_REFERENCE",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.KNOWLEDGE_RETRIEVAL_READ).toEqual({
      resourceKind: "KNOWLEDGE_REFERENCE",
      allowedRoles: ["DOCTOR"],
      requiredQualification: "PHYSICIAN",
    });
    expect(authorizationActionCatalog.VITAL_SIGN_WRITE).toEqual({
      resourceKind: "OBSERVATION",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DRUG_CATALOG_READ).toEqual({
      resourceKind: "DRUG_CATALOG",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DRUG_CATALOG_WRITE).toEqual({
      resourceKind: "DRUG_CATALOG",
      allowedRoles: ["CLINIC_ADMIN", "PLATFORM_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DRUG_INTAKE_READ).toEqual({
      resourceKind: "INVENTORY_STATUS",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DRUG_INTAKE_WRITE).toEqual({
      resourceKind: "INVENTORY_STATUS",
      allowedRoles: ["NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DRUG_SHELF_LOCATION_WRITE).toEqual({
      resourceKind: "DRUG_CATALOG",
      allowedRoles: ["NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINICAL_DRUG_ERP_MAPPING_READ).toEqual({
      resourceKind: "CLINICAL_ERP_MAPPING",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINICAL_DRUG_ERP_MAPPING_WRITE).toEqual({
      resourceKind: "CLINICAL_ERP_MAPPING",
      allowedRoles: ["CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.INVENTORY_STATUS_READ).toEqual({
      resourceKind: "INVENTORY_STATUS",
      allowedRoles: ["DOCTOR"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.INVENTORY_REMINDER_READ).toEqual({
      resourceKind: "INVENTORY_REMINDER",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.BILLING_SERVICE_ITEM_READ).toEqual({
      resourceKind: "BILLING",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.BILLING_CHARGE_POST).toEqual({
      resourceKind: "BILLING",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.BILLING_PAYMENT_RECORD).toEqual({
      resourceKind: "BILLING",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.BILLING_REFUND_RECORD).toEqual({
      resourceKind: "BILLING",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.TODAY_BOARD_READ).toEqual({
      resourceKind: "TODAY_TASK_BOARD",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DEVICE_MAP_WRITE).toEqual({
      resourceKind: "CLINIC_OPS_DEVICE",
      allowedRoles: ["CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.PRINT_RETRY).toEqual({
      resourceKind: "CLINIC_OPS_DEVICE",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.BARCODE_SCAN).toEqual({
      resourceKind: "CLINIC_OPS_DEVICE",
      allowedRoles: ["DOCTOR", "NURSE"],
      requiredQualification: null,
    });
    expect(
      authorizationActionCatalog.BILLING_OPENING_RECEIVABLE_IMPORT,
    ).toEqual({
      resourceKind: "BILLING",
      allowedRoles: ["DOCTOR", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINIC_PROFILE_READ).toEqual({
      resourceKind: "CLINIC_PROFILE",
      allowedRoles: ["CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINIC_MEDICAL_PROFILE_READ).toEqual({
      resourceKind: "CLINIC_PROFILE",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINIC_MEDICAL_PROFILE_MANAGE).toEqual({
      resourceKind: "PLATFORM_OPERATIONS",
      allowedRoles: ["PLATFORM_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINIC_STAFF_ROSTER_READ).toEqual({
      resourceKind: "CLINIC_STAFF_ROSTER",
      allowedRoles: ["CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(
      authorizationActionCatalog.CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ,
    ).toEqual({
      resourceKind: "CLINIC_WORKSPACE_CAPABILITY_SCOPE",
      allowedRoles: ["CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.PROVIDER_SECRET_MANAGE).toEqual({
      resourceKind: "SCRIBE_RUNTIME",
      allowedRoles: [],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.PROVIDER_SECRET_PLATFORM_MANAGE).toEqual({
      resourceKind: "PLATFORM_OPERATIONS",
      allowedRoles: ["PLATFORM_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.PROVIDER_CAPABILITY_STATUS_READ).toEqual({
      resourceKind: "SCRIBE_RUNTIME",
      allowedRoles: ["CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINIC_CAPABILITY_ASSIGN).toEqual({
      resourceKind: "PLATFORM_OPERATIONS",
      allowedRoles: ["PLATFORM_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.SCRIBE_CONSENT_MATERIAL_REGISTER).toEqual(
      {
        resourceKind: "SCRIBE_RUNTIME",
        allowedRoles: ["DOCTOR"],
        requiredQualification: "PHYSICIAN",
      },
    );
    expect(authorizationActionCatalog.DISPLAY_PREFERENCES_READ).toEqual({
      resourceKind: "DISPLAY_PREFERENCES",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.DISPLAY_PREFERENCES_WRITE).toEqual({
      resourceKind: "DISPLAY_PREFERENCES",
      allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.PLATFORM_ADMIN_WORKSPACE_READ).toEqual({
      resourceKind: "INTERNAL_WORKSPACE",
      allowedRoles: ["PLATFORM_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.CLINIC_ADMIN_WORKSPACE_READ).toEqual({
      resourceKind: "INTERNAL_WORKSPACE",
      allowedRoles: ["CLINIC_ADMIN"],
      requiredQualification: null,
    });
    expect(authorizationActionCatalog.NURSE_WORKSPACE_READ).toEqual({
      resourceKind: "INTERNAL_WORKSPACE",
      allowedRoles: ["NURSE"],
      requiredQualification: null,
    });
  });
});

describe("evaluateAuthorization", () => {
  it("lets platform admin manage secrets and clinic admin read desensitized capability status only", () => {
    const clinicAdmin = doctorPrincipal({
      roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
      clinicalQualifications: [],
    });
    const platformAdmin = doctorPrincipal({
      roleAssignments: [{ role: "PLATFORM_ADMIN", ...scope, active: true }],
      clinicalQualifications: [],
    });
    const nurse = doctorPrincipal({
      roleAssignments: [{ role: "NURSE", ...scope, active: true }],
      clinicalQualifications: [],
    });
    expect(
      evaluateAuthorization({
        principal: clinicAdmin,
        action: "PROVIDER_SECRET_MANAGE",
        resourceScope: scope,
      }),
    ).toMatchObject({ outcome: "DENY" });
    expect(
      evaluateAuthorization({
        principal: clinicAdmin,
        action: "PROVIDER_SECRET_PLATFORM_MANAGE",
        resourceScope: scope,
      }),
    ).toMatchObject({ outcome: "DENY" });
    expect(
      evaluateAuthorization({
        principal: clinicAdmin,
        action: "PROVIDER_CAPABILITY_STATUS_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "PROVIDER_SECRET_PLATFORM_MANAGE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "CLINIC_CAPABILITY_ASSIGN",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "PATIENT_SEARCH",
        resourceScope: scope,
      }),
    ).toMatchObject({ outcome: "DENY" });
    expect(
      evaluateAuthorization({
        principal: nurse,
        action: "PROVIDER_SECRET_PLATFORM_MANAGE",
        resourceScope: scope,
      }),
    ).toMatchObject({ outcome: "DENY" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "SCRIBE_CONSENT_MATERIAL_REGISTER",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: clinicAdmin,
        action: "SCRIBE_CONSENT_MATERIAL_REGISTER",
        resourceScope: scope,
      }),
    ).toMatchObject({ outcome: "DENY" });
  });

  it("allows a qualified active doctor only in the matching clinic scope for physician-only actions", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
  });

  it("allows clinic staff to update their own display preferences without physician qualification", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "DISPLAY_PREFERENCES_WRITE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "DISPLAY_PREFERENCES_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          clinicMemberships: [
            { tenantId: "tenant-b", clinicId: "clinic-b", active: true },
          ],
        }),
        action: "DISPLAY_PREFERENCES_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "CLINIC_MEMBERSHIP_REQUIRED" });
  });

  it("denies an action without an explicit catalog entry", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "NOT_A_REGISTERED_ACTION",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ACTION_NOT_SUPPORTED" });
  });

  it("allows a qualified doctor to sign and denies nurse or unsigned doctor", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "FORMAL_PRESCRIPTION_SIGN",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "FORMAL_PRESCRIPTION_SIGN",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "FORMAL_PRESCRIPTION_SIGN",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("allows a doctor or nurse to verify dispense and denies clinic admin", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "DISPENSE_VERIFY",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "DISPENSE_VERIFY",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "DISPENSE_VERIFY",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: {
          id: "ai-1",
          roleAssignments: [],
          clinicMemberships: [{ ...scope, active: true }],
          clinicalQualifications: [],
        },
        action: "DISPENSE_VERIFY",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("lets clinic staff read drug ERP mappings and only clinic admin write them", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "CLINICAL_DRUG_ERP_MAPPING_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "CLINICAL_DRUG_ERP_MAPPING_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "FORMAL_PRESCRIPTION_SIGN",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("allows a doctor or nurse to print dispense labels and denies clinic admin", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "DISPENSE_LABEL_PRINT",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "DISPENSE_LEAFLET_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "DISPENSE_LABEL_PRINT",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: {
          id: "ai-1",
          roleAssignments: [],
          clinicMemberships: [{ ...scope, active: true }],
          clinicalQualifications: [],
        },
        action: "DISPENSE_LEAFLET_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("allows a doctor or nurse to read the clinic knowledge catalog and denies clinic admin", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "KNOWLEDGE_SOURCE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "KNOWLEDGE_SOURCE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "KNOWLEDGE_SOURCE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("allows only a qualified doctor to request L4 medication candidates", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "MEDICATION_CANDIDATE_REQUEST",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "MEDICATION_CANDIDATE_REQUEST",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "MEDICATION_CANDIDATE_REQUEST",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("allows only a qualified doctor to search clinic knowledge retrieval", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "KNOWLEDGE_RETRIEVAL_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "KNOWLEDGE_RETRIEVAL_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "KNOWLEDGE_RETRIEVAL_INDEX",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("allows only a qualified doctor to review or publish clinic knowledge releases", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "KNOWLEDGE_RELEASE_REVIEW",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "KNOWLEDGE_RELEASE_PUBLISH",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "KNOWLEDGE_RELEASE_REVIEW",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "KNOWLEDGE_RELEASE_PUBLISH",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("allows a doctor or nurse to print a signed prescription and denies clinic admin", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal(),
        action: "FORMAL_PRESCRIPTION_PRINT",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "FORMAL_PRESCRIPTION_PRINT",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "FORMAL_PRESCRIPTION_PRINT",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("keeps doctor role and physician qualification independent", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "CLINICAL_NOTE_DRAFT_WRITE",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });

    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
        }),
        action: "CLINICAL_NOTE_DRAFT_WRITE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });

    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
        }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });

    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "NURSE", ...scope, active: true }],
          clinicalQualifications: [
            { type: "REGISTERED_NURSE", ...scope, active: true },
          ],
        }),
        action: "CLINICAL_HISTORY_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });

    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
          clinicalQualifications: [],
        }),
        action: "CLINICAL_HISTORY_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });

    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "CLINICAL_HISTORY_READ",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("allows patient workflow roles without falsely requiring physician qualification", () => {
    for (const role of ["DOCTOR", "NURSE", "CLINIC_ADMIN"] as const) {
      for (const action of [
        "PATIENT_SEARCH",
        "PATIENT_CREATE",
        "PATIENT_CONFIRM_EXISTING",
        "ENCOUNTER_CREATE",
      ] as const) {
        expect(
          evaluateAuthorization({
            principal: doctorPrincipal({
              roleAssignments: [{ role, ...scope, active: true }],
              clinicalQualifications: [],
            }),
            action,
            resourceScope: scope,
          }),
        ).toEqual({ outcome: "ALLOW" });
      }
    }
  });

  it("denies missing or inactive role, membership, and physician qualification attributes", () => {
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ roleAssignments: [] }),
        action: "PATIENT_SEARCH",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });

    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          clinicMemberships: [{ ...scope, active: false }],
        }),
        action: "PATIENT_CREATE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "CLINIC_MEMBERSHIP_REQUIRED" });

    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({
          clinicalQualifications: [
            { type: "PHYSICIAN", ...scope, active: false },
          ],
        }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("denies mismatched tenant or clinic attributes even when all trusted attributes are active", () => {
    for (const resourceScope of [
      { tenantId: "tenant-b", clinicId: "clinic-a" },
      { tenantId: "tenant-a", clinicId: "clinic-b" },
    ]) {
      expect(
        evaluateAuthorization({
          principal: doctorPrincipal(),
          action: "PATIENT_SEARCH",
          resourceScope,
        }),
      ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    }
  });

  it("keeps the four internal workspace shells mutually exclusive", () => {
    const platformAdmin = doctorPrincipal({
      roleAssignments: [{ role: "PLATFORM_ADMIN", ...scope, active: true }],
      clinicalQualifications: [],
    });
    const nurse = doctorPrincipal({
      roleAssignments: [{ role: "NURSE", ...scope, active: true }],
      clinicalQualifications: [],
    });
    const clinicAdmin = doctorPrincipal({
      roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
      clinicalQualifications: [],
    });

    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "PLATFORM_ADMIN_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: clinicAdmin,
        action: "CLINIC_ADMIN_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: nurse,
        action: "NURSE_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });

    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "CLINICAL_HISTORY_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: nurse,
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: clinicAdmin,
        action: "NURSE_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: doctorPrincipal({ clinicalQualifications: [] }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: scope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "FORMAL_PRESCRIPTION_SIGN",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "STAFF_SESSION_CREATE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "STAFF_SESSION_SELF_REVOKE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "ALLOW" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "STAFF_SESSION_REVOKE",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(
      evaluateAuthorization({
        principal: platformAdmin,
        action: "PATIENT_SEARCH",
        resourceScope: scope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
    expect(clinicRoles).toContain("PLATFORM_ADMIN");
    expect(staffRoles).not.toContain("PLATFORM_ADMIN");
  });
});
