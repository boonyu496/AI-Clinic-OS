import { describe, expect, it } from "vitest";

import { integrationVitestProjects } from "./vitest-projects.js";

describe("integration vitest projects", () => {
  it("serializes only the shared PostgreSQL fixture files", () => {
    const sharedPostgres = integrationVitestProjects.find(
      (project) => project.test.name === "shared-postgres",
    );

    expect(sharedPostgres).toBeDefined();
    expect(sharedPostgres?.test.include).toEqual([
      "src/database/*.postgres.test.ts",
    ]);
    expect(sharedPostgres?.test.fileParallelism).toBe(false);
  });

  it("keeps every other test file parallel", () => {
    const unit = integrationVitestProjects.find(
      (project) => project.test.name === "unit",
    );

    expect(unit).toBeDefined();
    expect(unit?.test.exclude).toContain("src/database/*.postgres.test.ts");
    expect(unit?.test.fileParallelism).toBeUndefined();
  });

  it("does not leak the global whole-suite serialization flag", () => {
    expect(integrationVitestProjects).toHaveLength(2);
    for (const project of integrationVitestProjects) {
      expect(Object.hasOwn(project.test, "fileParallelism")).toBe(
        project.test.name === "shared-postgres",
      );
    }
  });
});
