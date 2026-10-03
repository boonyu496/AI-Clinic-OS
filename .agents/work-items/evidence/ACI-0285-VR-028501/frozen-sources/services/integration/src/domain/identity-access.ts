import type {
  ClinicalQualificationType,
  ClinicRole,
} from "./authorization-actions.js";
import {
  hasExactScope,
  isActiveMembership,
  isActiveQualificationProjection,
  isActiveRoleAssignment,
  isActiveUser,
  type IdentityDomainSnapshot,
  type IdentityScope,
} from "./identity-domain.js";

const PRACTITIONER_ROLE_REFERENCE =
  /^PractitionerRole\/[A-Za-z0-9._-]{1,128}$/u;
const PHONE_LIKE = /(?:\+?86)?1[3-9]\d{9}/u;
const HTTPS_ISSUER =
  /^https:\/\/[A-Za-z0-9._:-]{3,200}(?:\/[A-Za-z0-9._~/-]*)?$/u;
const STABLE_SUBJECT = /^[A-Za-z0-9._:-]{3,256}$/u;

export const credentialKinds = [
  "MFA_ENCRYPTION_KEY",
  "OIDC_CLIENT_SECRET",
  "POSTGRES_PASSWORD",
] as const;

export type CredentialKind = (typeof credentialKinds)[number];

export type QualificationVerification =
  | { outcome: "VERIFIED"; type: ClinicalQualificationType }
  | { outcome: "REJECTED"; reason: QualificationVerificationReason };

export type QualificationVerificationReason =
  | "USER_INACTIVE"
  | "MEMBERSHIP_INACTIVE"
  | "QUALIFICATION_MISSING"
  | "QUALIFICATION_INACTIVE"
  | "SCOPE_MISMATCH";

export type ClinicOnboardingStaffRole = Extract<ClinicRole, "DOCTOR" | "NURSE">;

export interface ClinicOnboardingStaffMember {
  issuer: string;
  subject: string;
  role: ClinicOnboardingStaffRole;
  practitionerReference: string;
}

export interface ClinicOnboardingRequest {
  tenantId: string;
  clinicId: string;
  staff: readonly ClinicOnboardingStaffMember[];
  grantClinicAdminToPhysician?: boolean;
}

export type ClinicOnboardingRejectionReason =
  | "TENANT_OR_CLINIC_MISSING"
  | "PHYSICIAN_REQUIRED"
  | "NURSE_PHYSICIAN_FORBIDDEN"
  | "ADMIN_ONLY_STAFF_FORBIDDEN"
  | "IDENTITY_ANCHOR_MISSING"
  | "PRACTITIONER_REFERENCE_INVALID"
  | "NAME_OR_PHONE_USED_AS_IDENTITY"
  | "DUPLICATE_ISSUER_SUBJECT"
  | "CLINIC_ALREADY_ONBOARDED";

export interface ClinicOnboardingPlan {
  tenantId: string;
  clinicId: string;
  grantClinicAdminToPhysician: boolean;
  staff: readonly ClinicOnboardingStaffMember[];
}

export type ClinicOnboardingEvaluation =
  | { outcome: "ACCEPTABLE"; plan: ClinicOnboardingPlan }
  | { outcome: "REJECTED"; reason: ClinicOnboardingRejectionReason };

export type QualificationActivationRejectionReason =
  | "PHYSICIAN_ACTOR_REQUIRED"
  | "NURSE_PHYSICIAN_FORBIDDEN"
  | "ROLE_QUALIFICATION_MISMATCH"
  | "PRACTITIONER_REFERENCE_INVALID"
  | "NAME_OR_PHONE_USED_AS_IDENTITY"
  | "ALREADY_ACTIVE";

export type QualificationActivationEvaluation =
  | {
      outcome: "ACCEPTABLE";
      type: ClinicalQualificationType;
      practitionerReference: string;
    }
  | { outcome: "REJECTED"; reason: QualificationActivationRejectionReason };

export type CredentialRotationRejectionReason =
  "UNKNOWN_KIND" | "VERSION_NOT_MONOTONIC";

