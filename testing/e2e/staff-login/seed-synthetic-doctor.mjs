/**
 * Seed a synthetic doctor identity mapping from the live Dex subject.
 * Does not print tokens, passwords, or certificate material.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  CERT_FILE,
  COMPOSE_FILE,
  LAB_ENV_PATH,
  ROOT,
  fetchLabHttps,
  loadLabEnv,
  sqlLiteral,
} from "./lab-env.mjs";

const USER_ID = "01540000-0000-4000-8000-000000000001";
const MEMBERSHIP_ID = "01540000-0000-4000-8000-000000000002";
const ROLE_ID = "01540000-0000-4000-8000-000000000003";
const QUAL_ID = "01540000-0000-4000-8000-000000000004";

function decodeJwtPayload(token) {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("OIDC token is not a JWT.");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

const env = loadLabEnv();
if (!existsSync(CERT_FILE)) {
  throw new Error(
    "Loopback lab CA is missing. Run prepare-integration-lab.mjs first.",
  );
}
const ca = readFileSync(CERT_FILE);
const issuer = env.OIDC_ISSUER;
const audience = env.OIDC_AUDIENCE;
const username = env.OIDC_LAB_USERNAME ?? "synthetic-doctor@ai-clinic.local";
const password = env.OIDC_LAB_PASSWORD ?? "password";
const tenantId = env.ACI0154_TENANT_ID ?? env.ACI0139_TENANT_ID ?? "tenant-lab";
const clinicId = env.ACI0154_CLINIC_ID ?? env.ACI0139_CLINIC_ID ?? "clinic-lab";

if (!issuer || !audience) {
  throw new Error(
    "OIDC_ISSUER and OIDC_AUDIENCE are required in .env.integration-lab.",
  );
}

const discovery = await fetchLabHttps(
  `${issuer.replace(/\/$/u, "")}/.well-known/openid-configuration`,
  ca,
);
if (!discovery.ok) {
  throw new Error(`OIDC discovery failed with HTTP ${discovery.status}`);
}
const metadata = await discovery.json();
const tokenResponse = await fetchLabHttps(metadata.token_endpoint, ca, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "password",
    username,
    password,
    client_id: audience,
    scope: "openid",
  }).toString(),
});
if (!tokenResponse.ok) {
  throw new Error(`Password grant failed with HTTP ${tokenResponse.status}`);
}
const tokenJson = await tokenResponse.json();
const bearer = tokenJson.id_token ?? tokenJson.access_token;
if (typeof bearer !== "string") {
  throw new Error("Dex password grant did not return a JWT.");
}
const claims = decodeJwtPayload(bearer);
if (claims.iss !== issuer || typeof claims.sub !== "string") {
  throw new Error(
    "Dex token issuer/subject is not usable for identity mapping.",
  );
}

const sql = `
DELETE FROM identity_qualification_projection WHERE id = ${sqlLiteral(QUAL_ID)} OR membership_id = ${sqlLiteral(MEMBERSHIP_ID)};
DELETE FROM identity_role_assignment WHERE id = ${sqlLiteral(ROLE_ID)} OR membership_id = ${sqlLiteral(MEMBERSHIP_ID)};
DELETE FROM identity_clinic_membership WHERE id = ${sqlLiteral(MEMBERSHIP_ID)};
DELETE FROM identity_user WHERE id = ${sqlLiteral(USER_ID)} OR (issuer = ${sqlLiteral(claims.iss)} AND subject = ${sqlLiteral(claims.sub)});
INSERT INTO identity_user (id, issuer, subject, status)
VALUES (${sqlLiteral(USER_ID)}, ${sqlLiteral(claims.iss)}, ${sqlLiteral(claims.sub)}, 'ACTIVE');
INSERT INTO identity_clinic_membership (id, user_id, tenant_id, clinic_id, status, effective_from)
VALUES (${sqlLiteral(MEMBERSHIP_ID)}, ${sqlLiteral(USER_ID)}, ${sqlLiteral(tenantId)}, ${sqlLiteral(clinicId)}, 'ACTIVE', CURRENT_TIMESTAMP);
INSERT INTO identity_role_assignment (id, membership_id, tenant_id, clinic_id, role, status, effective_from)
VALUES (${sqlLiteral(ROLE_ID)}, ${sqlLiteral(MEMBERSHIP_ID)}, ${sqlLiteral(tenantId)}, ${sqlLiteral(clinicId)}, 'DOCTOR', 'ACTIVE', CURRENT_TIMESTAMP);
INSERT INTO identity_qualification_projection (
  id, membership_id, tenant_id, clinic_id, qualification_type, status, practitioner_reference, effective_from
) VALUES (
  ${sqlLiteral(QUAL_ID)}, ${sqlLiteral(MEMBERSHIP_ID)}, ${sqlLiteral(tenantId)}, ${sqlLiteral(clinicId)},
  'PHYSICIAN', 'ACTIVE', ${sqlLiteral("Practitioner/synthetic-doctor-001")}, CURRENT_TIMESTAMP
);
`;

const result = spawnSync(
  "docker",
  [
    "compose",
    "--env-file",
    LAB_ENV_PATH,
    "-f",
    COMPOSE_FILE,
    "exec",
    "-T",
    "integration-postgres",
    "psql",
    "-U",
    env.INTEGRATION_LAB_POSTGRES_USER,
    "-d",
    env.INTEGRATION_LAB_POSTGRES_DB,
    "-v",
    "ON_ERROR_STOP=1",
  ],
  {
    cwd: ROOT,
    input: sql,
    encoding: "utf8",
    shell: process.platform === "win32",
  },
);
if (result.status !== 0) {
  const detail = (result.stderr || result.stdout || "").trim();
  throw new Error(
    detail ? "Synthetic doctor seed failed." : "Synthetic doctor seed failed.",
  );
}
console.log(
  "ACI-0154 seeded synthetic doctor membership for the live Dex subject (token not printed).",
);
