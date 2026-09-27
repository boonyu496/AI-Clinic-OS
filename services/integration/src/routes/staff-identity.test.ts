import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { AppError } from "../errors.js";
import { StaffIdentityPolicyPrincipalResolver } from "../adapters/construction/staff-identity-policy-principal-resolver.js";
import type {
  StaffIdentityLifecycleRepository,
  StaffInvitationRecord,
  StaffSessionRecord,
  StaffTotpRecord,
  IssueStaffInvitationInput,
  AcceptStaffInvitationInput,
  RegisterStaffSessionInput,
  RevokeStaffSessionInput,
  StartTotpEnrollmentInput,
  ConfirmTotpEnrollmentInput,
} from "../ports/staff-identity-lifecycle-repository.js";
import { StaffIdentityAuditWriteError } from "../ports/staff-identity-lifecycle-repository.js";
import type { WorkspaceAccessAuditRepository } from "../ports/workspace-access-audit-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { CookieResumePrincipalResolver } from "../adapters/construction/cookie-resume-principal-resolver.js";
import { InMemoryIdentityDomainRepository } from "../adapters/construction/in-memory-identity-domain-repository.js";
import {
  syntheticClinicMembership,
  syntheticIdentityDomainSnapshot,
  syntheticRoleAssignment,
  syntheticUser,
  syntheticVerifiedIdentity,
  SyntheticVerifiedIdentityResolver,
} from "../testing/synthetic-identity-fixtures.js";
import { InMemoryIdentityOnboardingRepository } from "../adapters/construction/in-memory-identity-onboarding-repository.js";

const apps: ReturnType<typeof buildApp>[] = [];
const MFA_KEY_HEX = "b".repeat(64);
const FIXED_NOW = new Date("2026-08-23T06:00:00Z");

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "staff-id-7",
};

function principal(
  role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN" | "PLATFORM_ADMIN",
  id = `${role.toLowerCase()}-1`,
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };

  return {
    id,
    authenticationIssuer: "https://idp.example.test",
    authenticationSessionId: `oidc-session:${id}`,
    authenticationExpiresAt: new Date("2026-08-23T12:00:00.000Z"),
    roleAssignments: [{ role, ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

function resolverFor(
  role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN" | "PLATFORM_ADMIN",
): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal(role)) };
}

function auditRepository(): WorkspaceAccessAuditRepository & {
  recordIdentityLifecycleEvent: ReturnType<typeof vi.fn>;
} {
  return {
    recordPatientHistoryRead: vi.fn().mockResolvedValue(undefined),
    recordAuthenticationEvent: vi.fn().mockResolvedValue(undefined),
    recordIdentityLifecycleEvent: vi.fn().mockResolvedValue(undefined),
  };
}

