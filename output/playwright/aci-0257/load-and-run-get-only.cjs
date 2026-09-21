"use strict";

const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function requiredExistingPath(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(
      `${name} is required; fail closed without a reviewer-local path`,
    );
  }
  const resolved = path.resolve(String(value).trim());
  if (!fs.existsSync(resolved)) {
    throw new Error(`${name} path does not exist`);
  }
  return resolved;
}

const identityFile = requiredExistingPath("ACI0257_SSH_IDENTITY_FILE");
const knownHosts = requiredExistingPath("ACI0257_SSH_KNOWN_HOSTS");
const host = process.env.ACI0257_SSH_HOST || "root@82.156.85.60";
const emptyKnownHosts = process.platform === "win32" ? "NUL" : "/dev/null";
const SCRIPT = path.join(__dirname, "..", "aci-0251", "secret-safe-p0.cjs");

function ssh(remoteCommand) {
  return execFileSync(
    "ssh",
    [
      "-i",
      identityFile,
      "-p",
      "22",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=15",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      `UserKnownHostsFile=${knownHosts}`,
      "-o",
      "GlobalKnownHostsFile=" + emptyKnownHosts,
      host,
      remoteCommand,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

function parseCreds(raw) {
  const values = {};
  for (const line of raw.split(/\r?\n/u)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    values[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  return values;
}

const raw = ssh(
  'install -d -m 700 /root && test -f /root/aci0249-synthetic-physician-login.txt && test "$(stat -c %a /root/aci0249-synthetic-physician-login.txt)" = 600 && cat /root/aci0249-synthetic-physician-login.txt',
);
const creds = parseCreds(raw);
const email = creds.email || creds.idp_email || "physician-01@clinic.local";
const password = creds.idp_password;
const totpSecret = creds.totp_secret_base32;
if (!email || !password || !totpSecret) {
  throw new Error("isolated credential environment is incomplete");
}

const env = { ...process.env };
env.ACI251_EMAIL = email;
env.ACI251_PASSWORD = password;
env.ACI251_TOTP_SECRET = totpSecret;
env.ACI251_RECEIPT_ONLY = "1";
const encounterId = ssh(
  'test -f /root/aci0251-receipt-encounter.id && test "$(stat -c %a /root/aci0251-receipt-encounter.id)" = 600 && tr -d "\\r\\n" < /root/aci0251-receipt-encounter.id',
).trim();
if (!encounterId) {
  throw new Error("receipt-only resume encounter was not found");
}
env.ACI251_RESUME_ENCOUNTER_ID = encounterId;

const result = spawnSync(process.execPath, [SCRIPT], {
  env,
  stdio: "inherit",
  windowsHide: true,
});

delete env.ACI251_EMAIL;
delete env.ACI251_PASSWORD;
delete env.ACI251_TOTP_SECRET;
delete env.ACI251_RESUME_ENCOUNTER_ID;
process.exit(result.status === null ? 1 : result.status);
