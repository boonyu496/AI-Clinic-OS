import { createSign, generateKeyPairSync } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  OidcVerifiedIdentityResolver,
  type OidcVerifiedIdentityResolverOptions,
} from "./oidc-verified-identity-resolver.js";

const ISSUER = "https://idp.example.com";
const AUDIENCE = "clinic-integration";
const NOW = new Date("2026-08-23T00:00:00Z");
const IAT = Math.floor(NOW.getTime() / 1000) - 600;
const EXP = Math.floor(NOW.getTime() / 1000) + 600;

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function rsaKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const publicJwk = publicKey.export({ format: "jwk" }) as Record<
    string,
    unknown
  >;
  publicJwk.kid = "test-rsa-key";
  publicJwk.use = "sig";
  return { publicJwk, privateKey };
}

function ecKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const publicJwk = publicKey.export({ format: "jwk" }) as Record<
    string,
    unknown
  >;
  publicJwk.kid = "test-ec-key";
  publicJwk.use = "sig";
  return { publicJwk, privateKey };
}

function signToken(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  privateKey: KeyObject,
  dsaEncoding?: "ieee-p1363",
): string {
  const signingInput =
    base64Url(JSON.stringify(header)) + "." + base64Url(JSON.stringify(claims));
  const signer = createSign("sha256");
  signer.update(signingInput);
  const signature = dsaEncoding
    ? signer.sign({ key: privateKey, dsaEncoding })
    : signer.sign(privateKey);
  return signingInput + "." + base64Url(signature);
}

interface ProviderFixture {
  discoveryStatus?: number;
  discoveryBody?: Record<string, unknown>;
  jwksKeys?: readonly Record<string, unknown>[];
}

function stubFetch(fixture: ProviderFixture) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request) => {
    const target = String(url);
    calls.push(target);
    if (target === ISSUER + "/.well-known/openid-configuration") {
      if (
        fixture.discoveryStatus !== undefined &&
        fixture.discoveryStatus !== 200
      ) {
        return new Response("error", { status: fixture.discoveryStatus });
      }
      return Response.json(
        fixture.discoveryBody ?? {
          issuer: ISSUER,
          jwks_uri: ISSUER + "/.well-known/jwks.json",
        },
      );
    }
    return Response.json({ keys: fixture.jwksKeys ?? [] });
  });
  return { fetchImpl, calls };
}

function resolverOptions(
  overrides: Partial<OidcVerifiedIdentityResolverOptions> = {},
) {
  return {
    issuer: ISSUER,
    audience: AUDIENCE,
    clock: () => NOW,
    ...overrides,
  };
}

const validClaims = {
  iss: ISSUER,
  sub: "staff-1",
  aud: AUDIENCE,
  exp: EXP,
  iat: IAT,
  jti: "session-1",
};

