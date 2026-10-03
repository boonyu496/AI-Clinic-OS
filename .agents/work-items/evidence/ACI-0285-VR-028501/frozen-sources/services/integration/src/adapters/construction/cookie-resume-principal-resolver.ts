import type { AuthenticatedPrincipal } from "../../domain/authorization.js";
import {
  hashStaffSessionResumeToken,
  readStaffSessionCookie,
} from "../../domain/staff-session-cookie.js";
import { evaluateSessionActivity } from "../../domain/staff-identity-lifecycle.js";
import { AppError } from "../../errors.js";
import type { IdentityDomainRepository } from "../../ports/identity-domain-repository.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import type { StaffIdentityLifecycleRepository } from "../../ports/staff-identity-lifecycle-repository.js";
import { principalFromIdentitySnapshot } from "./identity-domain-principal-resolver.js";

interface CookieResumeOptions {
  mfaEnforcementEnabled: boolean;
  clock?: () => Date;
}

function requestHeaders(request: unknown): Record<string, unknown> | undefined {
  if (!request || typeof request !== "object" || !("headers" in request)) {
    return undefined;
  }
  return (request as { headers?: Record<string, unknown> }).headers;
}

function header(
  request: unknown,
  name: "x-tenant-id" | "x-clinic-id" | "cookie",
): string | string[] | undefined {
  const headers = requestHeaders(request);
  const value = headers?.[name];
  if (typeof value === "string" || Array.isArray(value)) return value;
  return undefined;
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof AppError && error.statusCode === 401;
}

/**
 * After OIDC bearer verification fails, resume a previously issued staff
 * session from the HttpOnly cookie. The cookie holds only an opaque token;
 * the principal is rebuilt from the server-owned identity snapshot.
 */
export class CookieResumePrincipalResolver implements PrincipalResolver {
  constructor(
    private readonly inner: PrincipalResolver,
    private readonly staffIdentity: StaffIdentityLifecycleRepository,
    private readonly identityDomain: IdentityDomainRepository,
    private readonly options: CookieResumeOptions,
  ) {}

  async resolve(request: unknown): Promise<AuthenticatedPrincipal> {
    try {
      return await this.inner.resolve(request);
    } catch (error) {
      if (!isUnauthorized(error)) throw error;
      const resumed = await this.resumeFromCookie(request);
      if (!resumed) throw error;
      return resumed;
    }
  }

  private async resumeFromCookie(
    request: unknown,
  ): Promise<AuthenticatedPrincipal | undefined> {
    const token = readStaffSessionCookie(header(request, "cookie"));
    const tenantId = header(request, "x-tenant-id");
    const clinicId = header(request, "x-clinic-id");
    if (
      !token ||
      typeof tenantId !== "string" ||
      typeof clinicId !== "string"
    ) {
      return undefined;
    }
    const now = this.options.clock ?? (() => new Date());
    const at = now();
    const session = await this.staffIdentity.findSessionByResumeTokenHash({
      tenantId,
      clinicId,
      resumeTokenHash: hashStaffSessionResumeToken(token),
    });
    if (!session || session.subjectId.length === 0) {
      return undefined;
    }
    const evaluation = evaluateSessionActivity({
      expiresAt: session.expiresAt,
      revokedAt: session.revokedAt,
      at,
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
      const enrollment = await this.staffIdentity.findConfirmedTotpEnrollment({
        tenantId,
        clinicId,
        subjectId: session.subjectId,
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
        session.mfaVerifiedAt.getTime() > at.getTime()
      ) {
        throw new AppError(
          401,
          "MFA_SESSION_CHALLENGE_REQUIRED",
          "当前会话尚未完成服务端 TOTP 验证，请重新登录。",
          false,
        );
      }
    }
    const snapshot = await this.identityDomain.findByUserId({
      userId: session.subjectId,
      at,
    });
    const principal = principalFromIdentitySnapshot(snapshot, at);
    if (!principal) return undefined;
    if (
      !principal.clinicMemberships.some(
        (membership) =>
          membership.active &&
          membership.tenantId === tenantId &&
          membership.clinicId === clinicId,
      )
    ) {
      throw new AppError(
        401,
        "SESSION_SCOPE_MISMATCH",
        "服务器会话与当前诊所范围不匹配。",
        false,
      );
    }
    return principal;
  }
}
