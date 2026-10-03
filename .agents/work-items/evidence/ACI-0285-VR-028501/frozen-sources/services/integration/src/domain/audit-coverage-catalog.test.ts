import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AUDIT_COVERAGE_CATALOG,
  CHK_LEFTOVERS,
  REQUIRED_AUDIT_FAMILIES,
} from "./audit-coverage-catalog.js";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

describe("audit coverage catalog", () => {
  it("covers every required sensitive-operation family", () => {
    const families = new Set(AUDIT_COVERAGE_CATALOG.map((item) => item.family));
    for (const family of REQUIRED_AUDIT_FAMILIES) {
      expect(families.has(family)).toBe(true);
    }
  });

  it("points implemented events at existing source and fail-closed evidence", () => {
    for (const entry of AUDIT_COVERAGE_CATALOG) {
      const sources = entry.sourceFiles.map((relative) => ({
        relative,
        text: readFileSync(path.join(REPO_ROOT, relative), "utf8"),
      }));
      for (const source of sources) {
        expect(source.text.length, source.relative).toBeGreaterThan(0);
      }
      if (entry.status === "IMPLEMENTED") {
        expect(
          sources.some((source) => source.text.includes(entry.event)),
          entry.event,
        ).toBe(true);
      }
      if (entry.failClosedEvidence !== "documented-gap") {
        expect(
          existsSync(path.join(REPO_ROOT, entry.failClosedEvidence)),
          entry.failClosedEvidence,
        ).toBe(true);
      }
    }
  });

  it("requires owner and stop condition on documented gaps", () => {
    const gaps = AUDIT_COVERAGE_CATALOG.filter(
      (item) => item.status === "GAP_DOCUMENTED",
    );
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) {
      expect(gap.owner).toMatch(/@/);
      expect(gap.stopCondition?.length).toBeGreaterThan(8);
    }
  });

  it("keeps TLS/backup/port-scan leftovers open with an owner", () => {
    const leftover = CHK_LEFTOVERS.find(
      (item) => item.id === "CHK-SEC-TLS-BACKUP-PORTSCAN",
    );
    expect(leftover?.status).toBe("OPEN");
    expect(leftover?.owner).toBe("project_owner@ai-clinic-os");
  });
});
