import { describe, expect, it, vi } from "vitest";
import type { FastifyRequest } from "fastify";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type { AppError } from "../errors.js";
import { authorizeProtectedRequest } from "./authorization-guard.js";

const scopeHeaders = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
};

function doctorPrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  };
}

const guardInput = {
  action: authorizationActionIds.DOCTOR_WORKSPACE_READ,
  identityUnconfiguredCode: "WORKSPACE_IDENTITY_UNCONFIGURED",
  identityUnconfiguredMessage:
    "内部工作台身份校验尚未配置，系统不会返回工作台骨架。",
  authorizationUnconfiguredCode: "WORKSPACE_AUTHORIZATION_UNCONFIGURED",
  authorizationUnconfiguredMessage:
    "内部工作台授权服务尚未配置，系统不会返回工作台骨架。",
  forbiddenCode: "WORKSPACE_ACCESS_FORBIDDEN",
  forbiddenMessage: "无权进入该内部工作台。",
} as const;

function requestWith(headers: Record<string, string>): FastifyRequest {
  return { headers } as FastifyRequest;
}

describe("authorizeProtectedRequest", () => {
  it("fails closed when identity resolution is unconfigured", async () => {
    await expect(
      authorizeProtectedRequest(
        requestWith(scopeHeaders),
        { authorizationService: { authorize: () => ({ outcome: "ALLOW" }) } },
        guardInput,
      ),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "WORKSPACE_IDENTITY_UNCONFIGURED",
    } satisfies Partial<AppError>);
  });

  it("fails closed when authorization is unconfigured", async () => {
    await expect(
      authorizeProtectedRequest(
        requestWith(scopeHeaders),
        {
          principalResolver: {
            resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
          },
        },
        guardInput,
      ),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "WORKSPACE_AUTHORIZATION_UNCONFIGURED",
    } satisfies Partial<AppError>);
  });

  it("ignores a caller-reported role header and uses the trusted principal", async () => {
    await expect(
      authorizeProtectedRequest(
        requestWith({ ...scopeHeaders, "x-role": "DOCTOR" }),
        {
          principalResolver: {
            resolve: vi.fn().mockResolvedValue({
              ...doctorPrincipal(),
              roleAssignments: [
                {
                  role: "NURSE",
                  tenantId: "tenant-a",
                  clinicId: "clinic-a",
                  active: true,
                },
              ],
              clinicalQualifications: [],
            }),
          },
          authorizationService: {
            authorize: ({ principal, action }) => {
              expect(principal.roleAssignments[0]?.role).toBe("NURSE");
              expect(action).toBe("DOCTOR_WORKSPACE_READ");
              return { outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" };
            },
          },
        },
        guardInput,
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "WORKSPACE_ACCESS_FORBIDDEN",
    } satisfies Partial<AppError>);
  });
});
