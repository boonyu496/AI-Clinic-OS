import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  completeAuthorizationCallback,
  createAuthorizationUrl,
  type StaffOidcConfig,
} from "./oidc-client";

const NOW = Date.parse("2026-09-08T12:00:00.000Z");
const config: StaffOidcConfig = {
  issuer: "https://idp.example.test",
  clientId: "doctor-web",
  authorizationEndpoint: "https://idp.example.test/authorize",
  tokenEndpoint: "https://idp.example.test/token",
  redirectUri: "http://localhost:5173/auth/callback",
  scope: "openid profile email",
};

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

beforeEach(() => {
  sessionStorage.clear();
});

describe("Doctor Web OIDC Authorization Code + PKCE", () => {
  it("creates an S256 authorization request and stores only one-time transaction state", async () => {
    const authorizationUrl = await createAuthorizationUrl(config, {
      storage: sessionStorage,
      now: () => NOW,
    });
    const url = new URL(authorizationUrl);

    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem(sessionStorage.key(0)!)).not.toContain(
      "access_token",
    );
  });

  it("rejects a callback with a mismatched CSRF state before token exchange", async () => {
    await createAuthorizationUrl(config, {
      storage: sessionStorage,
      now: () => NOW,
    });
    const fetchImpl = vi.fn();

    await expect(
      completeAuthorizationCallback(
        `${config.redirectUri}?code=code-1&state=wrong-state`,
        config,
        { storage: sessionStorage, now: () => NOW, fetchImpl },
      ),
    ).rejects.toMatchObject({
      code: "OIDC_STATE_INVALID",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it("exchanges a valid callback with its verifier and returns only an in-memory bearer", async () => {
    const authorizationUrl = await createAuthorizationUrl(config, {
      storage: sessionStorage,
      now: () => NOW,
    });
    const state = new URL(authorizationUrl).searchParams.get("state");
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        access_token: "synthetic-access-token",
        refresh_token: "must-not-be-returned",
        token_type: "Bearer",
        expires_in: 300,
      }),
    );

    const result = await completeAuthorizationCallback(
      `${config.redirectUri}?code=authorization-code&state=${state}`,
      config,
      { storage: sessionStorage, now: () => NOW, fetchImpl },
    );

    expect(result).toEqual({
      accessToken: "synthetic-access-token",
      expiresAt: NOW + 300_000,
    });
    expect(result).not.toHaveProperty("refreshToken");
    const request = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(String(request.body)).toContain("code_verifier=");
    expect(String(request.body)).not.toContain("must-not-be-returned");
    expect(sessionStorage.length).toBe(0);
  });

  it("maps an IdP callback error without contacting the token endpoint", async () => {
    const fetchImpl = vi.fn();

    await expect(
      completeAuthorizationCallback(
        `${config.redirectUri}?error=access_denied&error_description=no`,
        config,
        { storage: sessionStorage, now: () => NOW, fetchImpl },
      ),
    ).rejects.toMatchObject({
      code: "OIDC_PROVIDER_ACCESS_DENIED",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
