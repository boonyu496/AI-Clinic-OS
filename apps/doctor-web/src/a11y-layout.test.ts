import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const styles = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "styles.css"),
  "utf8",
);

describe("Doctor Web accessibility layout contract", () => {
  it("does not force a 1024px minimum width and reflows login and patient search at 320 CSS px", () => {
    expect(styles).not.toMatch(/min-width:\s*1024px/);
    expect(styles).toContain("@media (max-width: 720px)");
    expect(styles).toContain("min-height: var(--clinic-touch-min)");
    expect(styles).toContain(".font-scale-control");
    expect(styles).toContain(".skip-link");
    expect(styles).toContain(".perspective-switcher");
  });
});
