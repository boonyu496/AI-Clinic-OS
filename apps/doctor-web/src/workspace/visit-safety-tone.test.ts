import { describe, expect, it } from "vitest";
import {
  dockPulseClass,
  syncPulseClass,
  visitSafetyIconClass,
  visitSafetyPanelClass,
} from "./visit-safety-tone";

describe("visit safety tone", () => {
  it("never paints warning or blocked states as a green pass", () => {
    expect(visitSafetyPanelClass("warning")).toContain("--warning");
    expect(visitSafetyPanelClass("danger")).toContain("--danger");
    expect(visitSafetyPanelClass("success")).toContain("--success");
    expect(visitSafetyPanelClass("warning")).not.toContain("--success");
    expect(visitSafetyPanelClass("danger")).not.toContain("--success");
    expect(visitSafetyIconClass("warning")).toContain("--warning");
    expect(visitSafetyIconClass("danger")).toContain("--danger");
    expect(dockPulseClass("warning")).toContain("--warning");
    expect(dockPulseClass("danger")).toContain("--danger");
    expect(dockPulseClass("success")).toContain("--green");
    expect(syncPulseClass(false)).toContain("--warning");
    expect(syncPulseClass(true)).toContain("--green");
  });
});
