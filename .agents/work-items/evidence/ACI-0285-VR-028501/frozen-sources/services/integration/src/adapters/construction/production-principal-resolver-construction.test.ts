import { createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AppError } from "../../errors.js";
import { InMemoryIdentityDomainRepository } from "./in-memory-identity-domain-repository.js";
import { createProductionPrincipalResolver } from "./production-principal-resolver-construction.js";
import type { IdentityDomainSnapshot } from "../../domain/identity-domain.js";

const ISSUER = "https://idp.example.com";
const AUDIENCE = "clinic-integration";
const NOW = new Date("2026-08-23T00:00:00Z");
const IAT = Math.floor(NOW.getTime() / 1000) - 600;
const EXP = Math.floor(NOW.getTime() / 1000) + 600;

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

const { publicKey: sharedPublicKey, privateKey: sharedPrivateKey } =
  generateKeyPairSync("rsa", { modulusLength: 2048 });
const sharedPublicJwk = sharedPublicKey.export({ format: "jwk" }) as Record<
  string,
  unknown
>;
sharedPublicJwk.kid = "test-rsa-key";
sharedPublicJwk.use = "sig";

function signRs256Token(claims: Record<string, unknown>): string {
  const signingInput =
    base64Url(JSON.stringify({ alg: "RS256", kid: "test-rsa-key" })) +
    "." +
    base64Url(JSON.stringify(claims));
  const signer = createSign("sha256");
  signer.update(signingInput);
  return signingInput + "." + base64Url(signer.sign(sharedPrivateKey));
}

function stubFetch(jwksKeys: readonly Record<string, unknown>[]) {
  return async (url: string | URL | Request) => {
    const target = String(url);
    if (target === ISSUER + "/.well-known/openid-configuration") {
      return Response.json({
        issuer: ISSUER,
        jwks_uri: ISSUER + "/.well-known/jwks.json",
      });
    }
    return Response.json({ keys: jwksKeys });
  };
}

const snapshot: IdentityDomainSnapshot = {
  user: {
    userId: "user-1",
    issuer: ISSUER,
    subject: "staff-1",
    status: "ACTIVE",
    identityVersion: 1,
  },
  clinicMemberships: [
    {
      membershipId: "membership-1",
      userId: "user-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      status: "ACTIVE",
      membershipVersion: 1,
    },
  ],
  roleAssignments: [
    {
      roleAssignmentId: "assignment-1",
      membershipId: "membership-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      role: "DOCTOR",
      status: "ACTIVE",
      assignmentVersion: 1,
    },
  ],
  qualificationProjections: [
    {
      qualificationId: "qualification-1",
      membershipId: "membership-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      type: "PHYSICIAN",
      status: "ACTIVE",
      qualificationVersion: 1,
      practitionerReference: "PractitionerRole/synthetic-role-1",
    },
  ],
};

function buildResolver() {
  return createProductionPrincipalResolver({
    oidc: {
      issuer: ISSUER,
      audience: AUDIENCE,
      clock: () => NOW,
      fetchImpl: stubFetch([sharedPublicJwk]) as typeof fetch,
    },
    identityDomainRepository: new InMemoryIdentityDomainRepository([snapshot]),
    clock: () => NOW,
  });
}

describe("createProductionPrincipalResolver", () => {
  it("resolves an authenticated staff principal from a valid OIDC token", async () => {
    const resolver = buildResolver();
    const token = signRs256Token({
      iss: ISSUER,
      sub: "staff-1",
      aud: AUDIENCE,
      exp: EXP,
      iat: IAT,
      jti: "session-1",
    });

    const principal = await resolver.resolve({
      headers: { authorization: "Bearer " + token },
    });

    expect(principal.id).toBe("user-1");
    expect(principal.roleAssignments).toEqual([
      {
        role: "DOCTOR",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
      },
    ]);
    expect(principal.clinicMemberships).toEqual([
      { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ]);
    expect(principal.clinicalQualifications).toEqual([
      {
        type: "PHYSICIAN",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
        practitionerReference: "PractitionerRole/synthetic-role-1",
      },
    ]);
  });

  it("fails closed with AUTHENTICATION_REQUIRED for an unknown subject", async () => {
    const resolver = buildResolver();
    const token = signRs256Token({
      iss: ISSUER,
      sub: "unknown-staff",
      aud: AUDIENCE,
      exp: EXP,
      iat: IAT,
    });

    await expect(
      resolver.resolve({ headers: { authorization: "Bearer " + token } }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  });

  it("fails closed with AUTHENTICATION_REQUIRED for a tampered token", async () => {
    const resolver = buildResolver();
    const token = signRs256Token({
      iss: ISSUER,
      sub: "staff-1",
      aud: AUDIENCE,
      exp: EXP,
      iat: IAT,
    });
    const segments = token.split(".");
    const signature = segments[2];
    if (!signature) throw new Error("test token signature is missing");
    const tamperedSignature =
      (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
    const tampered = segments[0] + "." + segments[1] + "." + tamperedSignature;

    await expect(
      resolver.resolve({ headers: { authorization: "Bearer " + tampered } }),
    ).rejects.toBeInstanceOf(AppError);
  });
});
