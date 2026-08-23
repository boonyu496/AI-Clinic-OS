import type { IdentityDomainRepository } from "../../ports/identity-domain-repository.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import { IdentityDomainPrincipalResolver } from "./identity-domain-principal-resolver.js";
import {
  OidcVerifiedIdentityResolver,
  type OidcVerifiedIdentityResolverOptions,
} from "../oidc/oidc-verified-identity-resolver.js";

export interface ProductionPrincipalResolverOptions {
  /** OIDC provider and token verification configuration. */
  oidc: OidcVerifiedIdentityResolverOptions;
  /** Server-owned identity store backing principal construction. */
  identityDomainRepository: IdentityDomainRepository;
  /** Injectable clock for deterministic tests. */
  clock?: () => Date;
}

export interface ProductionIdentityRuntime {
  verifiedIdentityResolver: OidcVerifiedIdentityResolver;
  principalResolver: PrincipalResolver;
}

export function createProductionIdentityRuntime(
  options: ProductionPrincipalResolverOptions,
): ProductionIdentityRuntime {
  const verifiedIdentityResolver = new OidcVerifiedIdentityResolver(
    options.oidc,
  );
  return {
    verifiedIdentityResolver,
    principalResolver: new IdentityDomainPrincipalResolver(
      verifiedIdentityResolver,
      options.identityDomainRepository,
      options.clock,
    ),
  };
}

/**
 * Composes the production authentication seam: OIDC bearer-token
 * verification followed by identity-domain principal resolution.
 *
 * The verified-identity boundary never trusts client-supplied role,
 * qualification, tenant, or clinic data; authorization conclusions are
 * derived exclusively from the server-owned identity domain snapshot.
 */
export function createProductionPrincipalResolver(
  options: ProductionPrincipalResolverOptions,
): PrincipalResolver {
  return createProductionIdentityRuntime(options).principalResolver;
}
