"use strict";

const { execFileSync, spawnSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");

const defaultIdentityFile = "C:\\Users\\陈雨\\Downloads\\manus.pem";
const defaultKnownHosts = "C:\\Users\\陈雨\\.ssh\\known_hosts";

const identityFile = process.env.ACI0264_SSH_IDENTITY_FILE || defaultIdentityFile;
const knownHosts = process.env.ACI0264_SSH_KNOWN_HOSTS || defaultKnownHosts;
const host = process.env.ACI0264_SSH_HOST || "root@82.156.85.60";

if (!fs.existsSync(identityFile)) {
  throw new Error(`SSH identity file does not exist: ${identityFile}`);
}
if (!fs.existsSync(knownHosts)) {
  throw new Error(`SSH known_hosts file does not exist: ${knownHosts}`);
}

const emptyKnownHosts = process.platform === "win32" ? "NUL" : "/dev/null";
const SCRIPT = path.join(__dirname, "complete-p0.cjs");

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

console.log("Reading physician credentials and encounter id from clinical host...");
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
console.log(`Target synthetic encounter found: ${encounterId}`);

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
  env.ACI264_EMAIL = email;
  env.ACI264_PASSWORD = password;
  env.ACI264_TOTP_SECRET = totpSecret;
  env.ACI264_RESUME_ENCOUNTER_ID = encounterId;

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
    delete env.ACI264_EMAIL;
    delete env.ACI264_PASSWORD;
    delete env.ACI264_TOTP_SECRET;
    delete env.ACI264_RESUME_ENCOUNTER_ID;
    tunnel.kill();
    console.log("SSH tunnel terminated.");
  }
})();
