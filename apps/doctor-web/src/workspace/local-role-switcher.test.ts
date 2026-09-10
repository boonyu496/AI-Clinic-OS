import { describe, expect, it } from "vitest";
import { isLocalRoleSwitcherEnabled } from "./local-role-switcher";

describe("isLocalRoleSwitcherEnabled", () => {
  it("never enables the walkthrough switcher in a production build", () => {
    expect(
      isLocalRoleSwitcherEnabled({
        DEV: false,
        PROD: true,
        VITE_ALLOW_LOCAL_ROLE_SWITCHER: "true",
      }),
    ).toBe(false);
  });

  it("enables the switcher in Vite DEV without a token", () => {
    expect(
      isLocalRoleSwitcherEnabled({
        DEV: true,
        PROD: false,
      }),
    ).toBe(true);
  });

  it("allows a non-production drill flag when not PROD", () => {
    expect(
      isLocalRoleSwitcherEnabled({
        DEV: false,
        PROD: false,
        VITE_ALLOW_LOCAL_ROLE_SWITCHER: "true",
      }),
    ).toBe(true);
  });
});
