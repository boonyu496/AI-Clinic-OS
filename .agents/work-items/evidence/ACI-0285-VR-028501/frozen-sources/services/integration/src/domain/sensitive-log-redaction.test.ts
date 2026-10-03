import { describe, expect, it } from "vitest";
import {
  OPERATIONAL_LOG_REDACTION_PATHS,
  redactSensitiveText,
} from "./sensitive-log-redaction.js";

describe("sensitive log redaction", () => {
  it("declares pino paths for secrets, cookies and connection strings", () => {
    expect(OPERATIONAL_LOG_REDACTION_PATHS).toEqual(
      expect.arrayContaining([
        "req.headers.authorization",
        "req.headers.cookie",
        "access_token",
        "refresh_token",
        "client_secret",
        "password",
        "DATABASE_URL",
      ]),
    );
  });

  it("redacts bearer tokens, connection passwords and identity numbers", () => {
    const raw =
      "Authorization Bearer do-not-log-this-token postgres://clinic:DO_NOT_LOG_DATABASE_PASSWORD@127.0.0.1:5432/db id=110101199001011234";
    const redacted = redactSensitiveText(raw);
    expect(redacted).not.toContain("do-not-log-this-token");
    expect(redacted).not.toContain("DO_NOT_LOG_DATABASE_PASSWORD");
    expect(redacted).not.toContain("110101199001011234");
    expect(redacted).toContain("[REDACTED]");
    expect(redacted).toContain("[REDACTED_ID]");
  });
});
