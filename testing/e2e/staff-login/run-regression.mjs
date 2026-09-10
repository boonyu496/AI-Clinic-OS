/**
 * ACI-0154 regression runner.
 * Default: unconfigured Playwright (no OIDC, fail-closed login shell).
 * --live: bootstrap the synthetic lab, start Integration + Doctor Web, then
 * run the browser login + doctor workspace mount suite.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { bootstrapBrowserE2eLab } from "./bootstrap.mjs";
import { CERT_FILE, ROOT, waitForHttpOk } from "./lab-env.mjs";

const live = process.argv.includes("--live");
const children = [];

function spawnLogged(command, args, extraEnv) {
  const child = spawn(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...extraEnv },
    shell: process.platform === "win32",
    stdio: "inherit",
  });
  children.push(child);
  return child;
}

function stopChildren() {
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
}

process.on("exit", stopChildren);
process.on("SIGINT", () => {
  stopChildren();
  process.exit(1);
});

function runPlaywright(extraEnv) {
  const install = spawnSync(
    "corepack",
    [
      "pnpm",
      "--filter",
      "@ai-clinic/doctor-web",
      "exec",
      "playwright",
      "install",
      "chromium",
    ],
    {
      cwd: ROOT,
      env: { ...process.env, ...extraEnv },
      stdio: "inherit",
      shell: process.platform === "win32",
    },
  );
  if (install.status !== 0) {
    process.exit(install.status ?? 1);
  }
  const result = spawnSync(
    "corepack",
    ["pnpm", "--filter", "@ai-clinic/doctor-web", "exec", "playwright", "test"],
    {
      cwd: ROOT,
      env: { ...process.env, ...extraEnv },
      stdio: "inherit",
      shell: process.platform === "win32",
    },
  );
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (!live) {
  runPlaywright({ ACI0154_BROWSER_E2E: "" });
  process.exit(0);
}

const env = await bootstrapBrowserE2eLab();
const tenantId = env.ACI0154_TENANT_ID ?? env.ACI0139_TENANT_ID ?? "tenant-lab";
const clinicId = env.ACI0154_CLINIC_ID ?? env.ACI0139_CLINIC_ID ?? "clinic-lab";
if (!existsSync(CERT_FILE)) {
  throw new Error("Lab CA missing after bootstrap.");
}

spawnLogged(
  "corepack",
  ["pnpm", "--filter", "@ai-clinic/integration", "run", "dev"],
  {
    DATABASE_URL: env.DATABASE_URL,
    IAM_RUNTIME_MODE: "production_verified",
    MFA_ENFORCEMENT_ENABLED: "false",
    NODE_ENV: "development",
    NODE_EXTRA_CA_CERTS: CERT_FILE,
    OIDC_ISSUER: env.OIDC_ISSUER,
    OIDC_AUDIENCE: env.OIDC_AUDIENCE,
    INTEGRATION_HOST: "127.0.0.1",
    INTEGRATION_PORT: "3001",
  },
);

const issuer = env.OIDC_ISSUER.replace(/\/$/u, "");
spawnLogged(
  "corepack",
  ["pnpm", "--filter", "@ai-clinic/doctor-web", "run", "dev"],
  {
    VITE_CLINIC_TENANT_ID: tenantId,
    VITE_CLINIC_ID: clinicId,
    VITE_STAFF_OIDC_ISSUER: issuer,
    VITE_STAFF_OIDC_CLIENT_ID: env.OIDC_AUDIENCE,
    VITE_STAFF_OIDC_AUTHORIZATION_ENDPOINT: `${issuer}/auth`,
    VITE_STAFF_OIDC_TOKEN_ENDPOINT: `${issuer}/token`,
    VITE_STAFF_OIDC_REDIRECT_URI: "http://127.0.0.1:5173/auth/callback",
    VITE_STAFF_OIDC_SCOPE: "openid profile email",
  },
);

await waitForHttpOk("http://127.0.0.1:3001/health/live", 90_000);
await waitForHttpOk("http://127.0.0.1:5173", 90_000);

const username = env.OIDC_LAB_USERNAME ?? "synthetic-doctor@ai-clinic.local";
const password = env.OIDC_LAB_PASSWORD ?? "password";

runPlaywright({
  ACI0154_BROWSER_E2E: "true",
  ACI0154_OIDC_USERNAME: username,
  ACI0154_OIDC_PASSWORD: password,
  ACI0154_TENANT_ID: tenantId,
  ACI0154_CLINIC_ID: clinicId,
});

stopChildren();
console.log("ACI-0154 live browser regression completed.");
