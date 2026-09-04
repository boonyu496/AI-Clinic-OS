import type {
  AuthorizationDecision,
  AuthorizationRequest,
} from "../domain/authorization.js";

/**
 * Server-side authorization decision boundary. Implementations must use only a
 * trusted principal and server-derived protected resource scope.
 */
export interface AuthorizationService {
  authorize(request: AuthorizationRequest): AuthorizationDecision;
}
