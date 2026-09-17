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

  it("keeps danger header and blocked candidate rules off the pass-green token", async () => {
    const { readFileSync } = await import("node:fs");
    const { dirname, join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../styles.css"),
      "utf8",
    );
    expect(css).toMatch(
      /\.v4-safety-check-panel--danger \.v4-safety-check-header[\s\S]{0,80}#fca5a5/,
    );
    expect(css).toContain(".v4-drug-rec-card--blocked");
    expect(css).toContain(".v4-btn-add-mini--blocked");
    expect(css).toContain(".v4-companion-card--assist");
    const dangerHeader = css.match(
      /\.v4-safety-check-panel--danger \.v4-safety-check-header\s*\{[^}]+\}/,
    )?.[0];
    expect(dangerHeader).toBeDefined();
    expect(dangerHeader).not.toContain("#bbf7d0");
    expect(dangerHeader).not.toContain("#10b981");
  });
});
