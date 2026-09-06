/**
 * First-boot helper for the ACI-0139 synthetic Medplum lab.
 * Reads the first-party ClientApplication from the lab Postgres (never printed)
 * and writes credentials only to the untracked `.env.integration-lab`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const envPath = path.join(ROOT, ".env.integration-lab");
const examplePath = path.join(ROOT, "infra/docker/integration-lab.env.example");
const postgresContainer = "ai-clinic-os-integration-lab-medplum-postgres-1";

function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    out[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return out;
}

function upsertEnv(filePath, updates) {
  const current = existsSync(filePath)
    ? readFileSync(filePath, "utf8")
    : readFileSync(examplePath, "utf8");
  const keys = new Set(Object.keys(updates));
  const lines = current.split(/\r?\n/).map((line) => {
    const idx = line.indexOf("=");
    if (idx === -1) return line;
    const key = line.slice(0, idx);
    if (!keys.has(key)) return line;
    keys.delete(key);
    return `${key}=${updates[key]}`;
  });
  for (const key of keys) lines.push(`${key}=${updates[key]}`);
  writeFileSync(
    filePath,
    `${lines
      .filter((line, index, all) => !(line === "" && all[index - 1] === ""))
      .join("\n")
      .replace(/\n*$/, "\n")}`,
  );
}

if (!existsSync(envPath)) {
  writeFileSync(envPath, readFileSync(examplePath));
}

const env = {
  ...parseEnv(readFileSync(examplePath, "utf8")),
  ...parseEnv(readFileSync(envPath, "utf8")),
};

const baseUrl = (env.MEDPLUM_LAB_BASE_URL || "http://127.0.0.1:8103/").replace(
  /\/?$/,
  "/",
);

async function waitHealthy(timeoutMs = 180_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${baseUrl}healthcheck`);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error("Medplum healthcheck timed out.");
}

function readSeededClient() {
  const sql = `COPY (SELECT content FROM "ClientApplication" LIMIT 1) TO STDOUT`;
  const raw = execFileSync(
    "docker",
    [
      "exec",
      postgresContainer,
      "psql",
      "-U",
      "medplum",
      "-d",
      "medplum",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();
  const content = JSON.parse(raw);
  if (!content.id || !content.secret) {
    throw new Error("Seeded ClientApplication is missing id or secret.");
  }
  return { id: content.id, secret: content.secret };
}

await waitHealthy();

const seeded =
  env.MEDPLUM_CLIENT_ID && env.MEDPLUM_CLIENT_SECRET
    ? { id: env.MEDPLUM_CLIENT_ID, secret: env.MEDPLUM_CLIENT_SECRET }
    : readSeededClient();

const tokenResponse = await fetch(`${baseUrl}oauth2/token`, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "client_credentials",
    client_id: seeded.id,
    client_secret: seeded.secret,
  }),
});
const tokenJson = await tokenResponse.json();
if (!tokenResponse.ok || !tokenJson.access_token) {
  throw new Error(
    `Medplum client_credentials failed with HTTP ${tokenResponse.status}.`,
  );
}

async function fhirCreate(resource) {
  const response = await fetch(`${baseUrl}fhir/R4/${resource.resourceType}`, {
    method: "POST",
    headers: {
      "content-type": "application/fhir+json",
      authorization: `Bearer ${tokenJson.access_token}`,
    },
    body: JSON.stringify(resource),
  });
  if (!response.ok) {
    throw new Error(
      `FHIR create ${resource.resourceType} failed HTTP ${response.status}.`,
    );
  }
  return response.json();
}

let practitionerRoleId = env.MEDPLUM_LAB_PRACTITIONER_ROLE_ID;
if (!practitionerRoleId) {
  const practitioner = await fhirCreate({
    resourceType: "Practitioner",
    name: [{ text: "Synthetic Lab Physician" }],
  });
  const practitionerRole = await fhirCreate({
    resourceType: "PractitionerRole",
    practitioner: { reference: `Practitioner/${practitioner.id}` },
    code: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/practitioner-role",
            code: "doctor",
          },
        ],
      },
    ],
  });
  practitionerRoleId = practitionerRole.id;
}

upsertEnv(envPath, {
  MEDPLUM_BASE_URL: baseUrl,
  MEDPLUM_CLIENT_ID: seeded.id,
  MEDPLUM_CLIENT_SECRET: seeded.secret,
  MEDPLUM_LAB_PRACTITIONER_ROLE_ID: practitionerRoleId,
  DATABASE_URL: env.DATABASE_URL,
  ACI0139_LIVE_INTEGRATION: "true",
});

console.log(
  "ACI-0139 lab bootstrap complete. Credentials written to untracked .env.integration-lab; secrets not printed.",
);
