import { describe, expect, it } from "vitest";
import { OidcVerifiedIdentityResolver } from "../../adapters/oidc/oidc-verified-identity-resolver.js";
import {
  createLabFetch,
  liveOidcEnabled,
  requireLiveOidcEnv,
} from "./aci0139-live-env.js";

describe("ACI-0144 loopback HTTPS staff OIDC", () => {
  it("rejects a non-HTTPS issuer at construction", () => {
    expect(
      () =>
        new OidcVerifiedIdentityResolver({
          issuer: "http://127.0.0.1:8443/dex",
          audience: "ai-clinic-integration",
        }),
    ).toThrow(/HTTPS URL/i);
  });

  describe.skipIf(!liveOidcEnabled())("live synthetic lab", () => {
    it("discovers the synthetic issuer over HTTPS and authenticates a password-grant bearer", async () => {
      const env = requireLiveOidcEnv();
      const fetchImpl = createLabFetch(env.caPath);
      const discovery = await fetchImpl(
        `${env.issuer}/.well-known/openid-configuration`,
      );
      expect(discovery.ok).toBe(true);
      const metadata = (await discovery.json()) as {
        issuer?: string;
        token_endpoint?: string;
        jwks_uri?: string;
      };
      expect(metadata.issuer).toBe(env.issuer);
      expect(metadata.token_endpoint?.startsWith("https://")).toBe(true);
      expect(metadata.jwks_uri?.startsWith("https://")).toBe(true);

      const tokenResponse = await fetchImpl(metadata.token_endpoint!, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "password",
          username: env.username,
          password: env.password,
          client_id: env.audience,
          scope: "openid",
        }),
      });
      expect(
        tokenResponse.ok,
        `token endpoint HTTP ${tokenResponse.status}`,
      ).toBe(true);
      const tokenJson = (await tokenResponse.json()) as {
        access_token?: string;
        id_token?: string;
      };
      const bearer = tokenJson.id_token ?? tokenJson.access_token;
      expect(typeof bearer).toBe("string");

      const resolver = new OidcVerifiedIdentityResolver({
        issuer: env.issuer,
        audience: env.audience,
        fetchImpl,
      });
      const identity = await resolver.resolveVerifiedIdentity({
        headers: { authorization: `Bearer ${bearer}` },
      });
      expect(identity.authenticationState).toBe("AUTHENTICATED");
      if (identity.authenticationState !== "AUTHENTICATED") {
        throw new Error("unreachable");
      }
      const payload = JSON.parse(
        Buffer.from(String(bearer).split(".")[1], "base64url").toString("utf8"),
      ) as { sub?: string };
      expect(identity.issuer).toBe(env.issuer);
      expect(identity.subject).toBe(payload.sub);
      expect(
        Buffer.from(String(payload.sub), "base64").toString("utf8"),
      ).toContain("synthetic-doctor-001");
    });
  });
});
