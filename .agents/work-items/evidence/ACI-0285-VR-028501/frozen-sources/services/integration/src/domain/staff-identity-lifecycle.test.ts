import { describe, expect, it } from "vitest";
import {
  decodeBase32,
  encodeBase32,
  evaluateInvitationAcceptance,
  evaluateSessionActivity,
  generateOneTimeToken,
  hashToken,
  openTotpSecret,
  sealTotpSecret,
  totpCodeAt,
  verifyTotpCode,
} from "./staff-identity-lifecycle.js";

const RFC6238_SECRET_BASE32 = encodeBase32(
  Buffer.from("12345678901234567890", "utf8"),
);

describe("one-time tokens", () => {
  it("generates unique tokens whose hash is stable and never equal to the token", () => {
    const first = generateOneTimeToken();
    const second = generateOneTimeToken();

    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toBe(hashToken(first.token));
    expect(first.tokenHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(first.tokenHash).not.toContain(first.token);
  });
});

describe("invitation acceptance evaluation", () => {
  const future = new Date("2026-09-01T00:00:00Z");
  const past = new Date("2026-08-01T00:00:00Z");

  it("accepts a pending, unexpired invitation", () => {
    expect(
      evaluateInvitationAcceptance({
        status: "PENDING",
        expiresAt: future,
        at: past,
      }),
    ).toEqual({ outcome: "ACCEPTABLE" });
  });

  it("rejects an already accepted invitation as replay", () => {
    expect(
      evaluateInvitationAcceptance({
        status: "ACCEPTED",
        expiresAt: future,
        at: past,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "ALREADY_USED" });
  });

  it("rejects an expired invitation", () => {
    expect(
      evaluateInvitationAcceptance({
        status: "PENDING",
        expiresAt: past,
        at: past,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "EXPIRED" });
  });

  it("rejects a revoked invitation", () => {
    expect(
      evaluateInvitationAcceptance({
        status: "REVOKED",
        expiresAt: future,
        at: past,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "REVOKED" });
  });
});

describe("session activity evaluation", () => {
  const now = new Date("2026-08-23T06:00:00Z");

  it("keeps an unrevoked, unexpired session active", () => {
    expect(
      evaluateSessionActivity({
        expiresAt: new Date(now.getTime() + 60_000),
        revokedAt: null,
        at: now,
      }),
    ).toEqual({ outcome: "ACTIVE" });
  });

  it("rejects a revoked session even before expiry", () => {
    expect(
      evaluateSessionActivity({
        expiresAt: new Date(now.getTime() + 60_000),
        revokedAt: new Date(now.getTime() - 1_000),
        at: now,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "REVOKED" });
  });

  it("rejects an expired session", () => {
    expect(
      evaluateSessionActivity({
        expiresAt: now,
        revokedAt: null,
        at: now,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "EXPIRED" });
  });
});

describe("RFC 6238 TOTP", () => {
  // RFC 6238 appendix test vector (SHA-1): T=59s -> last 6 digits 287082.
  it("matches the RFC 6238 SHA-1 reference vector", () => {
    expect(totpCodeAt(RFC6238_SECRET_BASE32, 1)).toBe("287082");
  });

  it("verifies the current code within the default drift window", () => {
    const at = new Date(59_000);
    expect(
      verifyTotpCode({
        secretBase32: RFC6238_SECRET_BASE32,
        code: "287082",
        at,
      }),
    ).toBe(true);
  });

  it("accepts the previous step inside the bounded window", () => {
    expect(
      verifyTotpCode({
        secretBase32: RFC6238_SECRET_BASE32,
        code: totpCodeAt(RFC6238_SECRET_BASE32, 0),
        at: new Date(59_000),
      }),
    ).toBe(true);
  });

  it("rejects a wrong code and a malformed code", () => {
    expect(
      verifyTotpCode({
        secretBase32: RFC6238_SECRET_BASE32,
        code: "000001",
        at: new Date(59_000),
      }),
    ).toBe(false);
    expect(
      verifyTotpCode({
        secretBase32: RFC6238_SECRET_BASE32,
        code: "12ab45",
        at: new Date(59_000),
      }),
    ).toBe(false);
  });

  it("round-trips base32 encoding", () => {
    const bytes = Buffer.from([1, 2, 3, 4, 250]);
    expect(decodeBase32(encodeBase32(bytes))).toEqual(bytes);
  });
});

describe("AES-256-GCM secret sealing", () => {
  const keyHex = "a".repeat(64);

  it("seals and opens a TOTP secret without exposing plaintext material", () => {
    const sealed = sealTotpSecret(RFC6238_SECRET_BASE32, keyHex);

    expect(Buffer.from(sealed.ciphertext).toString("utf8")).not.toContain(
      RFC6238_SECRET_BASE32,
    );
    expect(openTotpSecret(sealed, keyHex)).toBe(RFC6238_SECRET_BASE32);
  });

  it("fails closed when ciphertext or auth tag is tampered with", () => {
    const sealed = sealTotpSecret(RFC6238_SECRET_BASE32, keyHex);
    sealed.ciphertext = Buffer.concat([
      sealed.ciphertext.subarray(0, 4),
      Buffer.from([sealed.ciphertext[4] ^ 0xff]),
      sealed.ciphertext.subarray(5),
    ]);

    expect(() => openTotpSecret(sealed, keyHex)).toThrow();
  });

  it("rejects keys that are not 32 bytes of hex", () => {
    expect(() => sealTotpSecret(RFC6238_SECRET_BASE32, "abcd")).toThrow(
      "MFA_KEY_MUST_BE_32_BYTES_HEX",
    );
  });
});
