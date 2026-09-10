import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";

const live = process.env.ACI0154_BROWSER_E2E === "true";

function inheritedEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  return env;
}

const config: PlaywrightTestConfig = {
  testDir: "./e2e",
  fullyParallel: false,
  retries: 0,
  timeout: live ? 120_000 : 30_000,
  expect: { timeout: live ? 20_000 : 8_000 },
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
  },
  projects: live
    ? [{ name: "live", testMatch: "live.spec.ts" }]
    : [{ name: "unconfigured", testMatch: "unconfigured.spec.ts" }],
};

if (!live) {
  config.webServer = {
    command:
      "corepack pnpm exec vite --host 127.0.0.1 --port 5173 --strictPort",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...inheritedEnv(),
      VITE_STAFF_OIDC_ISSUER: "",
      VITE_STAFF_OIDC_CLIENT_ID: "",
      VITE_STAFF_OIDC_AUTHORIZATION_ENDPOINT: "",
      VITE_STAFF_OIDC_TOKEN_ENDPOINT: "",
    },
  };
}

export default defineConfig(config);