describe("OidcVerifiedIdentityResolver", () => {
  it("verifies a valid RS256 bearer token and maps bounded identity fields", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      validClaims,
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result.authenticationState).toBe("AUTHENTICATED");
    if (result.authenticationState !== "AUTHENTICATED") return;
    expect(result.issuer).toBe(ISSUER);
    expect(result.subject).toBe("staff-1");
    expect(result.sessionId).toBe("session-1");
    expect(result.expiresAt.toISOString()).toBe(
      new Date(EXP * 1000).toISOString(),
    );
    expect(result.authenticationMethods).toEqual(["oidc"]);
    expect(result.authenticationStrength).toBe("oidc_jwt_bearer");
  });

  it("uses the OIDC sid claim ahead of jti for the server session key", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      { ...validClaims, sid: "oidc-login-session" },
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "AUTHENTICATED",
      sessionId: "oidc-login-session",
    });
  });

  it("verifies a valid ES256 bearer token with a raw signature", async () => {
    const { publicJwk, privateKey } = ecKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "ES256", kid: "test-ec-key" },
      validClaims,
      privateKey,
      "ieee-p1363",
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result.authenticationState).toBe("AUTHENTICATED");
  });

  it("accepts an audience list that contains the expected audience", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      { ...validClaims, aud: ["other-client", AUDIENCE] },
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result.authenticationState).toBe("AUTHENTICATED");
  });

  it("returns ASSERTION_MISSING when no bearer token is present", async () => {
    const provider = stubFetch({});
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );

    const result = await resolver.resolveVerifiedIdentity({ headers: {} });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_MISSING",
      retryable: false,
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("returns ASSERTION_MALFORMED for a structurally invalid token", async () => {
    const provider = stubFetch({});
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer not-a-jwt" },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_MALFORMED",
    });
  });

  it("rejects the none algorithm to prevent algorithm confusion", async () => {
    const provider = stubFetch({});
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token =
      base64Url(JSON.stringify({ alg: "none" })) +
      "." +
      base64Url(JSON.stringify(validClaims)) +
      ".";

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_INVALID",
    });
  });

  it("rejects HMAC algorithms", async () => {
    const provider = stubFetch({});
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "HS256", kid: "test-rsa-key" },
      validClaims,
      generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_INVALID",
    });
  });

  it("returns ASSERTION_INVALID for a tampered signature", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      validClaims,
      privateKey,
    );
    const segments = token.split(".");
    const flipped =
      segments[2]!.slice(0, -2) + (segments[2]!.endsWith("AA") ? "BB" : "AA");

    const result = await resolver.resolveVerifiedIdentity({
      headers: {
        authorization:
          "Bearer " + segments[0] + "." + segments[1] + "." + flipped,
      },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_INVALID",
    });
  });

  it("returns ASSERTION_INVALID when the audience does not match", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      { ...validClaims, aud: "someone-else" },
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_INVALID",
    });
  });

  it("returns ASSERTION_EXPIRED for an expired token", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      { ...validClaims, exp: IAT },
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_EXPIRED",
    });
  });

  it("returns a retryable provider failure when discovery is unavailable", async () => {
    const provider = stubFetch({ discoveryStatus: 500 });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const { privateKey } = rsaKeyPair();
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      validClaims,
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "IDENTITY_PROVIDER_UNAVAILABLE",
      retryable: true,
    });
  });

  it("fails closed when the discovery issuer does not match configuration", async () => {
    const provider = stubFetch({
      discoveryBody: {
        issuer: "https://evil.example.com",
        jwks_uri: ISSUER + "/jwks",
      },
    });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const { privateKey } = rsaKeyPair();
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      validClaims,
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "IDENTITY_PROVIDER_UNAVAILABLE",
    });
  });

  it("refreshes the JWKS once for an unknown key id and then fails closed", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    void publicJwk;
    const token = signToken(
      { alg: "RS256", kid: "unknown-key" },
      validClaims,
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_INVALID",
    });
    const jwksCalls = provider.calls.filter((url) =>
      url.endsWith("/jwks.json"),
    );
    expect(jwksCalls).toHaveLength(2);
  });

  it("caches discovery metadata across consecutive verifications", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      validClaims,
      privateKey,
    );
    const request = { headers: { authorization: "Bearer " + token } };

    await resolver.resolveVerifiedIdentity(request);
    await resolver.resolveVerifiedIdentity(request);

    const discoveryCalls = provider.calls.filter((url) =>
      url.endsWith("/openid-configuration"),
    );
    expect(discoveryCalls).toHaveLength(1);
  });

  it("rejects a not-before claim in the future beyond allowed skew", async () => {
    const { publicJwk, privateKey } = rsaKeyPair();
    const provider = stubFetch({ jwksKeys: [publicJwk] });
    const resolver = new OidcVerifiedIdentityResolver(
      resolverOptions({ fetchImpl: provider.fetchImpl as typeof fetch }),
    );
    const token = signToken(
      { alg: "RS256", kid: "test-rsa-key" },
      { ...validClaims, nbf: EXP + 3600 },
      privateKey,
    );

    const result = await resolver.resolveVerifiedIdentity({
      headers: { authorization: "Bearer " + token },
    });

    expect(result).toMatchObject({
      authenticationState: "UNAUTHENTICATED",
      failureCode: "ASSERTION_INVALID",
    });
  });

  it("refuses to construct with a non-HTTPS issuer", () => {
    expect(
      () =>
        new OidcVerifiedIdentityResolver(
          resolverOptions({ issuer: "http://idp.example.com" }),
        ),
    ).toThrow();
  });
});
