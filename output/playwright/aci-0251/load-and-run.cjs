"use strict";

const { execFileSync, spawnSync } = require("node:child_process");
const path = require("node:path");

const PEM = "C:\\Users\\陈雨\\Downloads\\manus.pem";
const HOST = "root@82.156.85.60";
const SCRIPT = path.join(__dirname, "secret-safe-p0.cjs");

function ssh(remoteCommand) {
  return execFileSync(
    "ssh",
    [
      "-i",
      PEM,
      "-p",
      "22",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=15",
      HOST,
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
if (process.env.ACI251_RESUME_ENCOUNTER_ID) {
  env.ACI251_RESUME_ENCOUNTER_ID = process.env.ACI251_RESUME_ENCOUNTER_ID;
}
if (process.env.ACI251_RECEIPT_ONLY === "1") {
  env.ACI251_RECEIPT_ONLY = "1";
  if (!env.ACI251_RESUME_ENCOUNTER_ID) {
    const encounterId = ssh(
      'test -f /root/aci0251-receipt-encounter.id && test "$(stat -c %a /root/aci0251-receipt-encounter.id)" = 600 && tr -d "\\r\\n" < /root/aci0251-receipt-encounter.id',
    ).trim();
    if (!encounterId) {
      throw new Error("receipt-only resume encounter was not found");
    }
    env.ACI251_RESUME_ENCOUNTER_ID = encounterId;
  }
}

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
