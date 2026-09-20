import { describe, expect, it } from "vitest";
import type { AuthenticatedPrincipal } from "../../domain/authorization.js";
import { hashAuthenticationSession } from "../../domain/staff-identity-lifecycle.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import type { StaffIdentityLifecycleRepository } from "../../ports/staff-identity-lifecycle-repository.js";
import { StaffIdentityPolicyPrincipalResolver } from "./staff-identity-policy-principal-resolver.js";

const NOW = new Date("2026-08-23T08:00:00.000Z");

function principal(): AuthenticatedPrincipal {
  return {
    id: "doctor-1",
    authenticationIssuer: "https://idp.example.test",
    authenticationSessionId: "oidc-session-1",
    authenticationExpiresAt: new Date("2026-08-23T09:00:00.000Z"),
    roleAssignments: [
      {
        role: "DOCTOR",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
      },
    ],
    clinicMemberships: [
      { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ],
    clinicalQualifications: [],
  };
}

function activeSession(
  mfaVerifiedAt: Date | null = null,
  issuedAt = new Date("2026-08-23T07:00:00.000Z"),
) {
  return {
    id: "session-record-1",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    subjectId: "doctor-1",
    identitySessionHash: hashAuthenticationSession(
      "https://idp.example.test",
      "oidc-session-1",
    ),
    issuedAt,
    expiresAt: new Date("2026-08-23T09:00:00.000Z"),
    mfaVerifiedAt,
    revokedAt: null,
    revokedReason: null,
    revokedBy: null,
  };
}

describe("StaffIdentityPolicyPrincipalResolver", () => {
  it("fails closed when a verified production identity omits the request scope", async () => {
    const inner: PrincipalResolver = { resolve: async () => principal() };
    const repository = {} as StaffIdentityLifecycleRepository;
    const resolver = new StaffIdentityPolicyPrincipalResolver(
      inner,
      repository,
      { mfaEnforcementEnabled: false, clock: () => NOW },
    );

    await expect(resolver.resolve({ headers: {} })).rejects.toMatchObject({
      statusCode: 401,
      code: "SESSION_SCOPE_REQUIRED",
    });
  });

  it("rejects a valid OIDC identity whose server session is not registered", async () => {
    const inner: PrincipalResolver = { resolve: async () => principal() };
    const repository = {
      findSessionByIdentitySessionHash: async () => undefined,
    } as StaffIdentityLifecycleRepository;
    const resolver = new StaffIdentityPolicyPrincipalResolver(
      inner,
      repository,
      { mfaEnforcementEnabled: false, clock: () => NOW },
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-tenant-id": "tenant-a",
          "x-clinic-id": "clinic-a",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "SESSION_NOT_FOUND",
    });
  });

  it("rejects the next protected request for a revoked OIDC session", async () => {
    const inner: PrincipalResolver = { resolve: async () => principal() };
    const repository = {
      findSessionByIdentitySessionHash: async () => ({
        id: "session-record-1",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        identitySessionHash: hashAuthenticationSession(
          "https://idp.example.test",
          "oidc-session-1",
        ),
        issuedAt: new Date("2026-08-23T07:00:00.000Z"),
        expiresAt: new Date("2026-08-23T09:00:00.000Z"),
        mfaVerifiedAt: null,
        revokedAt: new Date("2026-08-23T07:30:00.000Z"),
        revokedReason: "ADMIN_REVOKED",
        revokedBy: "admin-1",
      }),
    } as StaffIdentityLifecycleRepository;
    const resolver = new StaffIdentityPolicyPrincipalResolver(
      inner,
      repository,
      { mfaEnforcementEnabled: false, clock: () => NOW },
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-tenant-id": "tenant-a",
          "x-clinic-id": "clinic-a",
          authorization: "Bearer still-valid-oidc-token",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "SESSION_REVOKED",
    });
  });

  it("rejects a server session that belongs to a different staff principal", async () => {
    const inner: PrincipalResolver = { resolve: async () => principal() };
    const repository = {
      findSessionByIdentitySessionHash: async () => ({
        id: "session-record-1",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "different-user",
        identitySessionHash: hashAuthenticationSession(
          "https://idp.example.test",
          "oidc-session-1",
        ),
        issuedAt: new Date("2026-08-23T07:00:00.000Z"),
        expiresAt: new Date("2026-08-23T09:00:00.000Z"),
        mfaVerifiedAt: null,
        revokedAt: null,
        revokedReason: null,
        revokedBy: null,
      }),
    } as StaffIdentityLifecycleRepository;
    const resolver = new StaffIdentityPolicyPrincipalResolver(
      inner,
      repository,
      { mfaEnforcementEnabled: false, clock: () => NOW },
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-tenant-id": "tenant-a",
          "x-clinic-id": "clinic-a",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "SESSION_SUBJECT_MISMATCH",
    });
  });

  it("fails authentication closed when server-side MFA enforcement is enabled without a confirmed enrollment", async () => {
    const inner: PrincipalResolver = { resolve: async () => principal() };
    const repository = {
      findSessionByIdentitySessionHash: async () => activeSession(NOW),
      findConfirmedTotpEnrollment: async () => undefined,
    } as StaffIdentityLifecycleRepository;
    const resolver = new StaffIdentityPolicyPrincipalResolver(
      inner,
      repository,
      { mfaEnforcementEnabled: true, clock: () => NOW },
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-tenant-id": "tenant-a",
          "x-clinic-id": "clinic-a",
        },
      }),
    ).rejects.toMatchObject({ statusCode: 401, code: "MFA_REQUIRED" });
  });

  it("allows a confirmed enrollment when issue and MFA verification share one timestamp", async () => {
    const inner: PrincipalResolver = { resolve: async () => principal() };
    const repository = {
      findSessionByIdentitySessionHash: async () => activeSession(NOW, NOW),
      findConfirmedTotpEnrollment: async () => ({
        id: "totp-1",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        sealedSecret: {
          ciphertext: Buffer.from("sealed"),
          iv: Buffer.alloc(12),
          authTag: Buffer.alloc(16),
        },
        status: "CONFIRMED",
        createdAt: NOW,
        confirmedAt: NOW,
        lastVerifiedAt: NOW,
      }),
    } as StaffIdentityLifecycleRepository;
    const resolver = new StaffIdentityPolicyPrincipalResolver(
      inner,
      repository,
      { mfaEnforcementEnabled: true, clock: () => NOW },
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-tenant-id": "tenant-a",
          "x-clinic-id": "clinic-a",
        },
      }),
    ).resolves.toMatchObject({ id: "doctor-1" });
  });

  it("rejects a confirmed enrollment when this server session was not TOTP challenged", async () => {
    const inner: PrincipalResolver = { resolve: async () => principal() };
    const repository = {
      findSessionByIdentitySessionHash: async () => activeSession(),
      findConfirmedTotpEnrollment: async () => ({
        id: "totp-1",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        sealedSecret: {
          ciphertext: Buffer.from("sealed"),
          iv: Buffer.alloc(12),
          authTag: Buffer.alloc(16),
        },
        status: "CONFIRMED",
        createdAt: NOW,
        confirmedAt: NOW,
        lastVerifiedAt: NOW,
      }),
    } as StaffIdentityLifecycleRepository;
    const resolver = new StaffIdentityPolicyPrincipalResolver(
      inner,
      repository,
      { mfaEnforcementEnabled: true, clock: () => NOW },
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-tenant-id": "tenant-a",
          "x-clinic-id": "clinic-a",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "MFA_SESSION_CHALLENGE_REQUIRED",
    });
  });
});
