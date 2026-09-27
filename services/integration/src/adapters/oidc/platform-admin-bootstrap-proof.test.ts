import { createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyBootstrapIdentity } from "./platform-admin-bootstrap-proof.js";

const expected = {
  issuer: "https://idp.example.test",
  audience: "doctor-web",
  subject: "opaque-sub",
  email: "admin@example.test",
};
const now = new Date("2026-09-27T00:00:00Z");
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = {
  ...keys.publicKey.export({ format: "jwk" }),
  kid: "bootstrap-key",
  use: "sig",
};
const options = {
  clock: () => now,
  fetchImpl: async (input: string | URL | Request) =>
    Response.json(
      String(input).endsWith("openid-configuration")
        ? { issuer: expected.issuer, jwks_uri: expected.issuer + "/keys" }
        : { keys: [jwk] },
    ),
};
const claims = {
  iss: expected.issuer,
  aud: expected.audience,
  sub: expected.subject,
  email: expected.email,
  email_verified: true,
  exp: now.getTime() / 1000 + 600,
};
function token(values: Record<string, unknown>): string {
  const encode = (o: unknown) =>
    Buffer.from(JSON.stringify(o)).toString("base64url");
  const input = encode({ alg: "RS256", kid: jwk.kid }) + "." + encode(values);
  return (
    input +
    "." +
    createSign("SHA256")
      .update(input)
      .sign(keys.privateKey)
      .toString("base64url")
  );
}
describe("platform administrator bootstrap identity boundary", () => {
  it("accepts an issuer-signed, current token bound to the exact dedicated account", async () => {
    expect(
      await verifyBootstrapIdentity(token(claims), expected, options),
    ).toBe(true);
  });
  it.each([
    { iss: "https://other.example.test" },
    { aud: "other-client" },
    { sub: "other-sub" },
    { exp: now.getTime() / 1000 - 1 },
    { email: "other@example.test" },
    { email_verified: false },
  ])(
    "rejects valid signatures with wrong account, provider, client or time claims: %j",
    async (change) => {
      expect(
        await verifyBootstrapIdentity(
          token({ ...claims, ...change }),
          expected,
          options,
        ),
      ).toBe(false);
    },
  );
  it("rejects unsigned caller JSON and payload tampering", async () => {
    expect(
      await verifyBootstrapIdentity(JSON.stringify(claims), expected, options),
    ).toBe(false);
    const parts = token(claims).split(".");
    parts[1] = Buffer.from(
      JSON.stringify({ ...claims, email: "other@example.test" }),
    ).toString("base64url");
    expect(
      await verifyBootstrapIdentity(parts.join("."), expected, options),
    ).toBe(false);
  });
});
