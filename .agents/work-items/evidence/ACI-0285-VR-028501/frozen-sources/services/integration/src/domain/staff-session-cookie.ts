import { generateOneTimeToken, hashToken } from "./staff-identity-lifecycle.js";

export const STAFF_SESSION_COOKIE_NAME = "clinic_staff_session";

const TOKEN_MIN_LENGTH = 32;
const TOKEN_MAX_LENGTH = 128;

export function issueStaffSessionResumeToken(): {
  token: string;
  tokenHash: string;
} {
  return generateOneTimeToken();
}

export function hashStaffSessionResumeToken(token: string): string {
  return hashToken(token);
}

export function readStaffSessionCookie(
  cookieHeader: string | string[] | undefined,
): string | undefined {
  const header = Array.isArray(cookieHeader)
    ? cookieHeader.join("; ")
    : cookieHeader;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    if (name !== STAFF_SESSION_COOKIE_NAME) continue;
    try {
      const value = decodeURIComponent(part.slice(separator + 1).trim());
      if (
        value.length >= TOKEN_MIN_LENGTH &&
        value.length <= TOKEN_MAX_LENGTH &&
        /^[A-Za-z0-9_-]+$/u.test(value)
      ) {
        return value;
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function serializeStaffSessionCookie(input: {
  token: string | null;
  expiresAt: Date;
  secure: boolean;
  now?: Date;
}): string {
  if (!input.token) {
    return `${STAFF_SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
  }
  const now = input.now ?? new Date();
  const maxAge = Math.max(
    0,
    Math.floor((input.expiresAt.getTime() - now.getTime()) / 1000),
  );
  const parts = [
    `${STAFF_SESSION_COOKIE_NAME}=${encodeURIComponent(input.token)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (input.secure) parts.push("Secure");
  return parts.join("; ");
}

export function requestUsesHttps(request: {
  protocol?: string;
  headers?: Record<string, unknown>;
}): boolean {
  if (request.protocol === "https") return true;
  const forwarded = request.headers?.["x-forwarded-proto"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return value === "https";
}
