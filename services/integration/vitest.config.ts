import { defineConfig } from "vitest/config";

import { integrationVitestProjects } from "./src/testing/vitest-projects.js";

export default defineConfig({
  test: {
    // Only the shared PostgreSQL fixture files run serially (they TRUNCATE
    // overlapping identity tables); every other file stays parallel.
    projects: integrationVitestProjects,
  },
});
