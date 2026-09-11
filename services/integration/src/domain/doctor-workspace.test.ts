import { describe, expect, it } from "vitest";
import { overlayIdentityConfirmation } from "./doctor-workspace.js";

describe("overlayIdentityConfirmation", () => {
  it("records only when a bound confirmation receipt exists for the encounter", () => {
    expect(overlayIdentityConfirmation(true)).toBe("recorded");
    expect(overlayIdentityConfirmation(false)).toBe("not-recorded");
  });
});
