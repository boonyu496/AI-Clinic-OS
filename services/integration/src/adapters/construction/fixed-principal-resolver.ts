import type {
  PrincipalResolver,
  RequestPrincipal,
} from "../../ports/principal-resolver.js";

/**
 * 仅供本地建设期显式启用。它故意不读取请求头、Cookie 或请求体，
 * 从而避免客户端冒充临床角色。生产环境必须注入经过认证的 IAM 解析器。
 */
export class FixedDevelopmentPrincipalResolver implements PrincipalResolver {
  constructor(
    private readonly clinicianId: string,
    private readonly tenantId: string,
    private readonly clinicId: string,
  ) {}

  async resolve(): Promise<RequestPrincipal> {
    return {
      id: this.clinicianId,
      roles: ["CLINICIAN"],
      tenantId: this.tenantId,
      clinicIds: [this.clinicId],
    };
  }
}
