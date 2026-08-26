import { afterEach, describe, expect, it, vi } from "vitest";
import { AuditedPrincipalResolver } from "./adapters/construction/audited-principal-resolver.js";
import type { AuthenticatedPrincipal } from "./domain/authorization.js";
import type { ClinicalGateway } from "./ports/clinical-gateway.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";
import type { WorkspaceAccessAuditRepository } from "./ports/workspace-access-audit-repository.js";
import { buildApp } from "./app.js";

const apps: ReturnType<typeof buildApp>[] = [];

function createGateway(): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn(),
    getDoctorWorkspace: vi.fn(),
    recordVitalSign: vi.fn(),
    listPatientAllergies: vi.fn(),
    recordAllergy: vi.fn(),
  };
}

function doctorPrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };

  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  };
}

function auditRepository(): WorkspaceAccessAuditRepository {
  return {
    recordPatientHistoryRead: vi.fn().mockResolvedValue(undefined),
    recordAuthenticationEvent: vi.fn().mockResolvedValue(undefined),
    recordIdentityLifecycleEvent: vi.fn().mockResolvedValue(undefined),
  };
}

// 与 server.ts 组合根一致的接线方式：审计装饰器包装运行时解析器。
function wiredResolver(
  inner: PrincipalResolver,
  audit: WorkspaceAccessAuditRepository,
): PrincipalResolver {
  return new AuditedPrincipalResolver(inner, audit);
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("authentication audit on protected traffic", () => {
  const headers = {
    "x-tenant-id": "tenant-a",
    "x-clinic-id": "clinic-a",
    "x-correlation-id": "login-audit-7",
  };

  it("writes an authentication audit record carrying the request correlation id on successful login", async () => {
    const workspaceAccessAuditRepository = auditRepository();
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: wiredResolver(
        { resolve: vi.fn().mockResolvedValue(doctorPrincipal()) },
        workspaceAccessAuditRepository,
      ),
      workspaceAccessAuditRepository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=张三",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toBe("login-audit-7");
    expect(
      workspaceAccessAuditRepository.recordAuthenticationEvent,
    ).toHaveBeenCalledTimes(1);
    expect(
      workspaceAccessAuditRepository.recordAuthenticationEvent,
    ).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "login-audit-7",
    });
  });

  it("fails closed with a structured error when the authentication audit write rejects", async () => {
    const clinicalGateway = createGateway();
    const workspaceAccessAuditRepository: WorkspaceAccessAuditRepository = {
      recordPatientHistoryRead: vi.fn().mockResolvedValue(undefined),
      recordAuthenticationEvent: vi
        .fn()
        .mockRejectedValue(new Error("audit storage unavailable")),
      recordIdentityLifecycleEvent: vi.fn().mockResolvedValue(undefined),
    };
    const app = buildApp({
      clinicalGateway,
      principalResolver: wiredResolver(
        { resolve: vi.fn().mockResolvedValue(doctorPrincipal()) },
        workspaceAccessAuditRepository,
      ),
      workspaceAccessAuditRepository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=张三",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUDIT_WRITE_FAILED",
        correlationId: "login-audit-7",
        retryable: true,
      },
    });
    expect(clinicalGateway.searchPatientCandidates).not.toHaveBeenCalled();
  });
});
