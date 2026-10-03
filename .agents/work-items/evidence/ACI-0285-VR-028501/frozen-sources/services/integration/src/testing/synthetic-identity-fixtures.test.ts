import { describe, expect, it } from "vitest";
import {
  syntheticVerifiedIdentity,
  SyntheticVerifiedIdentityResolver,
} from "./synthetic-identity-fixtures.js";

describe("SyntheticVerifiedIdentityResolver", () => {
  it("emits only bounded authenticated identity data", async () => {
    const resolver = new SyntheticVerifiedIdentityResolver(
      syntheticVerifiedIdentity({
        authenticationStrength: "synthetic-strength",
      }),
    );

    const result = await resolver.verifyRequestIdentity({
      issuer: "attacker-issuer",
      subject: "attacker-subject",
      role: "CLINIC_ADMIN",
      qualification: "PHYSICIAN",
      tenantId: "attacker-tenant",
      clinicId: "attacker-clinic",
    });

    expect(result).toEqual(
      expect.objectContaining({
        issuer: "https://synthetic-idp.example.test",
        subject: "synthetic-subject-1",
        authenticationState: "AUTHENTICATED",
        sessionId: "synthetic-session-1",
        authenticationMethods: ["synthetic"],
      }),
    );
    expect(Object.keys(result).sort()).toEqual(
      [
        "authenticationMethods",
        "authenticationState",
        "authenticationStrength",
        "authenticatedAt",
        "expiresAt",
        "issuer",
        "sessionId",
        "subject",
      ].sort(),
    );
    expect(result).not.toHaveProperty("role");
    expect(result).not.toHaveProperty("qualification");
    expect(result).not.toHaveProperty("tenantId");
    expect(result).not.toHaveProperty("clinicId");
  });

  it("returns defensive copies of bounded metadata", async () => {
    const resolver = new SyntheticVerifiedIdentityResolver(
      syntheticVerifiedIdentity(),
    );
    const first = await resolver.resolveVerifiedIdentity({});

    if (first.authenticationState === "AUTHENTICATED") {
      first.authenticationMethods.push("mutated");
      first.authenticatedAt.setUTCFullYear(2030);
    }

    const second = await resolver.resolveVerifiedIdentity({});

    expect(second).toMatchObject({ authenticationMethods: ["synthetic"] });
    if (second.authenticationState === "AUTHENTICATED") {
      expect(second.authenticatedAt).toEqual(
        new Date("2026-08-20T23:55:00.000Z"),
      );
    }
  });

  it("returns a stable, safe unauthenticated result without provider data", async () => {
    const resolver = new SyntheticVerifiedIdentityResolver({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_EXPIRED",
      retryable: false,
    });

    await expect(resolver.resolveVerifiedIdentity({})).resolves.toEqual({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_EXPIRED",
      retryable: false,
    });
  });
});
