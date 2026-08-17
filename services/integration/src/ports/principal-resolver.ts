export interface RequestPrincipal {
  id: string;
  roles: readonly string[];
}

/**
 * 生产实现必须由经过验证的会话/JWT/IAM 上下文生成 principal，
 * 不得信任浏览器自报的姓名、角色或请求头来授予临床写权限。
 */
export interface PrincipalResolver {
  resolve(request: unknown): Promise<RequestPrincipal>;
}
