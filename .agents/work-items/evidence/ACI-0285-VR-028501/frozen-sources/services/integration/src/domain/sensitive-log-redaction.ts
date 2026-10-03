export const OPERATIONAL_LOG_REDACTION_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
  "authorization",
  "cookie",
  "access_token",
  "refresh_token",
  "client_secret",
  "password",
  "DATABASE_URL",
  "err.message",
  "errorMessage",
  "stack",
] as const;

const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT_LIKE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._~+/=-]+/gi;
const CONNECTION_STRING = /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:]+:[^@\s]+@/gi;
const CHINESE_ID =
  /\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g;

export function redactSensitiveText(value: string): string {
  return value
    .replace(BEARER_TOKEN, "Bearer [REDACTED]")
    .replace(JWT_LIKE, "[REDACTED_TOKEN]")
    .replace(CONNECTION_STRING, (match) => {
      const schemeEnd = match.indexOf("://");
      const scheme = schemeEnd >= 0 ? match.slice(0, schemeEnd + 3) : "";
      return `${scheme}[REDACTED]@`;
    })
    .replace(CHINESE_ID, "[REDACTED_ID]");
}
