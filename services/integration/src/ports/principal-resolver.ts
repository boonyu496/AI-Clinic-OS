export interface RequestPrincipal {
  id: string;
  roles: readonly string[];
  tenantId: string;
  clinicIds: readonly string[];
}

/**
 * 生产实现必须由经过验证的会话/JWT/IAM 上下文生成 principal，
 * 不得信任浏览器自报的姓名、角色、tenant 或 clinic 请求头来授予临床权限。
 */
export interface PrincipalResolver {
  resolve(request: unknown): Promise<RequestPrincipal>;
}
