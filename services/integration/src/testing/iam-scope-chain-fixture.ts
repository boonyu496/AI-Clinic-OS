import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { expect, vi } from "vitest";
import { buildApp } from "../app.js";
import { createProductionPrincipalResolver } from "../adapters/construction/production-principal-resolver-construction.js";
import { CookieResumePrincipalResolver } from "../adapters/construction/cookie-resume-principal-resolver.js";
import { StaffIdentityPolicyPrincipalResolver } from "../adapters/construction/staff-identity-policy-principal-resolver.js";
import { AuditedPrincipalResolver } from "../adapters/construction/audited-principal-resolver.js";
import { InMemoryIdentityDomainRepository } from "../adapters/construction/in-memory-identity-domain-repository.js";
import { OidcVerifiedIdentityResolver } from "../adapters/oidc/oidc-verified-identity-resolver.js";
import { type ClinicRole } from "../domain/authorization.js";
import { evaluateInvitationAcceptance } from "../domain/staff-identity-lifecycle.js";
import type { IdentityDomainSnapshot } from "../domain/identity-domain.js";
import type { IdentityDomainRepository } from "../ports/identity-domain-repository.js";
import type {
  StaffIdentityLifecycleRepository,
  StaffInvitationRecord,
  StaffSessionRecord,
} from "../ports/staff-identity-lifecycle-repository.js";
import {
  StaffIdentityAuditWriteError,
  StaffInvitationConflictError,
} from "../ports/staff-identity-lifecycle-repository.js";
import type { WorkspaceAccessAuditRepository } from "../ports/workspace-access-audit-repository.js";

// Contract evidence: actual JWT verification and production adapter chain.
// Discovery/JWKS HTTP and persistence are synthetic, never real IdP/DB evidence.
const issuer = "https://iam-scope.example.test";
const audience = "clinic-integration";
export const now = new Date("2026-09-27T12:00:00Z");
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = {
  ...keys.publicKey.export({ format: "jwk" }),
  kid: "scope-key",
  use: "sig",
};
function token(subject: string, at = now) {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const input =
    encode({ alg: "RS256", kid: "scope-key" }) +
    "." +
    encode({
      iss: issuer,
      aud: audience,
      sub: subject,
      sid: "sid-" + subject,
      iat: at.getTime() / 1000 - 60,
      exp: at.getTime() / 1000 + 3600,
    });
  const sign = createSign("sha256")
    .update(input)
    .sign(keys.privateKey)
    .toString("base64url");
  return input + "." + sign;
}
const apps: ReturnType<typeof buildApp>[] = [];
export async function closeIamScopeApps() {
  await Promise.all(apps.splice(0).map((app) => app.close()));
}

