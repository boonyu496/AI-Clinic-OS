"use strict";

const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function requiredExistingPath(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(
      `${name} is required; fail closed without an operator-local path`,
    );
  }
  const resolved = path.resolve(String(value).trim());
  if (!fs.existsSync(resolved)) {
    throw new Error(`${name} path does not exist`);
  }
  return resolved;
}

const identityFile = requiredExistingPath("ACI0261_SSH_IDENTITY_FILE");
const knownHosts = requiredExistingPath("ACI0261_SSH_KNOWN_HOSTS");
const host = process.env.ACI0261_SSH_HOST || "root@82.156.85.60";
const emptyKnownHosts = process.platform === "win32" ? "NUL" : "/dev/null";
const SCRIPT = path.join(__dirname, "remaining-p0.cjs");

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
  'test -f /root/aci0249-synthetic-physician-login.txt && test "$(stat -c %a /root/aci0249-synthetic-physician-login.txt)" = 600 && cat /root/aci0249-synthetic-physician-login.txt',
);
const creds = parseCreds(raw);
const email = creds.email || creds.idp_email || "physician-01@clinic.local";
const password = creds.idp_password;
const totpSecret = creds.totp_secret_base32;
if (!email || !password || !totpSecret) {
  throw new Error("isolated credential environment is incomplete");
}

const encounterId = ssh(
  'test -f /root/aci0251-receipt-encounter.id && test "$(stat -c %a /root/aci0251-receipt-encounter.id)" = 600 && tr -d "\\r\\n" < /root/aci0251-receipt-encounter.id',
).trim();
if (!encounterId) {
  throw new Error("authorized synthetic encounter was not found");
}

const net = require("node:net");
const { spawn } = require("node:child_process");

function waitForPort(port, host = "127.0.0.1", timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function tryConnect() {
      const socket = new net.Socket();
      socket.setTimeout(1000);
      socket.on("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.on("error", () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for port ${port}`));
        } else {
          setTimeout(tryConnect, 300);
        }
      });
      socket.on("timeout", () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for port ${port}`));
        } else {
          setTimeout(tryConnect, 300);
        }
      });
      socket.connect(port, host);
    }
    tryConnect();
  });
}

(async () => {
  const env = { ...process.env };
  env.ACI261_EMAIL = email;
  env.ACI261_PASSWORD = password;
  env.ACI261_TOTP_SECRET = totpSecret;
  env.ACI261_RESUME_ENCOUNTER_ID = encounterId;

  console.log("Starting SSH loopback tunnel...");
  const tunnel = spawn(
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
      "ExitOnForwardFailure=yes",
      "-o",
      "ServerAliveInterval=15",
      "-o",
      "ServerAliveCountMax=3",
      "-o",
      `UserKnownHostsFile=${knownHosts}`,
      "-o",
      "GlobalKnownHostsFile=" + emptyKnownHosts,
      "-N",
      "-L",
      "127.0.0.1:443:127.0.0.1:443",
      "-L",
      "127.0.0.1:80:127.0.0.1:80",
      host,
    ],
    { stdio: "pipe", windowsHide: true },
  );

  tunnel.on("error", (err) => {
    console.error("SSH tunnel error:", err);
  });

  try {
    await waitForPort(443);
    console.log("SSH loopback tunnel ready on 127.0.0.1:443.");

    const result = spawnSync(process.execPath, [SCRIPT], {
      env,
      stdio: "inherit",
      windowsHide: true,
    });

    process.exitCode = result.status === null ? 1 : result.status;
  } finally {
    delete env.ACI261_EMAIL;
    delete env.ACI261_PASSWORD;
    delete env.ACI261_TOTP_SECRET;
    delete env.ACI261_RESUME_ENCOUNTER_ID;
    tunnel.kill();
  }
})();
