import type { AuthenticatedPrincipal } from "../../domain/authorization.js";
import {
  evaluateSessionActivity,
  hashAuthenticationSession,
} from "../../domain/staff-identity-lifecycle.js";
import { AppError } from "../../errors.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import type { StaffIdentityLifecycleRepository } from "../../ports/staff-identity-lifecycle-repository.js";

interface StaffIdentityPolicyOptions {
  mfaEnforcementEnabled: boolean;
  clock?: () => Date;
}

function header(
  request: unknown,
  name: "x-tenant-id" | "x-clinic-id",
): string | undefined {
  if (!request || typeof request !== "object" || !("headers" in request)) {
    return undefined;
  }
  const headers = (request as { headers?: Record<string, unknown> }).headers;
  const value = headers?.[name];
  return typeof value === "string" ? value : undefined;
}

/**
 * Applies server-owned session revocation and optional MFA policy after the
 * external identity and staff principal have already been verified.
 */
export class StaffIdentityPolicyPrincipalResolver implements PrincipalResolver {
  constructor(
    private readonly inner: PrincipalResolver,
    private readonly repository: StaffIdentityLifecycleRepository,
    private readonly options: StaffIdentityPolicyOptions,
  ) {}

  async resolve(request: unknown): Promise<AuthenticatedPrincipal> {
    const principal = await this.inner.resolve(request);
    const tenantId = header(request, "x-tenant-id");
    const clinicId = header(request, "x-clinic-id");
    if (!principal.authenticationIssuer || !principal.authenticationSessionId) {
      return principal;
    }
    if (!tenantId || !clinicId) {
      throw new AppError(
        401,
        "SESSION_SCOPE_REQUIRED",
        "服务器会话校验缺少租户或诊所范围。",
        false,
      );
    }

    const session = await this.repository.findSessionByIdentitySessionHash({
      tenantId,
      clinicId,
      identitySessionHash: hashAuthenticationSession(
        principal.authenticationIssuer,
        principal.authenticationSessionId,
      ),
    });
    if (!session) {
      throw new AppError(
        401,
        "SESSION_NOT_FOUND",
        "服务器会话尚未登记，系统已拒绝本次受保护访问。",
        false,
      );
    }
    if (session.subjectId !== principal.id) {
      throw new AppError(
        401,
        "SESSION_SUBJECT_MISMATCH",
        "服务器会话与当前员工身份不匹配。",
        false,
      );
    }
    const evaluation = evaluateSessionActivity({
      expiresAt: session.expiresAt,
      revokedAt: session.revokedAt,
      at: (this.options.clock ?? (() => new Date()))(),
    });
    if (evaluation.outcome === "REJECTED") {
      throw new AppError(
        401,
        `SESSION_${evaluation.reason}`,
        "会话已撤销或已过期。",
        false,
      );
    }

    if (this.options.mfaEnforcementEnabled) {
      const enrollment = await this.repository.findConfirmedTotpEnrollment({
        tenantId,
        clinicId,
        subjectId: principal.id,
      });
      if (!enrollment || enrollment.status !== "CONFIRMED") {
        throw new AppError(
          401,
          "MFA_REQUIRED",
          "当前诊所已启用 MFA，必须先完成 TOTP 绑定。",
          false,
        );
      }
      if (
        !session.mfaVerifiedAt ||
        session.mfaVerifiedAt.getTime() < session.issuedAt.getTime() ||
        session.mfaVerifiedAt.getTime() >
          (this.options.clock ?? (() => new Date()))().getTime()
      ) {
        throw new AppError(
          401,
          "MFA_SESSION_CHALLENGE_REQUIRED",
          "当前会话尚未完成服务端 TOTP 验证，请重新登录。",
          false,
        );
      }
    }

    return principal;
  }
}