export type CredentialRotationEvaluation =
  | { outcome: "ACCEPTABLE"; kind: CredentialKind; nextVersion: number }
  | { outcome: "REJECTED"; reason: CredentialRotationRejectionReason };

export function expectedQualificationForRole(
  role: ClinicOnboardingStaffRole,
): ClinicalQualificationType {
  return role === "DOCTOR" ? "PHYSICIAN" : "REGISTERED_NURSE";
}

export function isPractitionerRoleReference(value: string): boolean {
  return PRACTITIONER_ROLE_REFERENCE.test(value.trim());
}

export function looksLikeNameOrPhoneIdentity(value: string): boolean {
  const trimmed = value.trim();
  return (
    PHONE_LIKE.test(trimmed.replaceAll(/[\s-]/gu, "")) ||
    /\p{Script=Han}/u.test(trimmed)
  );
}

function isStableOidcAnchor(issuer: string, subject: string): boolean {
  return (
    HTTPS_ISSUER.test(issuer.trim()) && STABLE_SUBJECT.test(subject.trim())
  );
}

/**
 * Named IdentityAndAccess API: a role is never enough for physician-only acts.
 * The snapshot must already carry a reviewed, in-scope, effective qualification.
 */
export function verifyQualification(input: {
  snapshot: IdentityDomainSnapshot;
  scope: IdentityScope;
  required: ClinicalQualificationType;
  at: Date;
}): QualificationVerification {
  if (!isActiveUser(input.snapshot.user)) {
    return { outcome: "REJECTED", reason: "USER_INACTIVE" };
  }

  const membership = input.snapshot.clinicMemberships.find(
    (item) =>
      hasExactScope(item, input.scope) && isActiveMembership(item, input.at),
  );
  if (!membership) {
    return { outcome: "REJECTED", reason: "MEMBERSHIP_INACTIVE" };
  }

  const projection = input.snapshot.qualificationProjections.find(
    (item) =>
      item.membershipId === membership.membershipId &&
      item.type === input.required &&
      hasExactScope(item, input.scope),
  );
  if (!projection) {
    return { outcome: "REJECTED", reason: "QUALIFICATION_MISSING" };
  }
  if (!isActiveQualificationProjection(projection, input.at)) {
    return { outcome: "REJECTED", reason: "QUALIFICATION_INACTIVE" };
  }
  if (
    !input.snapshot.roleAssignments.some(
      (assignment) =>
        assignment.membershipId === membership.membershipId &&
        hasExactScope(assignment, input.scope) &&
        isActiveRoleAssignment(assignment, input.at),
    )
  ) {
    return { outcome: "REJECTED", reason: "SCOPE_MISMATCH" };
  }

  return { outcome: "VERIFIED", type: input.required };
}

export function evaluateClinicOnboarding(
  input: ClinicOnboardingRequest & { clinicAlreadyOnboarded: boolean },
): ClinicOnboardingEvaluation {
  const tenantId = input.tenantId.trim();
  const clinicId = input.clinicId.trim();
  if (!tenantId || !clinicId) {
    return { outcome: "REJECTED", reason: "TENANT_OR_CLINIC_MISSING" };
  }
  if (
    looksLikeNameOrPhoneIdentity(tenantId) ||
    looksLikeNameOrPhoneIdentity(clinicId)
  ) {
    return { outcome: "REJECTED", reason: "NAME_OR_PHONE_USED_AS_IDENTITY" };
  }
  if (input.clinicAlreadyOnboarded) {
    return { outcome: "REJECTED", reason: "CLINIC_ALREADY_ONBOARDED" };
  }

  const physicians = input.staff.filter((member) => member.role === "DOCTOR");
  if (physicians.length < 1) {
    return { outcome: "REJECTED", reason: "PHYSICIAN_REQUIRED" };
  }

  const seen = new Set<string>();
  for (const member of input.staff) {
    if (member.role !== "DOCTOR" && member.role !== "NURSE") {
      return { outcome: "REJECTED", reason: "ADMIN_ONLY_STAFF_FORBIDDEN" };
    }
    if (!isStableOidcAnchor(member.issuer, member.subject)) {
      return { outcome: "REJECTED", reason: "IDENTITY_ANCHOR_MISSING" };
    }
    if (
      looksLikeNameOrPhoneIdentity(member.issuer) ||
      looksLikeNameOrPhoneIdentity(member.subject)
    ) {
      return { outcome: "REJECTED", reason: "NAME_OR_PHONE_USED_AS_IDENTITY" };
    }
    if (!isPractitionerRoleReference(member.practitionerReference)) {
      return { outcome: "REJECTED", reason: "PRACTITIONER_REFERENCE_INVALID" };
    }
    if (looksLikeNameOrPhoneIdentity(member.practitionerReference)) {
      return { outcome: "REJECTED", reason: "NAME_OR_PHONE_USED_AS_IDENTITY" };
    }
    const key = `${member.issuer}\u0000${member.subject}`;
    if (seen.has(key)) {
      return { outcome: "REJECTED", reason: "DUPLICATE_ISSUER_SUBJECT" };
    }
    seen.add(key);
  }

  return {
    outcome: "ACCEPTABLE",
    plan: {
      tenantId,
      clinicId,
      grantClinicAdminToPhysician: input.grantClinicAdminToPhysician !== false,
      staff: input.staff,
    },
  };
}

