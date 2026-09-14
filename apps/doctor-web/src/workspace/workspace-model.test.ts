import { describe, expect, it } from "vitest";
import {
  staffOperatorLabel,
  workspaceGreeting,
  workspaceUserChip,
} from "./workspace-model";

describe("staff operator presentation", () => {
  it("shows the server display name and role without clinic-local identifiers", () => {
    expect(
      staffOperatorLabel({
        workspaceRole: "DOCTOR",
        displayName: "张医生",
      }),
    ).toBe("张医生 · 医生");
    expect(staffOperatorLabel({ workspaceRole: "NURSE" })).toBe(
      "姓名未建立 · 护士",
    );
    expect(workspaceGreeting("DOCTOR", "张医生 · 医生")).toBe("早上好，张医生");
    expect(workspaceGreeting("DOCTOR")).toBe("早上好，医生");
    expect(workspaceUserChip("DOCTOR")).toBe("医生");
  });
});
