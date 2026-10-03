import type { AuthenticatedPrincipal } from "../../domain/authorization.js";
import { AppError } from "../../errors.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import type { WorkspaceAccessAuditRepository } from "../../ports/workspace-access-audit-repository.js";

function correlationIdFromRequest(request: unknown): string {
  const id = (request as { id?: unknown } | null | undefined)?.id;
  if (typeof id === "string" && id.length > 0 && id.length <= 128) {
    return id;
  }

  throw new AppError(
    500,
    "CORRELATION_ID_UNAVAILABLE",
    "请求缺少可用的关联标识，无法写入认证审计，系统已拒绝本次受保护访问。",
    false,
  );
}

/**
 * 包装任意 PrincipalResolver：认证成功后必须先写入审计（携带 correlation_id），
 * 审计写入失败时 fail-closed——拒绝本次受保护访问并返回结构化错误，
 * 不得降级为可忽略提示后继续放行。
 *
 * 没有任何生效角色指派的主体不产生带租户/诊所作用域的认证事件，
 * 该主体会在后续服务端授权处被拒绝。
 */
export class AuditedPrincipalResolver implements PrincipalResolver {
  constructor(
    private readonly inner: PrincipalResolver,
    private readonly auditRepository: WorkspaceAccessAuditRepository,
  ) {}

  async resolve(request: unknown): Promise<AuthenticatedPrincipal> {
    const principal = await this.inner.resolve(request);
    const correlationId = correlationIdFromRequest(request);

    try {
      await Promise.all(
        principal.roleAssignments
          .filter((assignment) => assignment.active)
          .map((assignment) =>
            this.auditRepository.recordAuthenticationEvent({
              tenantId: assignment.tenantId,
              clinicId: assignment.clinicId,
              actorId: principal.id,
              actorRole: assignment.role,
              correlationId,
            }),
          ),
      );
    } catch (error) {
      throw new AppError(
        503,
        "AUDIT_WRITE_FAILED",
        "认证审计暂不可用，系统已拒绝本次受保护访问，请稍后重试或联系管理员。",
        true,
        { cause: error },
      );
    }

    return principal;
  }
}
