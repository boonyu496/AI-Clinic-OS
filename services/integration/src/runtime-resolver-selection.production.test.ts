import { describe, expect, it, vi } from "vitest";
import type { PrincipalResolver } from "./ports/principal-resolver.js";
import { selectRuntimeResolver } from "./runtime-resolver-selection.js";

const resolver: PrincipalResolver = {
  resolve: async () => {
    throw new Error("not used");
  },
} as unknown as PrincipalResolver;

function dependencies(env: Record<string, string | undefined>) {
  return {
    environment: { NODE_ENV: "production", ...env },
    developmentResolverFactory: () => resolver,
  };
}

describe("runtime resolver selection (ACI-0107b production wiring)", () => {
  it("assembles the production resolver when OIDC config and factory are present", () => {
    const productionFactory = vi.fn(() => resolver);
    const result = selectRuntimeResolver({
      ...dependencies({
        IAM_RUNTIME_MODE: "production_verified",
        OIDC_ISSUER: "https://idp.example.com",
        OIDC_AUDIENCE: "ai-clinic-integration",
      }),
      productionResolverFactory: productionFactory,
    });

    expect(result.mode).toBe("production_verified");
    expect(result.protectedTrafficReady).toBe(true);
    if (result.mode !== "production_verified") throw new Error("unreachable");
    expect(result.principalResolver).toBe(resolver);
    expect(productionFactory).toHaveBeenCalledOnce();
    expect(productionFactory).toHaveBeenCalledWith({
      oidcIssuer: "https://idp.example.com",
      oidcAudience: "ai-clinic-integration",
    });
  });

  it("stays fail-closed when the production factory is missing", () => {
    const result = selectRuntimeResolver({
      ...dependencies({
        IAM_RUNTIME_MODE: "production_verified",
        OIDC_ISSUER: "https://idp.example.com",
        OIDC_AUDIENCE: "ai-clinic-integration",
      }),
    });

    expect(result.mode).toBe("disabled");
    expect(result.protectedTrafficReady).toBe(false);
    expect("principalResolver" in result).toBe(false);
    if (result.mode !== "disabled") throw new Error("unreachable");
    expect(result.reason).toMatch(/persistent identity domain repository/);
  });

  it("stays fail-closed when OIDC issuer or audience is missing", () => {
    const productionFactory = vi.fn(() => resolver);
    const partial = selectRuntimeResolver({
      ...dependencies({
        IAM_RUNTIME_MODE: "production_verified",
        OIDC_ISSUER: "https://idp.example.com",
      }),
      productionResolverFactory: productionFactory,
    });
    expect(partial.mode).toBe("disabled");
    expect(partial.protectedTrafficReady).toBe(false);

    const missingBoth = selectRuntimeResolver({
      ...dependencies({ IAM_RUNTIME_MODE: "production_verified" }),
      productionResolverFactory: productionFactory,
    });
    expect(missingBoth.mode).toBe("disabled");
    expect(missingBoth.protectedTrafficReady).toBe(false);
    expect(productionFactory).not.toHaveBeenCalled();
  });
});
