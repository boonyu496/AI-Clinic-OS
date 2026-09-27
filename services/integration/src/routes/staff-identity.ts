import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  evaluateInvitationAcceptance,
  evaluateSessionActivity,
  generateOneTimeToken,
  generateTotpSecret,
  hashAuthenticationSession,
  hashToken,
  openTotpSecret,
  otpauthUrl,
  sealTotpSecret,
  verifyTotpCode,
} from "../domain/staff-identity-lifecycle.js";
import { requestContextSchema } from "../domain/patient.js";
import {
  evaluateClinicOnboarding,
  type ClinicOnboardingStaffMember,
} from "../domain/identity-access.js";
import { resolveClinicWorkspaceRole } from "../domain/workspace-role.js";
import {
  issueStaffSessionResumeToken,
  hashStaffSessionResumeToken,
  readStaffSessionCookie,
  requestUsesHttps,
  serializeStaffSessionCookie,
} from "../domain/staff-session-cookie.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { IdentityOnboardingRepository } from "../ports/identity-onboarding-repository.js";
import {
  IdentityOnboardingAuditWriteError,
  IdentityOnboardingConflictError,
} from "../ports/identity-onboarding-repository.js";
import type { StaffIdentityLifecycleRepository } from "../ports/staff-identity-lifecycle-repository.js";
import {
  StaffIdentityAuditWriteError,
  StaffInvitationConflictError,
} from "../ports/staff-identity-lifecycle-repository.js";
import {
  isAuthenticatedIdentity,
  type VerifiedIdentityResolver,
} from "../ports/verified-identity-resolver.js";

const INVITATION_TTL_HOURS = 72;
const SESSION_TTL_HOURS = 12;

export interface StaffIdentityRouteOptions {
  staffIdentityRepository?: StaffIdentityLifecycleRepository;
  identityOnboardingRepository?: IdentityOnboardingRepository;
  identityOnboardingBootstrapEnabled?: boolean;
  principalResolver?: PrincipalResolver;
  staffSessionBootstrapPrincipalResolver?: PrincipalResolver;
  verifiedIdentityResolver?: VerifiedIdentityResolver;
  authorizationService?: AuthorizationService;
  /** Server-side only; never provided by the frontend or request parameters. */
  mfaEncryptionKeyHex?: string;
  mfaEnforcementEnabled?: boolean;
  now?: () => Date;
}

const invitationCreateSchema = z.object({
  email: z.string().email().max(320),
  role: z.enum(["DOCTOR", "NURSE", "CLINIC_ADMIN"]),
});

const tokenAcceptSchema = z.object({
  token: z.string().min(16).max(256),
});

const totpConfirmSchema = z.object({
  code: z.string().regex(/^\d{6}$/u),
});

const sessionCreateSchema = z.object({
  mfaCode: z
    .string()
    .regex(/^\d{6}$/u)
    .optional(),
});

const clinicOnboardSchema = z
  .object({
    staff: z
      .array(
        z.object({
          issuer: z.string().url().max(2048),
          subject: z.string().min(3).max(256),
          role: z.enum(["DOCTOR", "NURSE"]),
          practitionerReference: z.string().min(16).max(256),
        }),
      )
      .min(1)
      .max(4),
    grantClinicAdminToPhysician: z.boolean().optional(),
  })
  .strict();

const verifyQualificationSchema = z
  .object({
    targetUserId: z.string().min(1).max(256),
    requestedType: z.enum(["PHYSICIAN", "REGISTERED_NURSE"]),
    practitionerReference: z.string().min(16).max(256),
  })
  .strict();

