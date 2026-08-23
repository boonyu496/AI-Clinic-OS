import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedPrincipal } from "../../domain/authorization.js";
import { AppError } from "../../errors.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import type {
  AuthenticationAuditInput,
  WorkspaceAccessAuditRepository,
} from "../../ports/workspace-access-audit-repository.js";
import { AuditedPrincipalResolver } from "./audited-principal-resolver.js";

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };

  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
}

function auditRepository(): WorkspaceAccessAuditRepository & {
  recordAuthenticationEvent: ReturnType<typeof vi.fn>;
  recordIdentityLifecycleEvent: ReturnType<typeof vi.fn>;
} {
  return {
    recordPatientHistoryRead: vi.fn().mockResolvedValue(undefined),
    recordAuthenticationEvent: vi.fn().mockResolvedValue(undefined),
    recordIdentityLifecycleEvent: vi.fn().mockResolvedValue(undefined),
  };
}

describe("AuditedPrincipalResolver", () => {
  it("records an authentication-succeeded audit event carrying the request correlation id", async () => {
    const audit = auditRepository();
    const inner: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
    };
    const resolver = new AuditedPrincipalResolver(inner, audit);

    const principal = await resolver.resolve({ id: "login-9" });

    expect(principal.id).toBe("doctor-1");
    expect(audit.recordAuthenticationEvent).toHaveBeenCalledTimes(1);
    expect(audit.recordAuthenticationEvent).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "login-9",
    } satisfies AuthenticationAuditInput);
  });

  it("records one audit event per active role assignment and skips inactive ones", async () => {
    const audit = auditRepository();
    const inner: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue(
        doctorPrincipal({
          roleAssignments: [
            {
              role: "DOCTOR",
              tenantId: "tenant-a",
              clinicId: "clinic-a",
              active: true,
            },
            {
              role: "CLINIC_ADMIN",
              tenantId: "tenant-a",
              clinicId: "clinic-a",
              active: true,
            },
            {
              role: "NURSE",
              tenantId: "tenant-a",
              clinicId: "clinic-a",
              active: false,
            },
          ],
        }),
      ),
    };
    const resolver = new AuditedPrincipalResolver(inner, audit);

    await resolver.resolve({ id: "login-10" });

    expect(audit.recordAuthenticationEvent).toHaveBeenCalledTimes(2);
    expect(audit.recordAuthenticationEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorRole: "DOCTOR",
        correlationId: "login-10",
      }),
    );
    expect(audit.recordAuthenticationEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorRole: "CLINIC_ADMIN",
        correlationId: "login-10",
      }),
    );
  });

  it("fails closed with a structured error when the audit write rejects", async () => {
    const audit = auditRepository();
    audit.recordAuthenticationEvent = vi
      .fn()
      .mockRejectedValue(new Error("database unavailable"));
    const inner: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
    };
    const resolver = new AuditedPrincipalResolver(inner, audit);

    await expect(resolver.resolve({ id: "login-11" })).rejects.toMatchObject({
      name: "AppError",
      statusCode: 503,
      code: "AUDIT_WRITE_FAILED",
      retryable: true,
    });
  });

  it("propagates an inner resolver failure unchanged without writing audit", async () => {
    const audit = auditRepository();
    const failure = new AppError(401, "IDENTITY_UNVERIFIED", "身份验证失败。");
    const inner: PrincipalResolver = {
      resolve: vi.fn().mockRejectedValue(failure),
    };
    const resolver = new AuditedPrincipalResolver(inner, audit);

    await expect(resolver.resolve({ id: "login-12" })).rejects.toBe(failure);
    expect(audit.recordAuthenticationEvent).not.toHaveBeenCalled();
  });

  it("fails closed when the request carries no usable correlation id", async () => {
    const audit = auditRepository();
    const inner: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
    };
    const resolver = new AuditedPrincipalResolver(inner, audit);

    await expect(resolver.resolve({})).rejects.toMatchObject({
      name: "AppError",
      code: "CORRELATION_ID_UNAVAILABLE",
    });
    expect(audit.recordAuthenticationEvent).not.toHaveBeenCalled();
  });
});
