import type {
  AuthorizationDecision,
  AuthorizationRequest,
} from "../domain/authorization.js";

/**
 * 服务端授权边界。实现必须只使用可信 principal 与受保护资源范围作出决策，
 * 不得从浏览器状态、前端权限标记或调用方请求头推导授权结论。
 */
export interface AuthorizationService {
  authorize(request: AuthorizationRequest): AuthorizationDecision;
}
