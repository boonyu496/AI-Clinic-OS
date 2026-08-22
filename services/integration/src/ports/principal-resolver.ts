import type { AuthenticatedPrincipal } from "../domain/authorization.js";

export type { AuthenticatedPrincipal } from "../domain/authorization.js";

/**
 * 生产实现必须由经过验证的会话、JWT 或 IAM 上下文生成 principal。
 * 不得信任浏览器自报的姓名、角色、资格、tenant 或 clinic 请求头。
 */
export interface PrincipalResolver {
  resolve(request: unknown): Promise<AuthenticatedPrincipal>;
}