export function fixture(
  role: ClinicRole = "DOCTOR",
  qualified = true,
  overrides?: {
    repository: StaffIdentityLifecycleRepository;
    identity: IdentityDomainRepository;
  },
) {
  let at = new Date(now);
  const scope =
    role === "PLATFORM_ADMIN"
      ? { tenantId: "GLOBAL", clinicId: "GLOBAL" }
      : { tenantId: "tenant-a", clinicId: "clinic-a" };
  let snapshot: IdentityDomainSnapshot = {
    user: {
      userId: "user-1",
      issuer,
      subject: "staff-1",
      status: "ACTIVE",
      identityVersion: 1,
    },
    clinicMemberships: [
      {
        ...scope,
        membershipId: "member-1",
        userId: "user-1",
        status: "ACTIVE",
        membershipVersion: 1,
      },
    ],
    roleAssignments: [
      {
        ...scope,
        membershipId: "member-1",
        roleAssignmentId: "role-1",
        role,
        status: "ACTIVE",
        assignmentVersion: 1,
      },
    ],
    qualificationProjections:
      role === "DOCTOR" && qualified
        ? [
            {
              ...scope,
              membershipId: "member-1",
              qualificationId: "qual-1",
              type: "PHYSICIAN",
              status: "ACTIVE",
              qualificationVersion: 1,
              practitionerReference: "PractitionerRole/physician-1",
            },
          ]
        : [],
  };
  const currentIdentity = () =>
    new InMemoryIdentityDomainRepository([snapshot]);
  const memoryIdentity: IdentityDomainRepository = {
    findClinicSnapshots: (input) =>
      currentIdentity().findClinicSnapshots(input),
    findUserByVerifiedIdentity: (input) =>
      currentIdentity().findUserByVerifiedIdentity(input),
    findClinicMemberships: (input) =>
      currentIdentity().findClinicMemberships(input),
    findRoleAssignments: (input) =>
      currentIdentity().findRoleAssignments(input),
    findQualificationProjections: (input) =>
      currentIdentity().findQualificationProjections(input),
    findByVerifiedIdentity: (input) =>
      currentIdentity().findByVerifiedIdentity(input),
    findByUserId: (input) => currentIdentity().findByUserId(input),
  };
  const invitations = new Map<string, StaffInvitationRecord>();
  const sessions = new Map<string, StaffSessionRecord>();
  const resumeHashes = new Map<string, string>();
  const lifecycle: string[] = [];
  const reached: string[] = [];
  let failedAudit: string | undefined;
  let failAuthenticationAudit = false;
  const audit = (event: string) => {
    reached.push(event);
    if (failedAudit === event) throw new StaffIdentityAuditWriteError();
    lifecycle.push(event);
  };
  const sameScope = (
    row: { tenantId: string; clinicId: string },
    input: { tenantId: string; clinicId: string },
  ) => row.tenantId === input.tenantId && row.clinicId === input.clinicId;
  const memoryRepository: StaffIdentityLifecycleRepository = {
    async issueInvitation(input) {
      const row: StaffInvitationRecord = {
        ...input,
        id: randomUUID(),
        status: "PENDING",
        createdAt: new Date(at),
        acceptedAt: null,
        acceptedSubject: null,
      };
      audit("STAFF_INVITATION_ISSUED");
      invitations.set(row.id, row);
      return { ...row };
    },
    async findInvitationByTokenHash(input) {
      const row = [...invitations.values()].find(
        (r) => sameScope(r, input) && r.invitationTokenHash === input.tokenHash,
      );
      return row ? { ...row } : undefined;
    },
    async acceptInvitation(input) {
      const row = invitations.get(input.invitationId);
      if (
        !row ||
        !sameScope(row, input) ||
        evaluateInvitationAcceptance({
          status: row.status,
          expiresAt: row.expiresAt,
          at: input.acceptedAt,
        }).outcome === "REJECTED"
      ) {
        throw new StaffInvitationConflictError();
      }
      audit("STAFF_INVITATION_ACCEPTED");
      row.status = "ACCEPTED";
      row.acceptedAt = input.acceptedAt;
      row.acceptedSubject = input.subject;
      return {
        invitation: { ...row },
        userId: "invited-user",
        membershipId: "invited-membership",
        roleAssignmentId: "invited-role",
      };
    },
    async revokeInvitationWithAudit(input) {
      const row = invitations.get(input.invitationId);
      if (!row || !sameScope(row, input) || row.status !== "PENDING")
        throw new StaffInvitationConflictError();
      audit("STAFF_INVITATION_REVOKED");
      row.status = "REVOKED";
      return { ...row };
    },
    async registerSession(input) {
      const row: StaffSessionRecord = {
        ...input,
        id: randomUUID(),
        revokedAt: null,
        revokedBy: null,
        revokedReason: null,
      };
      audit("SESSION_ISSUED");
      sessions.set(row.id, row);
      if (input.resumeTokenHash)
        resumeHashes.set(input.resumeTokenHash, row.id);
      return { ...row };
    },
    async findSessionByIdentitySessionHash(input) {
      const row = [...sessions.values()].find(
        (r) =>
          sameScope(r, input) &&
          r.identitySessionHash === input.identitySessionHash,
      );
      return row ? { ...row } : undefined;
    },
    async findSessionByResumeTokenHash(input) {
      const row = sessions.get(resumeHashes.get(input.resumeTokenHash) ?? "");
      return row && sameScope(row, input) ? { ...row } : undefined;
    },
    async findSessionById(input) {
      const row = sessions.get(input.id);
      return row && sameScope(row, input) ? { ...row } : undefined;
    },
    async revokeSessionWithAudit(input) {
      const row = sessions.get(input.sessionId);
      if (!row || !sameScope(row, input)) throw new Error("SESSION_NOT_FOUND");
      audit("SESSION_REVOKED");
      row.revokedAt = input.revokedAt;
      row.revokedBy = input.revokedBy;
      row.revokedReason = input.reason;
      return { ...row };
    },
    async startTotpEnrollment() {
      throw new Error("MFA_NOT_USED_IN_THIS_SUITE");
    },
    async confirmTotpEnrollmentWithAudit() {
      throw new Error("MFA_NOT_USED_IN_THIS_SUITE");
    },
    async findPendingTotpEnrollment() {
      return undefined;
    },
    async findConfirmedTotpEnrollment() {
      return undefined;
    },
  };
  const repository = overrides?.repository ?? memoryRepository;
  const identity = overrides?.identity ?? memoryIdentity;
  const authenticationAudit = vi.fn(async () => {
    if (failAuthenticationAudit)
      throw new Error("synthetic authentication audit failure");
  });
  const auditRepository: WorkspaceAccessAuditRepository = {
    recordAuthenticationEvent: authenticationAudit,
    recordIdentityLifecycleEvent: async (input) => {
      audit(input.eventType);
    },
    recordPatientHistoryRead: vi.fn(),
  };
  const oidc = {
    issuer,
    audience,
    clock: () => at,
    fetchImpl: vi.fn(async (url: string | URL | Request) => {
      if (String(url) === issuer + "/.well-known/openid-configuration")
        return Response.json({ issuer, jwks_uri: issuer + "/jwks" });
      if (String(url) === issuer + "/jwks")
        return Response.json({ keys: [jwk] });
      throw new Error("unexpected discovery request");
    }) as typeof fetch,
  };
  const bearer = createProductionPrincipalResolver({
    oidc,
    identityDomainRepository: identity,
    clock: () => at,
  });
  const cookie = new CookieResumePrincipalResolver(
    bearer,
    repository,
    identity,
    { mfaEnforcementEnabled: false, clock: () => at },
  );
  const policy = new StaffIdentityPolicyPrincipalResolver(cookie, repository, {
    mfaEnforcementEnabled: false,
    clock: () => at,
  });
  const principalResolver = new AuditedPrincipalResolver(
    policy,
    auditRepository,
  );
  const app = buildApp({
    principalResolver,
    staffSessionBootstrapPrincipalResolver: new AuditedPrincipalResolver(
      bearer,
      auditRepository,
    ),
    verifiedIdentityResolver: new OidcVerifiedIdentityResolver(oidc),
    staffIdentityRepository: repository,
    now: () => at,
  });
  apps.push(app);
  const headers = {
    authorization: "Bearer " + token("staff-1"),
    "x-tenant-id": scope.tenantId,
    "x-clinic-id": scope.clinicId,
  };
  async function login() {
    const response = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    const cookieValue = String(response.headers["set-cookie"]).split(";")[0]!;
    return {
      sessionId: response.json().data.sessionId as string,
      cookie: cookieValue,
    };
  }
  async function invite() {
    const res = await app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations",
      headers,
      payload: { email: "new@example.test", role: "NURSE" },
    });
    expect(res.statusCode).toBe(200);
    return res.json().data as {
      invitationId: string;
      inviteToken: string;
      expiresAt: string;
    };
  }
  return {
    app,
    headers,
    scope,
    login,
    invite,
    snapshot,
    invitations,
    sessions,
    lifecycle,
    reached,
    authenticationAudit,
    principalResolver,
    refreshHeaders: () => ({
      ...headers,
      authorization: "Bearer " + token("staff-1", at),
    }),
    setTime: (value: Date) => {
      at = value;
    },
    disable: () => {
      snapshot = {
        ...snapshot,
        user: { ...snapshot.user, status: "DEACTIVATED" },
      };
    },
    failAudit: (event?: string) => {
      failedAudit = event;
    },
    failAuthentication: () => {
      failAuthenticationAudit = true;
    },
  };
}
