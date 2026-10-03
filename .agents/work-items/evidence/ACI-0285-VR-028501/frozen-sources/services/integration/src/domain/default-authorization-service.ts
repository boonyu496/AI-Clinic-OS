import {
  evaluateAuthorization,
  type AuthorizationDecision,
  type AuthorizationRequest,
} from "./authorization.js";
import type { AuthorizationService } from "../ports/authorization-service.js";

export class DefaultAuthorizationService implements AuthorizationService {
  authorize(request: AuthorizationRequest): AuthorizationDecision {
    return evaluateAuthorization(request);
  }
}
