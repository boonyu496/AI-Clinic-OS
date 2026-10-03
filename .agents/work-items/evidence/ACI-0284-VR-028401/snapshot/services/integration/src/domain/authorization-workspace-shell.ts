import {
  authorizationActionIds,
  type AuthorizationAction,
  type ClinicRole,
} from "./authorization-actions.js";

export const internalWorkspaceIds = [
  "platform-admin",
  "clinic-admin",
  "doctor",
  "nurse",
] as const;

export type InternalWorkspaceId = (typeof internalWorkspaceIds)[number];

export interface InternalWorkspaceShell {
  workspaceId: InternalWorkspaceId;
  route: "/platform-admin" | "/clinic-admin" | "/doctor" | "/nurse";
  status: "PROTECTED_SHELL";
  businessPagesReady: false;
  containsPatientData: false;
  sourceOfTruth: "NOT_SYSTEM_OF_RECORD";
  allowedRoles: readonly ClinicRole[];
  forbiddenActs: readonly string[];
}

export const internalWorkspaceCatalog: Record<
  InternalWorkspaceId,
  {
    action: AuthorizationAction;
    shell: InternalWorkspaceShell;
  }
> = {
  "platform-admin": {
    action: authorizationActionIds.PLATFORM_ADMIN_WORKSPACE_READ,
    shell: {
      workspaceId: "platform-admin",
      route: "/platform-admin",
      status: "PROTECTED_SHELL",
      businessPagesReady: false,
      containsPatientData: false,
      sourceOfTruth: "NOT_SYSTEM_OF_RECORD",
      allowedRoles: ["PLATFORM_ADMIN"],
      forbiddenActs: [
        "VIEW_PATIENT_CLINICAL_CONTENT",
        "SELF_GRANT_PHYSICIAN_QUALIFICATION",
      ],
    },
  },
  "clinic-admin": {
    action: authorizationActionIds.CLINIC_ADMIN_WORKSPACE_READ,
    shell: {
      workspaceId: "clinic-admin",
      route: "/clinic-admin",
      status: "PROTECTED_SHELL",
      businessPagesReady: false,
      containsPatientData: false,
      sourceOfTruth: "NOT_SYSTEM_OF_RECORD",
      allowedRoles: ["CLINIC_ADMIN"],
      forbiddenActs: [
        "SIGN_CLINICAL_NOTE",
        "SIGN_DIAGNOSIS",
        "SIGN_PRESCRIPTION",
      ],
    },
  },
  doctor: {
    action: authorizationActionIds.DOCTOR_WORKSPACE_READ,
    shell: {
      workspaceId: "doctor",
      route: "/doctor",
      status: "PROTECTED_SHELL",
      businessPagesReady: false,
      containsPatientData: false,
      sourceOfTruth: "NOT_SYSTEM_OF_RECORD",
      allowedRoles: ["DOCTOR"],
      forbiddenActs: [
        "BYPASS_SAFETY_ENGINE",
        "SKIP_DISPENSE_SECOND_VERIFICATION",
        "SKIP_AUDIT",
        "MUTATE_STOCK_OUTSIDE_ERP",
      ],
    },
  },
  nurse: {
    action: authorizationActionIds.NURSE_WORKSPACE_READ,
    shell: {
      workspaceId: "nurse",
      route: "/nurse",
      status: "PROTECTED_SHELL",
      businessPagesReady: false,
      containsPatientData: false,
      sourceOfTruth: "NOT_SYSTEM_OF_RECORD",
      allowedRoles: ["NURSE"],
      forbiddenActs: [
        "SIGN_CLINICAL_NOTE",
        "SIGN_DIAGNOSIS",
        "SIGN_PRESCRIPTION",
      ],
    },
  },
};

export function getInternalWorkspaceShell(
  workspaceId: InternalWorkspaceId,
): InternalWorkspaceShell {
  return internalWorkspaceCatalog[workspaceId].shell;
}