function inMemoryRepository(): StaffIdentityLifecycleRepository & {
  invitations: Map<string, StaffInvitationRecord>;
  sessions: Map<string, StaffSessionRecord>;
} {
  const invitations = new Map<string, StaffInvitationRecord>();
  const sessions = new Map<string, StaffSessionRecord>();
  const resumeHashes = new Map<string, string>();
  let totp: StaffTotpRecord | undefined;

  return {
    invitations,
    sessions,
    async issueInvitation(input: IssueStaffInvitationInput) {
      const record: StaffInvitationRecord = {
        id: `inv-${invitations.size + 1}`,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        email: input.email,
        role: input.role,
        invitationTokenHash: input.invitationTokenHash,
        status: "PENDING",
        invitedBy: input.invitedBy,
        createdAt: FIXED_NOW,
        expiresAt: input.expiresAt,
        acceptedAt: null,
        acceptedSubject: null,
      };
      invitations.set(record.id, record);

      return record;
    },
    async findInvitationByTokenHash(input) {
      return [...invitations.values()].find(
        (invitation) =>
          invitation.tenantId === input.tenantId &&
          invitation.clinicId === input.clinicId &&
          invitation.invitationTokenHash === input.tokenHash,
      );
    },
    async acceptInvitation(input: AcceptStaffInvitationInput) {
      const invitation = invitations.get(input.invitationId);
      if (!invitation || invitation.status !== "PENDING") {
        throw new Error("INVITATION_NOT_PENDING");
      }
      invitation.status = "ACCEPTED";
      invitation.acceptedAt = input.acceptedAt;
      invitation.acceptedSubject = input.subject;
      return {
        invitation,
        userId: `user:${input.subject}`,
        membershipId: `membership:${input.clinicId}`,
        roleAssignmentId: `role:${invitation.role}`,
      };
    },
    async registerSession(input: RegisterStaffSessionInput) {
      const record: StaffSessionRecord = {
        id: `sess-${sessions.size + 1}`,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        subjectId: input.subjectId,
        identitySessionHash: input.identitySessionHash,
        issuedAt: input.issuedAt,
        expiresAt: input.expiresAt,
        mfaVerifiedAt: input.mfaVerifiedAt,
        revokedAt: null,
        revokedReason: null,
        revokedBy: null,
      };
      sessions.set(record.id, record);
      if (input.resumeTokenHash) {
        resumeHashes.set(input.resumeTokenHash, record.id);
      }

      return record;
    },
    async findSessionByIdentitySessionHash(input) {
      return [...sessions.values()].find(
        (session) =>
          session.tenantId === input.tenantId &&
          session.clinicId === input.clinicId &&
          session.identitySessionHash === input.identitySessionHash,
      );
    },
    async findSessionByResumeTokenHash(input) {
      const sessionId = resumeHashes.get(input.resumeTokenHash);
      const session = sessionId ? sessions.get(sessionId) : undefined;
      return session?.tenantId === input.tenantId &&
        session.clinicId === input.clinicId
        ? session
        : undefined;
    },
    async findSessionById(input) {
      const session = sessions.get(input.id);
      return session?.tenantId === input.tenantId &&
        session.clinicId === input.clinicId
        ? session
        : undefined;
    },
    async revokeSessionWithAudit(input: RevokeStaffSessionInput) {
      const record = sessions.get(input.sessionId);
      if (!record || record.revokedAt) {
        throw new Error("SESSION_NOT_ACTIVE");
      }
      record.revokedAt = input.revokedAt;
      record.revokedReason = input.reason;
      record.revokedBy = input.revokedBy;

      return record;
    },
    async startTotpEnrollment(input: StartTotpEnrollmentInput) {
      totp = {
        id: "totp-1",
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        subjectId: input.subjectId,
        sealedSecret: input.sealedSecret,
        status: "PENDING_CONFIRMATION",
        createdAt: FIXED_NOW,
        confirmedAt: null,
        lastVerifiedAt: null,
      };

      return totp;
    },
    async confirmTotpEnrollmentWithAudit(input: ConfirmTotpEnrollmentInput) {
      if (
        !totp ||
        totp.id !== input.enrollmentId ||
        totp.status !== "PENDING_CONFIRMATION"
      ) {
        throw new Error("TOTP_ENROLLMENT_NOT_PENDING");
      }
      totp.status = "CONFIRMED";
      totp.confirmedAt = input.confirmedAt;
      totp.lastVerifiedAt = input.confirmedAt;

      return totp;
    },
    async findPendingTotpEnrollment() {
      return totp?.status === "PENDING_CONFIRMATION" ? totp : undefined;
    },
    async findConfirmedTotpEnrollment() {
      return totp?.status === "CONFIRMED" ? totp : undefined;
    },
  };
}

function buildStaffApp(overrides: Record<string, unknown> = {}) {
  const app = buildApp({
    staffIdentityRepository: inMemoryRepository(),
    principalResolver: resolverFor("CLINIC_ADMIN"),
    verifiedIdentityResolver: new SyntheticVerifiedIdentityResolver(
      syntheticVerifiedIdentity(),
    ),
    workspaceAccessAuditRepository: auditRepository(),
    mfaEncryptionKeyHex: MFA_KEY_HEX,
    now: () => FIXED_NOW,
    ...overrides,
  });
  apps.push(app);

  return app;
}

