import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // PostgreSQL integration fixtures reset shared identity tables. Running test
    // files in parallel can delete another file's membership rows mid-assertion.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