export function evaluateQualificationActivation(input: {
  actorRoles: readonly ClinicRole[];
  actorHasPhysician: boolean;
  targetRole: ClinicRole;
  requestedType: ClinicalQualificationType;
  practitionerReference: string;
  alreadyActive: boolean;
}): QualificationActivationEvaluation {
  if (input.alreadyActive) {
    return { outcome: "REJECTED", reason: "ALREADY_ACTIVE" };
  }
  if (input.targetRole === "NURSE" && input.requestedType === "PHYSICIAN") {
    return { outcome: "REJECTED", reason: "NURSE_PHYSICIAN_FORBIDDEN" };
  }
  if (
    (input.targetRole === "DOCTOR" && input.requestedType !== "PHYSICIAN") ||
    (input.targetRole === "NURSE" &&
      input.requestedType !== "REGISTERED_NURSE") ||
    (input.targetRole !== "DOCTOR" &&
      input.targetRole !== "NURSE" &&
      input.requestedType === "PHYSICIAN")
  ) {
    return { outcome: "REJECTED", reason: "ROLE_QUALIFICATION_MISMATCH" };
  }
  if (input.requestedType === "PHYSICIAN" && !input.actorHasPhysician) {
    return { outcome: "REJECTED", reason: "PHYSICIAN_ACTOR_REQUIRED" };
  }
  if (
    input.requestedType === "REGISTERED_NURSE" &&
    !input.actorHasPhysician &&
    !input.actorRoles.includes("CLINIC_ADMIN")
  ) {
    return { outcome: "REJECTED", reason: "PHYSICIAN_ACTOR_REQUIRED" };
  }
  if (!isPractitionerRoleReference(input.practitionerReference)) {
    return { outcome: "REJECTED", reason: "PRACTITIONER_REFERENCE_INVALID" };
  }
  if (looksLikeNameOrPhoneIdentity(input.practitionerReference)) {
    return { outcome: "REJECTED", reason: "NAME_OR_PHONE_USED_AS_IDENTITY" };
  }

  return {
    outcome: "ACCEPTABLE",
    type: input.requestedType,
    practitionerReference: input.practitionerReference.trim(),
  };
}

export function evaluateCredentialRotation(input: {
  kind: string;
  currentVersion: number;
  nextVersion: number;
}): CredentialRotationEvaluation {
  if (!credentialKinds.includes(input.kind as CredentialKind)) {
    return { outcome: "REJECTED", reason: "UNKNOWN_KIND" };
  }
  if (
    !Number.isInteger(input.currentVersion) ||
    !Number.isInteger(input.nextVersion) ||
    input.currentVersion < 0 ||
    input.nextVersion !== input.currentVersion + 1
  ) {
    return { outcome: "REJECTED", reason: "VERSION_NOT_MONOTONIC" };
  }

  return {
    outcome: "ACCEPTABLE",
    kind: input.kind as CredentialKind,
    nextVersion: input.nextVersion,
  };
}
