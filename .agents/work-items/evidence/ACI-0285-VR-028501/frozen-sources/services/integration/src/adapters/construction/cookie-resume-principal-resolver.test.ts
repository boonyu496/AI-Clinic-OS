import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../errors.js";
import {
  issueStaffSessionResumeToken,
  STAFF_SESSION_COOKIE_NAME,
} from "../../domain/staff-session-cookie.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import type { StaffIdentityLifecycleRepository } from "../../ports/staff-identity-lifecycle-repository.js";
import { InMemoryIdentityDomainRepository } from "./in-memory-identity-domain-repository.js";
import { CookieResumePrincipalResolver } from "./cookie-resume-principal-resolver.js";
import {
  syntheticIdentityClock,
  syntheticIdentityDomainSnapshot,
} from "../../testing/synthetic-identity-fixtures.js";

const SCOPE = {
  tenantId: "synthetic-tenant-a",
  clinicId: "synthetic-clinic-a",
} as const;

function failingOidc(): PrincipalResolver {
  return {
    resolve: vi
      .fn()
      .mockRejectedValue(
        new AppError(401, "AUTHENTICATION_REQUIRED", "需要有效身份认证。"),
      ),
  };
}

function sessionRepo(input: {
  tokenHash: string;
  revokedAt?: Date | null;
  expiresAt?: Date;
  issuedAt?: Date;
  mfaVerifiedAt?: Date | null;
  confirmedTotp?: boolean;
}): StaffIdentityLifecycleRepository {
  const session = {
    id: "session-1",
    tenantId: SCOPE.tenantId,
    clinicId: SCOPE.clinicId,
    subjectId: "synthetic-user-1",
    identitySessionHash: "a".repeat(64),
    issuedAt: input.issuedAt ?? new Date("2026-08-20T23:00:00.000Z"),
    expiresAt: input.expiresAt ?? new Date("2026-08-21T12:00:00.000Z"),
    mfaVerifiedAt: input.mfaVerifiedAt ?? null,
    revokedAt: input.revokedAt ?? null,
    revokedReason: null,
    revokedBy: null,
  };
  return {
    findSessionByResumeTokenHash: vi.fn(async ({ resumeTokenHash }) =>
      resumeTokenHash === input.tokenHash ? session : undefined,
    ),
    findConfirmedTotpEnrollment: vi.fn(async () =>
      input.confirmedTotp
        ? {
            id: "totp-1",
            tenantId: SCOPE.tenantId,
            clinicId: SCOPE.clinicId,
            subjectId: "synthetic-user-1",
            sealedSecret: {
              ciphertext: Buffer.from("sealed"),
              iv: Buffer.alloc(12),
              authTag: Buffer.alloc(16),
            },
            status: "CONFIRMED",
            createdAt: syntheticIdentityClock,
            confirmedAt: syntheticIdentityClock,
            lastVerifiedAt: syntheticIdentityClock,
          }
        : undefined,
    ),
  } as unknown as StaffIdentityLifecycleRepository;
}

describe("CookieResumePrincipalResolver", () => {
  it("rebuilds the principal from the HttpOnly resume cookie after bearer auth fails", async () => {
    const issued = issueStaffSessionResumeToken();
    const resolver = new CookieResumePrincipalResolver(
      failingOidc(),
      sessionRepo({ tokenHash: issued.tokenHash }),
      new InMemoryIdentityDomainRepository([syntheticIdentityDomainSnapshot()]),
      { mfaEnforcementEnabled: false, clock: () => syntheticIdentityClock },
    );

    await expect(
      resolver.resolve({
        headers: {
          cookie: `${STAFF_SESSION_COOKIE_NAME}=${issued.token}`,
          "x-tenant-id": SCOPE.tenantId,
          "x-clinic-id": SCOPE.clinicId,
        },
      }),
    ).resolves.toMatchObject({
      id: "synthetic-user-1",
      roleAssignments: [{ role: "DOCTOR", tenantId: SCOPE.tenantId }],
    });
  });

  it("does not resume a revoked cookie session", async () => {
    const issued = issueStaffSessionResumeToken();
    const resolver = new CookieResumePrincipalResolver(
      failingOidc(),
      sessionRepo({
        tokenHash: issued.tokenHash,
        revokedAt: new Date("2026-08-21T00:00:00.000Z"),
      }),
      new InMemoryIdentityDomainRepository([syntheticIdentityDomainSnapshot()]),
      { mfaEnforcementEnabled: false, clock: () => syntheticIdentityClock },
    );

    await expect(
      resolver.resolve({
        headers: {
          cookie: `${STAFF_SESSION_COOKIE_NAME}=${issued.token}`,
          "x-tenant-id": SCOPE.tenantId,
          "x-clinic-id": SCOPE.clinicId,
        },
      }),
    ).rejects.toMatchObject({ code: "SESSION_REVOKED" });
  });

  it("resumes a confirmed MFA session when issue and verification share one timestamp", async () => {
    const issued = issueStaffSessionResumeToken();
    const verifiedAt = new Date("2026-08-20T23:00:00.000Z");
    const resolver = new CookieResumePrincipalResolver(
      failingOidc(),
      sessionRepo({
        tokenHash: issued.tokenHash,
        issuedAt: verifiedAt,
        mfaVerifiedAt: verifiedAt,
        confirmedTotp: true,
      }),
      new InMemoryIdentityDomainRepository([syntheticIdentityDomainSnapshot()]),
      { mfaEnforcementEnabled: true, clock: () => syntheticIdentityClock },
    );

    await expect(
      resolver.resolve({
        headers: {
          cookie: `${STAFF_SESSION_COOKIE_NAME}=${issued.token}`,
          "x-tenant-id": SCOPE.tenantId,
          "x-clinic-id": SCOPE.clinicId,
        },
      }),
    ).resolves.toMatchObject({ id: "synthetic-user-1" });
  });
});
