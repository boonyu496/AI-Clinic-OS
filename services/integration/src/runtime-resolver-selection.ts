import type { Environment } from "./config.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";

export type RuntimeResolverMode =
  "development_fixed" | "production_verified" | "test_injected" | "disabled";

export type RuntimeResolverSelection =
  | {
      mode: "development_fixed";
      principalResolver: PrincipalResolver;
      protectedTrafficReady: boolean;
    }
  | {
      mode: "test_injected";
      principalResolver: PrincipalResolver;
      protectedTrafficReady: boolean;
    }
  | {
      mode: "production_verified" | "disabled";
      principalResolver?: never;
      protectedTrafficReady: false;
      reason: string;
    };

export interface RuntimeResolverDependencies {
  environment: Pick<
    Environment,
    | "NODE_ENV"
    | "DEVELOPMENT_CLINICAL_WRITES"
    | "DATABASE_URL"
    | "DEVELOPMENT_CLINICIAN_ID"
    | "DEVELOPMENT_TENANT_ID"
    | "DEVELOPMENT_CLINIC_ID"
    | "IAM_RUNTIME_MODE"
  >;
  developmentResolverFactory: () => PrincipalResolver;
  injectedResolver?: PrincipalResolver;
}

/**
 * Selects a resolver only from trusted server composition inputs.
 * Request data and client-visible state are intentionally absent from this API.
 */
export function selectRuntimeResolver(
  dependencies: RuntimeResolverDependencies,
): RuntimeResolverSelection {
  if (dependencies.injectedResolver) {
    return {
      mode: "test_injected",
      principalResolver: dependencies.injectedResolver,
      protectedTrafficReady: true,
    };
  }

  const { environment } = dependencies;
  const developmentInputsComplete = Boolean(
    environment.DATABASE_URL &&
    environment.DEVELOPMENT_CLINICIAN_ID &&
    environment.DEVELOPMENT_TENANT_ID &&
    environment.DEVELOPMENT_CLINIC_ID,
  );

  const requestedMode = environment.IAM_RUNTIME_MODE;
  if (requestedMode === "production_verified") {
    return {
      mode: "production_verified",
      protectedTrafficReady: false,
      reason: "Production resolver integration is not implemented in WP-01-G.",
    };
  }
  if (requestedMode === "disabled") {
    return {
      mode: "disabled",
      protectedTrafficReady: false,
      reason: "Runtime resolver is explicitly disabled.",
    };
  }

  if (
    environment.NODE_ENV === "development" &&
    (requestedMode === undefined || requestedMode === "development_fixed") &&
    environment.DEVELOPMENT_CLINICAL_WRITES &&
    developmentInputsComplete
  ) {
    return {
      mode: "development_fixed",
      principalResolver: dependencies.developmentResolverFactory(),
      protectedTrafficReady: true,
    };
  }

  return {
    mode: "disabled",
    protectedTrafficReady: false,
    reason: "No approved runtime resolver is configured.",
  };
}
