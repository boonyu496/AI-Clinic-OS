import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "./config.js";
import {
  selectRuntimeResolver,
  type RuntimeResolverDependencies,
} from "./runtime-resolver-selection.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";

const resolver: PrincipalResolver = {
  resolve: vi.fn(),
};

const developmentEnvironment = {
  NODE_ENV: "development" as const,
  DEVELOPMENT_CLINICAL_WRITES: true,
  DATABASE_URL: "postgres://localhost/clinic",
  DEVELOPMENT_CLINICIAN_ID: "doctor-1",
  DEVELOPMENT_TENANT_ID: "tenant-a",
  DEVELOPMENT_CLINIC_ID: "clinic-a",
  IAM_RUNTIME_MODE: undefined,
};

function dependencies(
  overrides: Partial<RuntimeResolverDependencies["environment"]> = {},
): RuntimeResolverDependencies {
  return {
    environment: { ...developmentEnvironment, ...overrides },
    developmentResolverFactory: vi.fn(() => resolver),
  };
}

describe("runtime resolver selection", () => {
  it("selects the fixed resolver only from complete development configuration", () => {
    const factory = vi.fn(() => resolver);
    const result = selectRuntimeResolver({
      ...dependencies(),
      developmentResolverFactory: factory,
    });

    expect(result.mode).toBe("development_fixed");
    expect(result.principalResolver).toBe(resolver);
    expect(result.protectedTrafficReady).toBe(true);
    expect(factory).toHaveBeenCalledOnce();
  });

  it("does not fall back from explicit production mode to development", () => {
    const factory = vi.fn(() => resolver);
    const result = selectRuntimeResolver({
      ...dependencies({ IAM_RUNTIME_MODE: "production_verified" }),
      developmentResolverFactory: factory,
    });

    // ACI-0107b: without OIDC configuration and a production resolver
    // factory the runtime stays fail-closed instead of falling back.
    expect(result.mode).toBe("disabled");
    expect(result.protectedTrafficReady).toBe(false);
    expect("principalResolver" in result).toBe(false);
    expect(factory).not.toHaveBeenCalled();
  });

  it("uses test injection explicitly and independently of client-shaped data", () => {
    const result = selectRuntimeResolver({
      ...dependencies({ IAM_RUNTIME_MODE: "disabled" }),
      injectedResolver: resolver,
    });

    expect(result.mode).toBe("test_injected");
    expect(result.principalResolver).toBe(resolver);
  });

  it("fails closed when development configuration is incomplete", () => {
    const result = selectRuntimeResolver(
      dependencies({ DEVELOPMENT_CLINIC_ID: undefined }),
    );

    expect(result.mode).toBe("disabled");
    expect(result.protectedTrafficReady).toBe(false);
    expect("principalResolver" in result).toBe(false);
  });
});

describe("runtime configuration validation", () => {
  it("rejects production mode combined with development settings", () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: "production",
        IAM_RUNTIME_MODE: "production_verified",
        DEVELOPMENT_CLINICAL_WRITES: "true",
        DEVELOPMENT_CLINICIAN_ID: "doctor-1",
        DEVELOPMENT_TENANT_ID: "tenant-a",
        DEVELOPMENT_CLINIC_ID: "clinic-a",
        DATABASE_URL: "postgres://localhost/clinic",
      }),
    ).toThrow(/production_verified cannot be combined/);
  });

  it("rejects development_fixed outside development", () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: "production",
        IAM_RUNTIME_MODE: "development_fixed",
      }),
    ).toThrow(/development_fixed may only/);
  });

  it("rejects unknown runtime mode", () => {
    expect(() =>
      parseEnvironment({ IAM_RUNTIME_MODE: "unknown_mode" }),
    ).toThrow();
  });
});
