import type { ClinicRole } from "../../domain/authorization-actions.js";
import {
  evaluateClinicOnboarding,
  evaluateCredentialRotation,
  evaluateQualificationActivation,
  expectedQualificationForRole,
} from "../../domain/identity-access.js";
import type {
  IdentityOnboardingRepository,
  OnboardedClinic,
  OnboardedClinicStaff,
  RotateCredentialInput,
  RotatedCredential,
  VerifiedStaffQualification,
  VerifyStaffQualificationInput,
} from "../../ports/identity-onboarding-repository.js";
import {
  IdentityOnboardingAuditWriteError,
  IdentityOnboardingConflictError,
} from "../../ports/identity-onboarding-repository.js";

interface StoredMember {
  userId: string;
  membershipId: string;
  role: ClinicRole;
  qualificationType: string | null;
  qualificationStatus: string | null;
  practitionerReference: string | null;
}

/**
 * Test-only onboarding store. It never reads request headers or client roles.
 */
export class InMemoryIdentityOnboardingRepository implements IdentityOnboardingRepository {
  readonly clinics = new Map<string, StoredMember[]>();
  readonly rotations = new Map<string, number>();
  failNextAudit = false;

  private key(tenantId: string, clinicId: string): string {
    return `${tenantId}\u0000${clinicId}`;
  }

  private maybeAudit(): void {
    if (this.failNextAudit) {
      this.failNextAudit = false;
      throw new IdentityOnboardingAuditWriteError();
    }
  }

  async clinicHasMembers(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<boolean> {
    return (
      (this.clinics.get(this.key(scope.tenantId, scope.clinicId)) ?? [])
        .length > 0
    );
  }

  async findLatestCredentialVersion(
    kind: RotateCredentialInput["kind"],
  ): Promise<number> {
    return this.rotations.get(kind) ?? 0;
  }

  async onboardClinic(input: {
    plan: import("../../domain/identity-access.js").ClinicOnboardingPlan;
    actorId: string;
    correlationId: string;
    at: Date;
  }): Promise<OnboardedClinic> {
    const evaluation = evaluateClinicOnboarding({
      tenantId: input.plan.tenantId,
      clinicId: input.plan.clinicId,
      staff: input.plan.staff,
      grantClinicAdminToPhysician: input.plan.grantClinicAdminToPhysician,
      clinicAlreadyOnboarded: await this.clinicHasMembers(input.plan),
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new IdentityOnboardingConflictError(evaluation.reason);
    }
    this.maybeAudit();
    const storedMembers: StoredMember[] = evaluation.plan.staff.map(
      (member) => ({
        userId: `user:${member.subject}`,
        membershipId: `membership:${member.subject}`,
        role: member.role,
        qualificationType: expectedQualificationForRole(member.role),
        qualificationStatus: "ACTIVE",
        practitionerReference: member.practitionerReference,
      }),
    );
    this.clinics.set(
      this.key(evaluation.plan.tenantId, evaluation.plan.clinicId),
      storedMembers,
    );
    const staff: OnboardedClinicStaff[] = storedMembers.map((member) => ({
      userId: member.userId,
      membershipId: member.membershipId,
      role: member.role,
      qualificationType:
        member.qualificationType as OnboardedClinicStaff["qualificationType"],
    }));
    return {
      tenantId: evaluation.plan.tenantId,
      clinicId: evaluation.plan.clinicId,
      staff,
    };
  }

  async verifyQualification(
    input: VerifyStaffQualificationInput,
  ): Promise<VerifiedStaffQualification> {
    const members =
      this.clinics.get(this.key(input.tenantId, input.clinicId)) ?? [];
    const target = members.find(
      (member) => member.userId === input.targetUserId,
    );
    if (!target) {
      throw new IdentityOnboardingConflictError("MEMBERSHIP_INACTIVE");
    }
    const evaluation = evaluateQualificationActivation({
      actorRoles: input.actorRoles,
      actorHasPhysician: input.actorHasPhysician,
      targetRole: target.role,
      requestedType: input.requestedType,
      practitionerReference: input.practitionerReference,
      alreadyActive: target.qualificationStatus === "ACTIVE",
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new IdentityOnboardingConflictError(evaluation.reason);
    }
    this.maybeAudit();
    target.qualificationType = evaluation.type;
    target.qualificationStatus = "ACTIVE";
    target.practitionerReference = evaluation.practitionerReference;
    return {
      qualificationId: `qualification:${target.membershipId}`,
      membershipId: target.membershipId,
      type: evaluation.type,
      practitionerReference: evaluation.practitionerReference,
    };
  }

  async rotateCredential(
    input: RotateCredentialInput,
  ): Promise<RotatedCredential> {
    const currentVersion = this.rotations.get(input.kind) ?? 0;
    const evaluation = evaluateCredentialRotation({
      kind: input.kind,
      currentVersion,
      nextVersion: input.nextVersion,
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new IdentityOnboardingConflictError(evaluation.reason);
    }
    this.maybeAudit();
    this.rotations.set(evaluation.kind, evaluation.nextVersion);
    return {
      kind: evaluation.kind,
      fromVersion: currentVersion,
      toVersion: evaluation.nextVersion,
    };
  }

  seedPendingDoctor(scope: {
    tenantId: string;
    clinicId: string;
    userId: string;
  }): void {
    const members =
      this.clinics.get(this.key(scope.tenantId, scope.clinicId)) ?? [];
    members.push({
      userId: scope.userId,
      membershipId: `membership:${scope.userId}`,
      role: "DOCTOR",
      qualificationType: null,
      qualificationStatus: null,
      practitionerReference: null,
    });
    this.clinics.set(this.key(scope.tenantId, scope.clinicId), members);
  }
}
