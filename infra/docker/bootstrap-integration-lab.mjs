/**
 * First-boot helper for the ACI-0139 synthetic Medplum lab.
 * Reads the first-party ClientApplication from the lab Postgres (never printed)
 * and writes credentials only to the untracked `.env.integration-lab`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import path from "node:path";
import { URL } from "node:url";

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

function fetchLabHttps(urlString, ca) {
  const url = new URL(urlString);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: { accept: "application/json" },
        ca,
      },
      (res) => {
        res.resume();
        const status = res.statusCode ?? 0;
        resolve({ ok: status >= 200 && status < 300, status });
      },
    );
    req.on("error", reject);
    req.end();
  });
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
  OIDC_ISSUER: "https://127.0.0.1:8443/dex",
  OIDC_AUDIENCE: "ai-clinic-integration",
  OIDC_LAB_CA_FILE: "infra/docker/.integration-lab-certs/lab.crt",
  ACI0144_LIVE_OIDC: "true",
});

const caPath = path.join(ROOT, "infra/docker/.integration-lab-certs/lab.crt");
if (!existsSync(caPath)) {
  throw new Error(
    "Loopback lab certificate missing. Run node infra/docker/prepare-integration-lab.mjs first.",
  );
}
const caPem = readFileSync(caPath);
const oidcIssuer = "https://127.0.0.1:8443/dex";
const oidcStarted = Date.now();
let oidcReady = false;
while (Date.now() - oidcStarted < 180_000) {
  try {
    const discovery = await fetchLabHttps(
      `${oidcIssuer}/.well-known/openid-configuration`,
      caPem,
    );
    if (discovery.ok) {
      oidcReady = true;
      break;
    }
  } catch {
    // Proxy or Dex still starting.
  }
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
if (!oidcReady) {
  throw new Error("OIDC HTTPS discovery timed out.");
}

console.log(
  "ACI-0139/ACI-0144 lab bootstrap complete. Credentials written to untracked .env.integration-lab; secrets not printed.",
);
