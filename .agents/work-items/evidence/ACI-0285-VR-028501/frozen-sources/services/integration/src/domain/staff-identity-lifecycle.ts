import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * ACI-0108 staff identity lifecycle domain rules.
 * Pure functions only: no HTTP, database, React, or provider SDK imports.
 * Tokens are returned once and only their SHA-256 hashes are persisted.
 */

export const staffRoles = ["DOCTOR", "NURSE", "CLINIC_ADMIN"] as const;
export type StaffRole = (typeof staffRoles)[number];

export function isStaffRole(value: string): value is StaffRole {
  return (staffRoles as readonly string[]).includes(value);
}

// ---------- one-time tokens (invitations and sessions) ----------

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function hashAuthenticationSession(
  issuer: string,
  sessionId: string,
): string {
  return hashToken(`${issuer}\u0000${sessionId}`);
}

export function generateOneTimeToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export type InvitationAcceptanceEvaluation =
  | { outcome: "ACCEPTABLE" }
  | { outcome: "REJECTED"; reason: "ALREADY_USED" | "EXPIRED" | "REVOKED" };

export function evaluateInvitationAcceptance(input: {
  status: string;
  expiresAt: Date;
  at: Date;
}): InvitationAcceptanceEvaluation {
  if (input.status === "ACCEPTED") {
    return { outcome: "REJECTED", reason: "ALREADY_USED" };
  }
  if (input.status === "REVOKED") {
    return { outcome: "REJECTED", reason: "REVOKED" };
  }
  if (input.at.getTime() >= input.expiresAt.getTime()) {
    return { outcome: "REJECTED", reason: "EXPIRED" };
  }
  if (input.status !== "PENDING") {
    return { outcome: "REJECTED", reason: "REVOKED" };
  }
  return { outcome: "ACCEPTABLE" };
}

export type SessionActivityEvaluation =
  | { outcome: "ACTIVE" }
  | { outcome: "REJECTED"; reason: "EXPIRED" | "REVOKED" };

export function evaluateSessionActivity(input: {
  expiresAt: Date;
  revokedAt: Date | null;
  at: Date;
}): SessionActivityEvaluation {
  if (input.revokedAt) {
    return { outcome: "REJECTED", reason: "REVOKED" };
  }
  if (input.at.getTime() >= input.expiresAt.getTime()) {
    return { outcome: "REJECTED", reason: "EXPIRED" };
  }
  return { outcome: "ACTIVE" };
}

// ---------- RFC 6238 TOTP ----------

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(secret: string): Buffer {
  const clean = secret.replace(/=+$/u, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) {
      throw new Error("INVALID_BASE32");
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

function hotp(secretBytes: Buffer, counter: number): string {
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buffer.writeUInt32BE(counter % 2 ** 32, 4);
  const digest = createHmac("sha1", secretBytes).update(buffer).digest();
  const lastByte = digest[digest.length - 1];
  if (lastByte === undefined) {
    throw new Error("HMAC_DIGEST_EMPTY");
  }
  const offset = lastByte & 0x0f;
  // SHA-1 digest is 20 bytes and offset <= 15, so the 4-byte read is in range.
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, "0");
}

export function totpCodeAt(secretBase32: string, counter: number): string {
  return hotp(decodeBase32(secretBase32), counter);
}

/**
 * Constant-time verification over a bounded clock-drift window
 * (default +/- 1 step of 30 seconds). Comparison uses timingSafeEqual on
 * fixed-length buffers; no early exit on the first mismatched candidate.
 */
export function verifyTotpCode(input: {
  secretBase32: string;
  code: string;
  at: Date;
  stepSeconds?: number;
  windowSteps?: number;
}): boolean {
  const stepSeconds = input.stepSeconds ?? 30;
  const windowSteps = input.windowSteps ?? 1;
  const normalized = input.code.replace(/\D/gu, "");
  if (normalized.length !== 6) {
    return false;
  }
  const counter = Math.floor(input.at.getTime() / (stepSeconds * 1000));
  const codeBuffer = Buffer.from(normalized, "utf8");
  let matched = false;
  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    const candidate = totpCodeAt(input.secretBase32, counter + offset);
    const candidateBuffer = Buffer.from(candidate, "utf8");
    if (timingSafeEqual(codeBuffer, candidateBuffer)) {
      matched = true;
    }
  }
  return matched;
}

export function otpauthUrl(input: {
  secretBase32: string;
  issuer: string;
  accountLabel: string;
}): string {
  const params = new URLSearchParams({
    secret: input.secretBase32,
    issuer: input.issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${encodeURIComponent(`${input.issuer}:${input.accountLabel}`)}?${params.toString()}`;
}

// ---------- AES-256-GCM sealing of TOTP shared secrets ----------

export interface SealedSecret {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
}

function encryptionKey(keyHex: string): Buffer {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) {
    throw new Error("MFA_KEY_MUST_BE_32_BYTES_HEX");
  }
  return key;
}

export function sealTotpSecret(
  secretBase32: string,
  keyHex: string,
): SealedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(keyHex), iv);
  const ciphertext = Buffer.concat([
    cipher.update(secretBase32, "utf8"),
    cipher.final(),
  ]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

export function openTotpSecret(sealed: SealedSecret, keyHex: string): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(keyHex),
    sealed.iv,
  );
  decipher.setAuthTag(sealed.authTag);
  const plaintext = Buffer.concat([
    decipher.update(sealed.ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}
