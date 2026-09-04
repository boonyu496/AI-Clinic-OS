import {
  evaluateAuthorization,
  type AuthorizationDecision,
  type AuthorizationRequest,
} from "./authorization.js";
import type { AuthorizationService } from "../ports/authorization-service.js";

/** Stateless default policy adapter; it has no identity, session, or storage responsibility. */
export class DefaultAuthorizationService implements AuthorizationService {
  authorize(request: AuthorizationRequest): AuthorizationDecision {
    return evaluateAuthorization(request);
  }
}
