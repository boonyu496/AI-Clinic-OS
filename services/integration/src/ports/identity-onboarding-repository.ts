import type {
  ClinicalQualificationType,
  ClinicRole,
} from "../domain/authorization-actions.js";
import type { CredentialKind } from "../domain/identity-access.js";
import type { ClinicOnboardingPlan } from "../domain/identity-access.js";
import type { IdentityScope } from "../domain/identity-domain.js";

export class IdentityOnboardingAuditWriteError extends Error {
  constructor() {
    super("Identity onboarding audit write failed.");
    this.name = "IdentityOnboardingAuditWriteError";
  }
}

export class IdentityOnboardingConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityOnboardingConflictError";
  }
}

export interface OnboardedClinicStaff {
  userId: string;
  membershipId: string;
  role: ClinicRole;
  qualificationType: ClinicalQualificationType | null;
}

export interface OnboardedClinic {
  tenantId: string;
  clinicId: string;
  staff: readonly OnboardedClinicStaff[];
}

export interface VerifyStaffQualificationInput extends IdentityScope {
  actorId: string;
  actorRoles: readonly ClinicRole[];
  actorHasPhysician: boolean;
  targetUserId: string;
  requestedType: ClinicalQualificationType;
  practitionerReference: string;
  at: Date;
  correlationId: string;
}

export interface VerifiedStaffQualification {
  qualificationId: string;
  membershipId: string;
  type: ClinicalQualificationType;
  practitionerReference: string;
}

export interface RotateCredentialInput extends IdentityScope {
  kind: CredentialKind;
  nextVersion: number;
  actorId: string;
  correlationId: string;
}

export interface RotatedCredential {
  kind: CredentialKind;
  fromVersion: number;
  toVersion: number;
}

export interface IdentityOnboardingRepository {
  clinicHasMembers(scope: IdentityScope): Promise<boolean>;
  findLatestCredentialVersion(kind: CredentialKind): Promise<number>;
  onboardClinic(input: {
    plan: ClinicOnboardingPlan;
    actorId: string;
    correlationId: string;
    at: Date;
  }): Promise<OnboardedClinic>;
  verifyQualification(
    input: VerifyStaffQualificationInput,
  ): Promise<VerifiedStaffQualification>;
  rotateCredential(input: RotateCredentialInput): Promise<RotatedCredential>;
}
