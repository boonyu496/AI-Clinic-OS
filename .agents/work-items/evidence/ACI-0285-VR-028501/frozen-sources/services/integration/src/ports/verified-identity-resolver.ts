export type AuthenticationState = "AUTHENTICATED" | "UNAUTHENTICATED";

export type IdentityVerificationFailureCode =
  | "ASSERTION_MISSING"
  | "ASSERTION_MALFORMED"
  | "ASSERTION_INVALID"
  | "ASSERTION_EXPIRED"
  | "ASSERTION_REVOKED"
  | "IDENTITY_PROVIDER_UNAVAILABLE";

export interface BoundedAuthenticationMetadata {
  sessionId: string;
  authenticatedAt: Date;
  expiresAt: Date;
  authenticationMethods: readonly string[];
  authenticationStrength?: string;
}

/**
 * Result emitted only after a server-side identity boundary has verified the
 * caller. It contains no business role, qualification, tenant, clinic,
 * membership, patient, resource scope, or authorization conclusion.
 */
export interface VerifiedIdentity extends BoundedAuthenticationMetadata {
  issuer: string;
  subject: string;
  authenticationState: "AUTHENTICATED";
}

export interface IdentityVerificationFailure {
  authenticationState: "UNAUTHENTICATED";
  failureCode: IdentityVerificationFailureCode;
  retryable: boolean;
}

export type IdentityVerificationResult =
  VerifiedIdentity | IdentityVerificationFailure;

export function isAuthenticatedIdentity(
  result: IdentityVerificationResult,
): result is VerifiedIdentity {
  return result.authenticationState === "AUTHENTICATED";
}

/**
 * Future provider adapters may validate OIDC, JWT, or a server-side session
 * assertion and map it to this bounded result. This is a mapping boundary
 * only; F3 provides no provider, token, session, or secret implementation.
 */
export interface VerifiedIdentityProviderAdapter {
  verifyRequestIdentity(request: unknown): Promise<IdentityVerificationResult>;
}

/**
 * The route-facing identity seam. Implementations must not trust client input
 * and must fail closed when verification is absent or unavailable.
 */
export interface VerifiedIdentityResolver extends VerifiedIdentityProviderAdapter {
  resolveVerifiedIdentity(
    request: unknown,
  ): Promise<IdentityVerificationResult>;
}
