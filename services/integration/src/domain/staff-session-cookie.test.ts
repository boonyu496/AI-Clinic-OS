import { describe, expect, it } from "vitest";
import {
  hashStaffSessionResumeToken,
  issueStaffSessionResumeToken,
  readStaffSessionCookie,
  requestUsesHttps,
  serializeStaffSessionCookie,
  STAFF_SESSION_COOKIE_NAME,
} from "./staff-session-cookie.js";

describe("staff session resume cookie", () => {
  it("issues an opaque token hashed at rest and readable from Cookie", () => {
    const issued = issueStaffSessionResumeToken();
    expect(issued.token).not.toBe(issued.tokenHash);
    expect(issued.tokenHash).toBe(hashStaffSessionResumeToken(issued.token));
    const header = serializeStaffSessionCookie({
      token: issued.token,
      expiresAt: new Date("2026-09-14T12:00:00.000Z"),
      secure: true,
      now: new Date("2026-09-14T00:00:00.000Z"),
    });
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Secure");
    expect(header).toContain(`${STAFF_SESSION_COOKIE_NAME}=${issued.token}`);
    expect(readStaffSessionCookie(header.split(";")[0])).toBe(issued.token);
  });

  it("clears the cookie on logout and rejects undersized values", () => {
    expect(
      serializeStaffSessionCookie({
        token: null,
        expiresAt: new Date(),
        secure: false,
      }),
    ).toContain("Max-Age=0");
    expect(
      readStaffSessionCookie("clinic_staff_session=short"),
    ).toBeUndefined();
    expect(requestUsesHttps({ protocol: "http" })).toBe(false);
    expect(
      requestUsesHttps({
        protocol: "http",
        headers: { "x-forwarded-proto": "https" },
      }),
    ).toBe(true);
  });
});