const rotateCredentialSchema = z
  .object({
    kind: z.enum([
      "MFA_ENCRYPTION_KEY",
      "OIDC_CLIENT_SECRET",
      "POSTGRES_PASSWORD",
    ]),
    nextVersion: z.number().int().min(1).max(10_000),
  })
  .strict();

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest): ResourceScope {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function sessionWorkspacePayload(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): {
  workspaceRole: ReturnType<typeof resolveClinicWorkspaceRole>;
  tenantId: string;
  clinicId: string;
  operatorDisplayName?: string;
} {
  const operatorDisplayName = principal.displayName?.trim();
  return {
    workspaceRole: resolveClinicWorkspaceRole(principal, context),
    tenantId: context.tenantId,
    clinicId: context.clinicId,
    ...(operatorDisplayName ? { operatorDisplayName } : {}),
  };
}

async function findCurrentStaffSession(
  request: FastifyRequest,
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
  repository: StaffIdentityLifecycleRepository,
) {
  const cookieToken = readStaffSessionCookie(request.headers.cookie);
  if (cookieToken) {
    const byCookie = await repository.findSessionByResumeTokenHash({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      resumeTokenHash: hashStaffSessionResumeToken(cookieToken),
    });
    if (byCookie && byCookie.subjectId === principal.id) {
      return byCookie;
    }
  }
  if (principal.authenticationIssuer && principal.authenticationSessionId) {
    return repository.findSessionByIdentitySessionHash({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      identitySessionHash: principalSessionHash(principal),
    });
  }
  return undefined;
}

function principalSessionHash(principal: AuthenticatedPrincipal): string {
  if (!principal.authenticationIssuer || !principal.authenticationSessionId) {
    throw new AppError(
      401,
      "SESSION_CONTEXT_UNAVAILABLE",
      "当前认证没有可用于服务器会话管理的 sid/jti。",
      false,
    );
  }
  return hashAuthenticationSession(
    principal.authenticationIssuer,
    principal.authenticationSessionId,
  );
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) {
    throw new AppError(503, code, message, false);
  }
  return value;
}

function mapOnboardingError(error: unknown): never {
  if (error instanceof IdentityOnboardingAuditWriteError) {
    throw new AppError(
      503,
      "AUDIT_WRITE_FAILED",
      "身份审计写入失败，操作已回滚；请稍后重试或联系管理员。",
      true,
    );
  }
  if (error instanceof IdentityOnboardingConflictError) {
    throw new AppError(409, error.message, "身份开通或资格核验被拒绝。", false);
  }
  throw error;
}

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "STAFF_IDENTITY_FORBIDDEN",
      "无权执行该身份管理操作。",
      false,
    );
  }
}

async function resolveAuthorizedContext(
  request: FastifyRequest,
  options: StaffIdentityRouteOptions,
  action: AuthorizationAction,
  resolverOverride?: PrincipalResolver,
): Promise<{ context: ResourceScope; principal: AuthenticatedPrincipal }> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    resolverOverride ?? options.principalResolver,
    "STAFF_IDENTITY_UNCONFIGURED",
    "员工身份服务尚未配置，系统不会处理身份生命周期请求。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "STAFF_IDENTITY_UNCONFIGURED",
    "员工身份授权服务尚未配置，系统不会处理身份生命周期请求。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  return { context, principal };
}