async function confirmTotpEnrollment(
  repository: StaffIdentityLifecycleRepository,
): Promise<string> {
  const app = buildStaffApp({
    staffIdentityRepository: repository,
    principalResolver: resolverFor("DOCTOR"),
  });
  const setup = await app.inject({
    method: "POST",
    url: "/v1/staff-identity/mfa/totp/setup",
    headers,
  });
  expect(setup.statusCode).toBe(200);
  const { totpCodeAt } = await import("../domain/staff-identity-lifecycle.js");
  const code = totpCodeAt(
    setup.json().data.secretBase32 as string,
    Math.floor(FIXED_NOW.getTime() / 30_000),
  );
  const confirmed = await app.inject({
    method: "POST",
    url: "/v1/staff-identity/mfa/totp/confirm",
    headers,
    payload: { code },
  });
  expect(confirmed.statusCode).toBe(200);
  return code;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("staff identity lifecycle API", () => {
  it("issues a single-use invitation for a clinic admin", async () => {
    const sharedRepository = inMemoryRepository();
    const app = buildStaffApp({
      staffIdentityRepository: sharedRepository,
    });

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations",
      headers,
      payload: { email: "nurse@example.test", role: "NURSE" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.inviteToken).toBeTruthy();
    expect(body.correlationId).toBe("staff-id-7");

    // The invitee accepts once...
    const acceptApp = buildStaffApp({
      staffIdentityRepository: sharedRepository,
      principalResolver: resolverFor("NURSE"),
    });
    const accepted = await acceptApp.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations/accept",
      headers,
      payload: { token: body.data.inviteToken },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().data.status).toBe("ACCEPTED");

    // ...and replaying the same token is rejected.
    const replay = await acceptApp.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations/accept",
      headers,
      payload: { token: body.data.inviteToken },
    });
    expect(replay.statusCode).toBe(409);
    expect(replay.json()).toMatchObject({
      error: { code: "INVITATION_ALREADY_USED" },
    });
  });

  it("binds an invitation to a verified OIDC subject before that subject has a staff principal", async () => {
    const sharedRepository = inMemoryRepository();
    const adminApp = buildStaffApp({
      staffIdentityRepository: sharedRepository,
    });
    const issued = await adminApp.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations",
      headers,
      payload: { email: "new-doctor@example.test", role: "DOCTOR" },
    });

    const acceptApp = buildStaffApp({
      staffIdentityRepository: sharedRepository,
      principalResolver: {
        resolve: vi
          .fn()
          .mockRejectedValue(
            new AppError(
              401,
              "AUTHENTICATION_REQUIRED",
              "The invited subject is not provisioned yet.",
            ),
          ),
      },
      verifiedIdentityResolver: new SyntheticVerifiedIdentityResolver(
        syntheticVerifiedIdentity({ subject: "new-doctor-subject" }),
      ),
    });
    const accepted = await acceptApp.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations/accept",
      headers,
      payload: { token: issued.json().data.inviteToken },
    });

    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().data.status).toBe("ACCEPTED");
    expect([...sharedRepository.invitations.values()][0]?.acceptedSubject).toBe(
      "new-doctor-subject",
    );
  });

  it("denies invitation creation to non-admin roles", async () => {
    const app = buildStaffApp({ principalResolver: resolverFor("NURSE") });

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations",
      headers,
      payload: { email: "doctor@example.test", role: "DOCTOR" },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "STAFF_IDENTITY_FORBIDDEN" },
    });
  });

  it("rejects an invitation token that belongs to another clinic scope", async () => {
    const adminApp = buildStaffApp();
    const issued = await adminApp.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations",
      headers,
      payload: { email: "doctor@example.test", role: "DOCTOR" },
    });

    // A fully authorized principal of another clinic in the same tenant.
    const otherScope = { tenantId: "tenant-a", clinicId: "clinic-b" };
    const otherClinicApp = buildStaffApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "admin-2",
          roleAssignments: [
            { role: "CLINIC_ADMIN", ...otherScope, active: true },
          ],
          clinicMemberships: [{ ...otherScope, active: true }],
          clinicalQualifications: [],
        } satisfies AuthenticatedPrincipal),
      },
    });
    const response = await otherClinicApp.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations/accept",
      headers: { ...headers, "x-clinic-id": "clinic-b" },
      payload: { token: issued.json().data.inviteToken },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: "INVITATION_NOT_FOUND" },
    });
  });

  it("enrolls and confirms TOTP with a valid code and rejects a wrong code", async () => {
    const app = buildStaffApp({ principalResolver: resolverFor("DOCTOR") });

    const setup = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/mfa/totp/setup",
      headers,
    });
    expect(setup.statusCode).toBe(200);
    const secretBase32 = setup.json().data.secretBase32 as string;

    // Derive the expected code from the returned secret at fixed time.
    const { totpCodeAt } =
      await import("../domain/staff-identity-lifecycle.js");
    const counter = Math.floor(FIXED_NOW.getTime() / 30_000);
    const goodCode = totpCodeAt(secretBase32, counter);

    // A wrong code is rejected without confirming the enrollment.
    const badConfirm = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/mfa/totp/confirm",
      headers,
      payload: { code: "000000" },
    });
    expect(badConfirm.statusCode).toBe(400);
    expect(badConfirm.json()).toMatchObject({
      error: { code: "MFA_CODE_INVALID" },
    });

    const confirm = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/mfa/totp/confirm",
      headers,
      payload: { code: goodCode },
    });
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json().data.status).toBe("CONFIRMED");
  });

  it("refuses MFA enrollment when no server-side encryption key is configured", async () => {
    const app = buildStaffApp({ mfaEncryptionKeyHex: undefined });

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/mfa/totp/setup",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "MFA_ENCRYPTION_UNCONFIGURED" },
    });
  });

  it("registers an unregistered OIDC session only through the dedicated bootstrap route", async () => {
    const repository = inMemoryRepository();
    const verifiedPrincipalResolver = resolverFor("CLINIC_ADMIN");
    const policyResolver = new StaffIdentityPolicyPrincipalResolver(
      verifiedPrincipalResolver,
      repository,
      { mfaEnforcementEnabled: false, clock: () => FIXED_NOW },
    );
    const app = buildStaffApp({
      staffIdentityRepository: repository,
      principalResolver: policyResolver,
      staffSessionBootstrapPrincipalResolver: verifiedPrincipalResolver,
    });

    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);
    expect(String(issued.headers["set-cookie"] ?? "")).toContain(
      "clinic_staff_session=",
    );
    expect(JSON.stringify(issued.json())).not.toContain(
      "clinic_staff_session=",
    );

    const current = await app.inject({
      method: "GET",
      url: "/v1/staff-identity/sessions/current",
      headers,
    });
    expect(current.statusCode).toBe(200);
    expect(current.json().data.status).toBe("ACTIVE");
    expect(current.json().data.workspaceRole).toBe("CLINIC_ADMIN");
    expect(issued.json().data.workspaceRole).toBe("CLINIC_ADMIN");
  });

  it("restores GET current from the HttpOnly cookie without a bearer", async () => {
    const repository = inMemoryRepository();
    const oidcResolver = resolverFor("CLINIC_ADMIN");
    const cookieResume = new CookieResumePrincipalResolver(
      {
        resolve: vi
          .fn()
          .mockRejectedValue(
            new AppError(401, "AUTHENTICATION_REQUIRED", "需要有效身份认证。"),
          ),
      },
      repository,
      new InMemoryIdentityDomainRepository([
        syntheticIdentityDomainSnapshot({
          user: syntheticUser({ userId: "clinic_admin-1" }),
          clinicMemberships: [
            syntheticClinicMembership({
              userId: "clinic_admin-1",
              tenantId: "tenant-a",
              clinicId: "clinic-a",
            }),
          ],
          roleAssignments: [
            syntheticRoleAssignment({
              tenantId: "tenant-a",
              clinicId: "clinic-a",
              role: "CLINIC_ADMIN",
            }),
          ],
        }),
      ]),
      { mfaEnforcementEnabled: false, clock: () => FIXED_NOW },
    );
    const app = buildStaffApp({
      staffIdentityRepository: repository,
      principalResolver: cookieResume,
      staffSessionBootstrapPrincipalResolver: oidcResolver,
    });

    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);
    const cookieHeader = String(issued.headers["set-cookie"] ?? "");
    const cookieMatch = cookieHeader.match(/clinic_staff_session=([^;]+)/u);
    expect(cookieMatch?.[1]).toBeTruthy();

    const restored = await app.inject({
      method: "GET",
      url: "/v1/staff-identity/sessions/current",
      headers: {
        ...headers,
        cookie: `clinic_staff_session=${cookieMatch?.[1]}`,
      },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().data).toMatchObject({
      status: "ACTIVE",
      workspaceRole: "CLINIC_ADMIN",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
    });
    expect(JSON.stringify(restored.json())).not.toContain(
      cookieMatch?.[1] ?? "missing",
    );

    const revoked = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions/current/revoke",
      headers: {
        ...headers,
        cookie: `clinic_staff_session=${cookieMatch?.[1]}`,
      },
    });
    expect(revoked.statusCode).toBe(200);
    expect(String(revoked.headers["set-cookie"] ?? "")).toContain("Max-Age=0");

    const afterRevoke = await app.inject({
      method: "GET",
      url: "/v1/staff-identity/sessions/current",
      headers: {
        ...headers,
        cookie: `clinic_staff_session=${cookieMatch?.[1]}`,
      },
    });
    expect(afterRevoke.statusCode).toBe(401);
    expect(afterRevoke.json()).toMatchObject({
      error: { code: "SESSION_REVOKED" },
    });
  });

  it("returns NURSE workspaceRole for a nurse session and does not default to DOCTOR", async () => {
    const app = buildStaffApp({ principalResolver: resolverFor("NURSE") });

    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);
    expect(issued.json().data.workspaceRole).toBe("NURSE");
    expect(issued.json().data).not.toHaveProperty("sessionToken");

    const current = await app.inject({
      method: "GET",
      url: "/v1/staff-identity/sessions/current",
      headers,
    });
    expect(current.statusCode).toBe(200);
    expect(current.json().data.workspaceRole).toBe("NURSE");
  });

  it("enrolls the same platform-admin identity and enforces MFA before its GLOBAL session", async () => {
    const repository = inMemoryRepository();
    const admin = principal("PLATFORM_ADMIN");
    admin.roleAssignments = [
      {
        role: "PLATFORM_ADMIN",
        tenantId: "GLOBAL",
        clinicId: "GLOBAL",
        active: true,
      },
    ];
    admin.clinicMemberships = [
      { tenantId: "GLOBAL", clinicId: "GLOBAL", active: true },
    ];
    const app = buildStaffApp({
      staffIdentityRepository: repository,
      principalResolver: { resolve: vi.fn().mockResolvedValue(admin) },
      mfaEnforcementEnabled: true,
    });
    const scoped = {
      ...headers,
      "x-tenant-id": "GLOBAL",
      "x-clinic-id": "GLOBAL",
    };
    const enroll = vi.spyOn(repository, "startTotpEnrollment");
    const register = vi.spyOn(repository, "registerSession");
    const setup = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/mfa/totp/setup",
      headers: scoped,
    });
    expect(setup.statusCode).toBe(200);
    expect(enroll).toHaveBeenCalledWith(
      expect.objectContaining({
        subjectId: admin.id,
        tenantId: "GLOBAL",
        clinicId: "GLOBAL",
      }),
    );
    const { totpCodeAt } =
      await import("../domain/staff-identity-lifecycle.js");
    const good = totpCodeAt(
      setup.json().data.secretBase32 as string,
      Math.floor(FIXED_NOW.getTime() / 30000),
    );
    const bad = good === "000000" ? "999999" : "000000";
    const confirmed = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/mfa/totp/confirm",
      headers: scoped,
      payload: { code: good },
    });
    expect(confirmed.statusCode).toBe(200);
    const missing = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers: scoped,
    });
    expect(missing.statusCode).toBe(401);
    expect(missing.json().error.code).toBe("MFA_CHALLENGE_REQUIRED");
    const invalid = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers: scoped,
      payload: { mfaCode: bad },
    });
    expect(invalid.statusCode).toBe(401);
    expect(invalid.json().error.code).toBe("MFA_CODE_INVALID");
    expect(register).not.toHaveBeenCalled();
    const valid = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers: scoped,
      payload: { mfaCode: good },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json().data).toMatchObject({
      workspaceRole: "PLATFORM_ADMIN",
      tenantId: "GLOBAL",
      clinicId: "GLOBAL",
    });
    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({
        subjectId: admin.id,
        tenantId: "GLOBAL",
        clinicId: "GLOBAL",
        mfaVerifiedAt: FIXED_NOW,
      }),
    );
  });

  it("rejects platform-admin MFA enrollment outside its exact membership scope", async () => {
    const repository = inMemoryRepository();
    const enroll = vi.spyOn(repository, "startTotpEnrollment");
    const app = buildStaffApp({
      staffIdentityRepository: repository,
      principalResolver: resolverFor("PLATFORM_ADMIN"),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/mfa/totp/setup",
      headers: { ...headers, "x-tenant-id": "other-tenant" },
    });
    expect(response.statusCode).toBe(403);
    expect(enroll).not.toHaveBeenCalled();
  });

  it("returns PLATFORM_ADMIN workspaceRole for a platform-admin-only session", async () => {
    const app = buildStaffApp({
      principalResolver: resolverFor("PLATFORM_ADMIN"),
    });

    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);
    expect(issued.json().data.workspaceRole).toBe("PLATFORM_ADMIN");
    expect(issued.json().data).not.toHaveProperty("sessionToken");

    const current = await app.inject({
      method: "GET",
      url: "/v1/staff-identity/sessions/current",
      headers,
    });
    expect(current.statusCode).toBe(200);
    expect(current.json().data.workspaceRole).toBe("PLATFORM_ADMIN");
  });

  it("returns operatorDisplayName from the identity domain and does not invent a name", async () => {
    const named = principal("DOCTOR");
    named.displayName = "张医生";
    const app = buildStaffApp({
      principalResolver: { resolve: vi.fn().mockResolvedValue(named) },
    });

    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);
    expect(issued.json().data.operatorDisplayName).toBe("张医生");
    expect(issued.json().data.workspaceRole).toBe("DOCTOR");

    const unnamed = await buildStaffApp({
      principalResolver: resolverFor("DOCTOR"),
    }).inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(unnamed.statusCode).toBe(200);
    expect(unnamed.json().data).not.toHaveProperty("operatorDisplayName");
  });

  it("fails session creation closed when MFA is enabled without a confirmed enrollment", async () => {
    const app = buildStaffApp({ mfaEnforcementEnabled: true });

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
      payload: { mfaCode: "123456" },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: { code: "MFA_REQUIRED" },
    });
  });

  it("requires and verifies a fresh TOTP challenge before creating an MFA session", async () => {
    const repository = inMemoryRepository();
    const code = await confirmTotpEnrollment(repository);
    const app = buildStaffApp({
      staffIdentityRepository: repository,
      mfaEnforcementEnabled: true,
    });

    const missing = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(missing.statusCode).toBe(401);
    expect(missing.json()).toMatchObject({
      error: { code: "MFA_CHALLENGE_REQUIRED" },
    });

    const wrong = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
      payload: { mfaCode: "000000" },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({
      error: { code: "MFA_CODE_INVALID" },
    });

    const created = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
      payload: { mfaCode: code },
    });
    expect(created.statusCode).toBe(200);
    expect([...repository.sessions.values()][0]).toMatchObject({
      issuedAt: FIXED_NOW,
      mfaVerifiedAt: FIXED_NOW,
    });
  });

  it("fails session creation closed when MFA encryption is unavailable", async () => {
    const repository = inMemoryRepository();
    const code = await confirmTotpEnrollment(repository);
    const app = buildStaffApp({
      staffIdentityRepository: repository,
      mfaEnforcementEnabled: true,
      mfaEncryptionKeyHex: undefined,
    });

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
      payload: { mfaCode: code },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "MFA_ENCRYPTION_UNCONFIGURED" },
    });
  });

  it("rejects a revoked session on the next protected check even with the original bearer token", async () => {
    const app = buildStaffApp();
    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);
    const { sessionId } = issued.json().data;
    expect(issued.json().data).not.toHaveProperty("sessionToken");

    const active = await app.inject({
      method: "GET",
      url: "/v1/staff-identity/sessions/current",
      headers,
    });
    expect(active.statusCode).toBe(200);
    expect(active.json().data.status).toBe("ACTIVE");

    const revoke = await app.inject({
      method: "POST",
      url: `/v1/staff-identity/sessions/${sessionId}/revoke`,
      headers,
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json().data.status).toBe("REVOKED");

    const afterRevoke = await app.inject({
      method: "GET",
      url: "/v1/staff-identity/sessions/current",
      headers,
    });
    expect(afterRevoke.statusCode).toBe(401);
    expect(afterRevoke.json()).toMatchObject({
      error: { code: "SESSION_REVOKED" },
    });
  });

  it("lets a staff member revoke only the current server session on logout", async () => {
    const repository = inMemoryRepository();
    const app = buildStaffApp({
      staffIdentityRepository: repository,
      principalResolver: resolverFor("DOCTOR"),
    });
    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions/current/revoke",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe("REVOKED");
    expect([...repository.sessions.values()][0]).toMatchObject({
      subjectId: "doctor-1",
      revokedReason: "SELF_LOGOUT",
      revokedBy: "doctor-1",
    });
  });

  it("fails closed with a structured error when the identity audit write rejects", async () => {
    const repository = inMemoryRepository();
    repository.issueInvitation = vi
      .fn()
      .mockRejectedValue(new StaffIdentityAuditWriteError());
    const app = buildStaffApp({ staffIdentityRepository: repository });

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations",
      headers,
      payload: { email: "nurse@example.test", role: "NURSE" },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUDIT_WRITE_FAILED",
        correlationId: "staff-id-7",
        retryable: true,
      },
    });
  });

  it("fails closed when the session registration audit write rejects", async () => {
    const repository = inMemoryRepository();
    repository.registerSession = vi
      .fn()
      .mockRejectedValue(new StaffIdentityAuditWriteError());
    const app = buildStaffApp({ staffIdentityRepository: repository });

    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUDIT_WRITE_FAILED",
        correlationId: "staff-id-7",
        retryable: true,
      },
    });
  });

  it("fails closed when the session revocation audit write rejects", async () => {
    const repository = inMemoryRepository();
    const app = buildStaffApp({ staffIdentityRepository: repository });
    const issued = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
    });
    expect(issued.statusCode).toBe(200);
    repository.revokeSessionWithAudit = vi
      .fn()
      .mockRejectedValue(new StaffIdentityAuditWriteError());

    const response = await app.inject({
      method: "POST",
      url: `/v1/staff-identity/sessions/${issued.json().data.sessionId}/revoke`,
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUDIT_WRITE_FAILED",
        correlationId: "staff-id-7",
        retryable: true,
      },
    });
  });

  it.each(["DOCTOR", "PLATFORM_ADMIN"] as const)(
    "fails closed when %s TOTP setup audit write rejects",
    async (role) => {
      const repository = inMemoryRepository();
      repository.startTotpEnrollment = vi
        .fn()
        .mockRejectedValue(new StaffIdentityAuditWriteError());
      const app = buildStaffApp({
        staffIdentityRepository: repository,
        principalResolver: resolverFor(role),
      });

      const response = await app.inject({
        method: "POST",
        url: "/v1/staff-identity/mfa/totp/setup",
        headers,
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: {
          code: "AUDIT_WRITE_FAILED",
          correlationId: "staff-id-7",
          retryable: true,
        },
      });
    },
  );

  it.each(["DOCTOR", "PLATFORM_ADMIN"] as const)(
    "fails closed when %s TOTP confirmation audit write rejects",
    async (role) => {
      const repository = inMemoryRepository();
      const app = buildStaffApp({
        staffIdentityRepository: repository,
        principalResolver: resolverFor(role),
      });
      const setup = await app.inject({
        method: "POST",
        url: "/v1/staff-identity/mfa/totp/setup",
        headers,
      });
      expect(setup.statusCode).toBe(200);
      const { totpCodeAt } =
        await import("../domain/staff-identity-lifecycle.js");
      const code = totpCodeAt(
        setup.json().data.secretBase32 as string,
        Math.floor(FIXED_NOW.getTime() / 30_000),
      );
      repository.confirmTotpEnrollmentWithAudit = vi
        .fn()
        .mockRejectedValue(new StaffIdentityAuditWriteError());

      const response = await app.inject({
        method: "POST",
        url: "/v1/staff-identity/mfa/totp/confirm",
        headers,
        payload: { code },
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: {
          code: "AUDIT_WRITE_FAILED",
          correlationId: "staff-id-7",
          retryable: true,
        },
      });
    },
  );

  it("bootstraps an empty clinic for the verified physician and denies a nurse signing path", async () => {
    const onboarding = new InMemoryIdentityOnboardingRepository();
    const app = buildStaffApp({
      identityOnboardingRepository: onboarding,
      identityOnboardingBootstrapEnabled: true,
    });

    const denied = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/clinics/onboard",
      headers,
      payload: {
        staff: [
          {
            issuer: "https://synthetic-idp.example.test",
            subject: "other-doctor",
            role: "DOCTOR",
            practitionerReference: "PractitionerRole/other-doctor",
          },
        ],
      },
    });
    expect(denied.statusCode).toBe(403);

    const onboarded = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/clinics/onboard",
      headers,
      payload: {
        staff: [
          {
            issuer: "https://synthetic-idp.example.test",
            subject: "synthetic-subject-1",
            role: "DOCTOR",
            practitionerReference: "PractitionerRole/synthetic-subject-1",
          },
        ],
      },
    });
    expect(onboarded.statusCode).toBe(200);
    expect(onboarded.json().data.staff[0]).toMatchObject({
      role: "DOCTOR",
      qualificationType: "PHYSICIAN",
    });

    const nurseApp = buildStaffApp({
      identityOnboardingRepository: onboarding,
      principalResolver: resolverFor("NURSE"),
    });
    const nurseVerify = await nurseApp.inject({
      method: "POST",
      url: "/v1/staff-identity/qualifications/verify",
      headers,
      payload: {
        targetUserId: "user:synthetic-subject-1",
        requestedType: "PHYSICIAN",
        practitionerReference: "PractitionerRole/synthetic-subject-1",
      },
    });
    expect(nurseVerify.statusCode).toBe(403);
    expect(nurseVerify.json().error.code).toBe("STAFF_IDENTITY_FORBIDDEN");
  });

  it("lets a physician verify another doctor and rejects secret material on rotation", async () => {
    const onboarding = new InMemoryIdentityOnboardingRepository();
    onboarding.seedPendingDoctor({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      userId: "doctor-2",
    });
    const physician = principal("DOCTOR");
    physician.clinicalQualifications = [
      {
        type: "PHYSICIAN",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
      },
    ];
    const app = buildStaffApp({
      identityOnboardingRepository: onboarding,
      principalResolver: { resolve: vi.fn().mockResolvedValue(physician) },
    });

    const verified = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/qualifications/verify",
      headers,
      payload: {
        targetUserId: "doctor-2",
        requestedType: "PHYSICIAN",
        practitionerReference: "PractitionerRole/doctor-2",
      },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().data.type).toBe("PHYSICIAN");
  });

  it("records a monotonic credential rotation without accepting secret bytes", async () => {
    const onboarding = new InMemoryIdentityOnboardingRepository();
    const app = buildStaffApp({
      identityOnboardingRepository: onboarding,
      principalResolver: resolverFor("CLINIC_ADMIN"),
    });
    const secretRejected = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/credentials/rotate",
      headers,
      payload: {
        kind: "MFA_ENCRYPTION_KEY",
        nextVersion: 1,
        secret: "should-not-be-accepted",
      },
    });
    expect(secretRejected.statusCode).toBe(400);

    const rotated = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/credentials/rotate",
      headers,
      payload: { kind: "OIDC_CLIENT_SECRET", nextVersion: 1 },
    });
    expect(rotated.statusCode).toBe(200);
    expect(rotated.json().data).toEqual({
      kind: "OIDC_CLIENT_SECRET",
      fromVersion: 0,
      toVersion: 1,
    });
  });
});
