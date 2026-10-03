import type { AuthenticatedPrincipal } from "../../domain/authorization.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";

/**
 * 仅供本地建设期显式启用。它故意不读取请求头、Cookie 或请求体，
 * 从而避免客户端冒充岗位角色、成员关系或临床资格。生产环境必须注入经过认证的 IAM 解析器。
 */
export class FixedDevelopmentPrincipalResolver implements PrincipalResolver {
  constructor(
    private readonly clinicianId: string,
    private readonly tenantId: string,
    private readonly clinicId: string,
  ) {}

  async resolve(): Promise<AuthenticatedPrincipal> {
    const scope = { tenantId: this.tenantId, clinicId: this.clinicId };

    return {
      id: this.clinicianId,
      roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications: [
        {
          type: "PHYSICIAN",
          ...scope,
          active: true,
          practitionerReference: `PractitionerRole/${this.clinicianId}`,
        },
      ],
    };
  }
}
