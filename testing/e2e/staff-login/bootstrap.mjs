/**
 * Prepare the ACI-0154 synthetic browser-login lab:
 * loopback TLS, Dex/Caddy, Integration Postgres, migrations, doctor seed.
 * Does not start Medplum or ERPNext. Does not print secrets.
 */
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  CERT_FILE,
  LAB_ENV_EXAMPLE,
  LAB_ENV_PATH,
  ROOT,
  dockerCompose,
  loadLabEnv,
  run,
  waitForHttpsOk,
} from "./lab-env.mjs";

export async function bootstrapBrowserE2eLab() {
  if (!existsSync(LAB_ENV_PATH)) {
    copyFileSync(LAB_ENV_EXAMPLE, LAB_ENV_PATH);
    console.log(
      "Wrote untracked .env.integration-lab from the example placeholders.",
    );
  }

  run("node", [path.join(ROOT, "infra/docker/prepare-integration-lab.mjs")]);
  if (!existsSync(CERT_FILE)) {
    throw new Error("prepare-integration-lab.mjs did not mint the lab CA.");
  }

  dockerCompose(["up", "-d", "integration-postgres", "dex", "oidc-proxy"]);

  const env = loadLabEnv();
  const issuer = env.OIDC_ISSUER;
  if (!issuer) {
    throw new Error("OIDC_ISSUER is required in .env.integration-lab.");
  }
  const { readFileSync } = await import("node:fs");
  const ca = readFileSync(CERT_FILE);
  await waitForHttpsOk(
    `${issuer.replace(/\/$/u, "")}/.well-known/openid-configuration`,
    ca,
    90_000,
  );

  run(
    "corepack",
    ["pnpm", "--filter", "@ai-clinic/integration", "run", "db:migrate"],
    {
      env: {
        DATABASE_URL: env.DATABASE_URL,
      },
    },
  );

  run("node", [
    path.join(ROOT, "testing/e2e/staff-login/seed-synthetic-doctor.mjs"),
  ]);

  console.log(
    "ACI-0154 synthetic login lab is up (Dex, Caddy, Integration Postgres, seeded doctor).",
  );
  return env;
}

const entry = process.argv[1];
if (entry && pathToFileURL(path.resolve(entry)).href === import.meta.url) {
  await bootstrapBrowserE2eLab();
}