export function registerStaffIdentityRoutes(
  app: FastifyInstance,
  options: StaffIdentityRouteOptions,
): void {
  app.post("/v1/staff-identity/invitations", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.STAFF_INVITATION_CREATE,
    );
    const body = invitationCreateSchema.parse(request.body);
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    const now = options.now ?? (() => new Date());
    const { token, tokenHash } = generateOneTimeToken();
    const expiresAt = new Date(
      now().getTime() + INVITATION_TTL_HOURS * 60 * 60 * 1000,
    );
    let invitation;
    try {
      invitation = await repository.issueInvitation({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        email: body.email,
        role: body.role,
        invitationTokenHash: tokenHash,
        invitedBy: principal.id,
        expiresAt,
        correlationId: request.id,
      });
    } catch (error) {
      if (error instanceof StaffIdentityAuditWriteError) {
        throw new AppError(
          503,
          "AUDIT_WRITE_FAILED",
          "审计记录写入失败，操作已回滚；请稍后重试或联系管理员。",
          true,
        );
      }
      throw error;
    }
    return {
      data: {
        invitationId: invitation.id,
        inviteToken: token,
        expiresAt: invitation.expiresAt.toISOString(),
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/staff-identity/invitations/:id/revoke", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.STAFF_INVITATION_REVOKE,
    );
    const invitationId = z
      .string()
      .uuid()
      .parse((request.params as Record<string, string>).id);
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    try {
      const invitation = await repository.revokeInvitationWithAudit({
        invitationId,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        revokedBy: principal.id,
        correlationId: request.id,
      });
      return {
        data: { invitationId: invitation.id, status: invitation.status },
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof StaffIdentityAuditWriteError) {
        throw new AppError(
          503,
          "AUDIT_WRITE_FAILED",
          "邀请撤销审计失败，操作已回滚。",
          true,
        );
      }
      if (error instanceof StaffInvitationConflictError) {
        throw new AppError(
          409,
          "INVITATION_NOT_PENDING",
          "邀请不存在于当前诊所或已不再待接受。",
          false,
        );
      }
      throw error;
    }
  });

  app.post("/v1/staff-identity/invitations/accept", async (request) => {
    // Bootstrap is authorized by possession of the one-time invitation plus a
    // server-verified OIDC subject; requiring an existing staff principal here
    // would make first-time provisioning impossible.
    const context = requestContext(request);
    const verifiedIdentityResolver = requireConfigured(
      options.verifiedIdentityResolver,
      "STAFF_INVITATION_IDENTITY_UNCONFIGURED",
      "邀请接受的可信身份验证尚未配置。",
    );
    const verification =
      await verifiedIdentityResolver.resolveVerifiedIdentity(request);
    if (!isAuthenticatedIdentity(verification)) {
      throw new AppError(
        401,
        "AUTHENTICATION_REQUIRED",
        "接受员工邀请前需要有效身份认证。",
        verification.retryable,
      );
    }
    const body = tokenAcceptSchema.parse(request.body);
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    const now = options.now ?? (() => new Date());
    const invitation = await repository.findInvitationByTokenHash({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      tokenHash: hashToken(body.token),
    });
    if (!invitation) {
      throw new AppError(
        404,
        "INVITATION_NOT_FOUND",
        "邀请不存在或不属于当前诊所。",
        false,
      );
    }
    const evaluation = evaluateInvitationAcceptance({
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      at: now(),
    });
    if (evaluation.outcome === "REJECTED") {
      throw new AppError(
        409,
        `INVITATION_${evaluation.reason}`,
        "邀请已失效：已使用、已过期或已撤销。",
        false,
      );
    }
    let accepted;
    try {
      accepted = await repository.acceptInvitation({
        invitationId: invitation.id,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        issuer: verification.issuer,
        subject: verification.subject,
        acceptedAt: now(),
        correlationId: request.id,
      });
    } catch (error) {
      if (error instanceof StaffInvitationConflictError) {
        throw new AppError(
          409,
          "INVITATION_NOT_PENDING",
          "邀请已被其他请求接受、撤销或已过期。",
          false,
        );
      }
      if (error instanceof StaffIdentityAuditWriteError) {
        throw new AppError(
          503,
          "AUDIT_WRITE_FAILED",
          "审计记录写入失败，操作已回滚；请稍后重试或联系管理员。",
          true,
        );
      }
      throw error;
    }
    return {
      data: {
        invitationId: accepted.invitation.id,
        status: accepted.invitation.status,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/staff-identity/mfa/totp/setup", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.MFA_TOTP_MANAGE,
      options.staffSessionBootstrapPrincipalResolver,
    );
    const encryptionKeyHex = requireConfigured(
      options.mfaEncryptionKeyHex,
      "MFA_ENCRYPTION_UNCONFIGURED",
      "MFA 加密密钥未配置，系统不会以明文存储 TOTP 密钥。",
    );
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    const secretBase32 = generateTotpSecret();
    const sealed = sealTotpSecret(secretBase32, encryptionKeyHex);
    let enrollment;
    try {
      enrollment = await repository.startTotpEnrollment({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        subjectId: principal.id,
        sealedSecret: sealed,
        correlationId: request.id,
      });
    } catch (error) {
      if (error instanceof StaffIdentityAuditWriteError) {
        throw new AppError(
          503,
          "AUDIT_WRITE_FAILED",
          "审计记录写入失败，操作已回滚；请稍后重试或联系管理员。",
          true,
        );
      }
      throw error;
    }
    return {
      data: {
        enrollmentId: enrollment.id,
        secretBase32,
        otpauthUrl: otpauthUrl({
          secretBase32,
          issuer: "AI-Clinic-OS",
          accountLabel: principal.id,
        }),
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/staff-identity/mfa/totp/confirm", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.MFA_TOTP_MANAGE,
      options.staffSessionBootstrapPrincipalResolver,
    );
    const body = totpConfirmSchema.parse(request.body);
    const encryptionKeyHex = requireConfigured(
      options.mfaEncryptionKeyHex,
      "MFA_ENCRYPTION_UNCONFIGURED",
      "MFA 加密密钥未配置。",
    );
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    const enrollment = await repository.findPendingTotpEnrollment({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      subjectId: principal.id,
    });
    if (!enrollment || enrollment.status !== "PENDING_CONFIRMATION") {
      throw new AppError(
        404,
        "TOTP_ENROLLMENT_NOT_FOUND",
        "没有待确认的 MFA 绑定。",
        false,
      );
    }
    let secretBase32: string;
    try {
      secretBase32 = openTotpSecret(enrollment.sealedSecret, encryptionKeyHex);
    } catch {
      throw new AppError(
        503,
        "MFA_SECRET_DECRYPT_FAILED",
        "MFA 密钥解密失败。",
        false,
      );
    }
    const valid = verifyTotpCode({
      secretBase32,
      code: body.code,
      at: (options.now ?? (() => new Date()))(),
    });
    if (!valid) {
      throw new AppError(
        400,
        "MFA_CODE_INVALID",
        "验证码不正确或已过期。",
        false,
      );
    }
    let confirmed;
    try {
      confirmed = await repository.confirmTotpEnrollmentWithAudit({
        enrollmentId: enrollment.id,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        subjectId: principal.id,
        confirmedAt: (options.now ?? (() => new Date()))(),
        correlationId: request.id,
      });
    } catch (error) {
      if (error instanceof StaffIdentityAuditWriteError) {
        throw new AppError(
          503,
          "AUDIT_WRITE_FAILED",
          "审计记录写入失败，操作已回滚；请稍后重试或联系管理员。",
          true,
        );
      }
      throw error;
    }
    return {
      data: { enrollmentId: confirmed.id, status: confirmed.status },
      correlationId: request.id,
    };
  });

  app.post("/v1/staff-identity/sessions", async (request, reply) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.STAFF_SESSION_CREATE,
      options.staffSessionBootstrapPrincipalResolver,
    );
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    const body = sessionCreateSchema.parse(request.body ?? {});
    const now = options.now ?? (() => new Date());
    const issuedAt = now();
    let mfaVerifiedAt: Date | null = null;
    if (options.mfaEnforcementEnabled) {
      const enrollment = await repository.findConfirmedTotpEnrollment({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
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
      if (!body.mfaCode) {
        throw new AppError(
          401,
          "MFA_CHALLENGE_REQUIRED",
          "请输入当前 TOTP 验证码后再建立会话。",
          false,
        );
      }
      const encryptionKeyHex = requireConfigured(
        options.mfaEncryptionKeyHex,
        "MFA_ENCRYPTION_UNCONFIGURED",
        "MFA 加密密钥未配置，系统不会绕过 TOTP 验证。",
      );
      let secretBase32: string;
      try {
        secretBase32 = openTotpSecret(
          enrollment.sealedSecret,
          encryptionKeyHex,
        );
      } catch {
        throw new AppError(
          503,
          "MFA_SECRET_DECRYPT_FAILED",
          "MFA 密钥解密失败。",
          false,
        );
      }
      if (
        !verifyTotpCode({
          secretBase32,
          code: body.mfaCode,
          at: issuedAt,
        })
      ) {
        throw new AppError(
          401,
          "MFA_CODE_INVALID",
          "验证码不正确或已过期。",
          false,
        );
      }
      mfaVerifiedAt = issuedAt;
    }
    const maximumExpiry = new Date(
      issuedAt.getTime() + SESSION_TTL_HOURS * 60 * 60 * 1000,
    );
    const expiresAt =
      principal.authenticationExpiresAt &&
      principal.authenticationExpiresAt.getTime() < maximumExpiry.getTime()
        ? principal.authenticationExpiresAt
        : maximumExpiry;
    const resume = issueStaffSessionResumeToken();
    let session;
    try {
      session = await repository.registerSession({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        subjectId: principal.id,
        identitySessionHash: principalSessionHash(principal),
        resumeTokenHash: resume.tokenHash,
        issuedAt,
        expiresAt,
        mfaVerifiedAt,
        correlationId: request.id,
      });
    } catch (error) {
      if (error instanceof StaffIdentityAuditWriteError) {
        throw new AppError(
          503,
          "AUDIT_WRITE_FAILED",
          "审计记录写入失败，操作已回滚；请稍后重试或联系管理员。",
          true,
        );
      }
      throw error;
    }
    reply.header(
      "Set-Cookie",
      serializeStaffSessionCookie({
        token: resume.token,
        expiresAt: session.expiresAt,
        secure: requestUsesHttps(request),
        now: issuedAt,
      }),
    );
    return {
      data: {
        sessionId: session.id,
        expiresAt: session.expiresAt.toISOString(),
        ...sessionWorkspacePayload(principal, context),
      },
      correlationId: request.id,
    };
  });

  app.get("/v1/staff-identity/sessions/current", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.STAFF_SESSION_CREATE,
    );
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    const session = await findCurrentStaffSession(
      request,
      principal,
      context,
      repository,
    );
    if (!session || session.subjectId !== principal.id) {
      throw new AppError(
        401,
        "SESSION_NOT_FOUND",
        "会话不存在或不属于当前诊所。",
        false,
      );
    }
    const evaluation = evaluateSessionActivity({
      expiresAt: session.expiresAt,
      revokedAt: session.revokedAt,
      at: (options.now ?? (() => new Date()))(),
    });
    if (evaluation.outcome === "REJECTED") {
      throw new AppError(
        401,
        `SESSION_${evaluation.reason}`,
        "会话已撤销或已过期。",
        false,
      );
    }
    return {
      data: {
        sessionId: session.id,
        status: "ACTIVE" as const,
        ...sessionWorkspacePayload(principal, context),
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/staff-identity/sessions/:id/revoke", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.STAFF_SESSION_REVOKE,
    );
    const sessionId = z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/u)
      .parse((request.params as Record<string, string>).id);
    const repository = requireConfigured(
      options.staffIdentityRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "员工身份数据源尚未配置。",
    );
    const session = await repository.findSessionById({
      id: sessionId,
      tenantId: context.tenantId,
      clinicId: context.clinicId,
    });
    if (!session) {
      throw new AppError(
        404,
        "SESSION_NOT_FOUND",
        "会话不存在或不属于当前诊所。",
        false,
      );
    }
    let revoked;
    try {
      revoked = await repository.revokeSessionWithAudit({
        sessionId,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        revokedAt: (options.now ?? (() => new Date()))(),
        reason: "ADMIN_REVOKED",
        revokedBy: principal.id,
        correlationId: request.id,
      });
    } catch (error) {
      if (error instanceof StaffIdentityAuditWriteError) {
        throw new AppError(
          503,
          "AUDIT_WRITE_FAILED",
          "审计记录写入失败，操作已回滚；请稍后重试或联系管理员。",
          true,
        );
      }
      throw error;
    }
    return {
      data: { sessionId: revoked.id, status: "REVOKED" as const },
      correlationId: request.id,
    };
  });

  app.post(
    "/v1/staff-identity/sessions/current/revoke",
    async (request, reply) => {
      const { context, principal } = await resolveAuthorizedContext(
        request,
        options,
        authorizationActionIds.STAFF_SESSION_SELF_REVOKE,
      );
      const repository = requireConfigured(
        options.staffIdentityRepository,
        "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
        "员工身份数据源尚未配置。",
      );
      const session = await findCurrentStaffSession(
        request,
        principal,
        context,
        repository,
      );
      if (!session || session.subjectId !== principal.id) {
        throw new AppError(
          401,
          "SESSION_NOT_FOUND",
          "当前会话不存在或不属于当前员工。",
          false,
        );
      }
      let revoked;
      try {
        revoked = await repository.revokeSessionWithAudit({
          sessionId: session.id,
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          revokedAt: (options.now ?? (() => new Date()))(),
          reason: "SELF_LOGOUT",
          revokedBy: principal.id,
          correlationId: request.id,
        });
      } catch (error) {
        if (error instanceof StaffIdentityAuditWriteError) {
          throw new AppError(
            503,
            "AUDIT_WRITE_FAILED",
            "退出审计写入失败，会话未撤销；请重试或联系管理员。",
            true,
          );
        }
        throw error;
      }
      reply.header(
        "Set-Cookie",
        serializeStaffSessionCookie({
          token: null,
          expiresAt: (options.now ?? (() => new Date()))(),
          secure: requestUsesHttps(request),
        }),
      );
      return {
        data: { sessionId: revoked.id, status: "REVOKED" as const },
        correlationId: request.id,
      };
    },
  );

  app.post("/v1/staff-identity/clinics/onboard", async (request) => {
    const context = requestContext(request);
    const body = clinicOnboardSchema.parse(request.body);
    const onboarding = requireConfigured(
      options.identityOnboardingRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "诊所开通数据源尚未配置。",
    );
    const alreadyOnboarded = await onboarding.clinicHasMembers(context);
    const evaluation = evaluateClinicOnboarding({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      staff: body.staff as ClinicOnboardingStaffMember[],
      ...(body.grantClinicAdminToPhysician === undefined
        ? {}
        : { grantClinicAdminToPhysician: body.grantClinicAdminToPhysician }),
      clinicAlreadyOnboarded: alreadyOnboarded,
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new AppError(409, evaluation.reason, "诊所开通请求被拒绝。", false);
    }

    if (options.identityOnboardingBootstrapEnabled) {
      const verifiedIdentityResolver = requireConfigured(
        options.verifiedIdentityResolver,
        "STAFF_INVITATION_IDENTITY_UNCONFIGURED",
        "诊所开通的可信身份验证尚未配置。",
      );
      const verification =
        await verifiedIdentityResolver.resolveVerifiedIdentity(request);
      if (!isAuthenticatedIdentity(verification)) {
        throw new AppError(
          401,
          "AUTHENTICATION_REQUIRED",
          "空诊所开通前需要有效身份认证。",
          verification.retryable,
        );
      }
      const physician = evaluation.plan.staff.find(
        (member) => member.role === "DOCTOR",
      );
      if (
        !physician ||
        physician.issuer !== verification.issuer ||
        physician.subject !== verification.subject
      ) {
        throw new AppError(
          403,
          "STAFF_IDENTITY_FORBIDDEN",
          "空诊所开通只能绑定当前已验证员工身份。",
          false,
        );
      }
    } else {
      await resolveAuthorizedContext(
        request,
        options,
        authorizationActionIds.CLINIC_ONBOARD,
      );
    }

    try {
      const onboarded = await onboarding.onboardClinic({
        plan: evaluation.plan,
        actorId: evaluation.plan.staff[0]?.subject ?? "unknown",
        correlationId: request.id,
        at: (options.now ?? (() => new Date()))(),
      });
      return { data: onboarded, correlationId: request.id };
    } catch (error) {
      throw mapOnboardingError(error);
    }
  });

  app.post("/v1/staff-identity/qualifications/verify", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.QUALIFICATION_VERIFY,
    );
    const body = verifyQualificationSchema.parse(request.body);
    const onboarding = requireConfigured(
      options.identityOnboardingRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "资格核验数据源尚未配置。",
    );
    try {
      const verified = await onboarding.verifyQualification({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        actorId: principal.id,
        actorRoles: principal.roleAssignments
          .filter((assignment) => assignment.active)
          .map((assignment) => assignment.role),
        actorHasPhysician: principal.clinicalQualifications.some(
          (qualification) =>
            qualification.active &&
            qualification.type === "PHYSICIAN" &&
            qualification.tenantId === context.tenantId &&
            qualification.clinicId === context.clinicId,
        ),
        targetUserId: body.targetUserId,
        requestedType: body.requestedType,
        practitionerReference: body.practitionerReference,
        at: (options.now ?? (() => new Date()))(),
        correlationId: request.id,
      });
      return { data: verified, correlationId: request.id };
    } catch (error) {
      throw mapOnboardingError(error);
    }
  });

  app.post("/v1/staff-identity/credentials/rotate", async (request) => {
    const { context, principal } = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.CREDENTIAL_ROTATE,
    );
    const body = rotateCredentialSchema.parse(request.body);
    const onboarding = requireConfigured(
      options.identityOnboardingRepository,
      "STAFF_IDENTITY_REPOSITORY_UNCONFIGURED",
      "密钥轮换数据源尚未配置。",
    );
    try {
      const rotated = await onboarding.rotateCredential({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        kind: body.kind,
        nextVersion: body.nextVersion,
        actorId: principal.id,
        correlationId: request.id,
      });
      return { data: rotated, correlationId: request.id };
    } catch (error) {
      throw mapOnboardingError(error);
    }
  });
}
