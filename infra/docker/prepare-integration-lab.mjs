/**
 * Prepare untracked loopback TLS material for the ACI-0144 OIDC proxy.
 * Certificates stay out of git. This script does not print key bytes.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const certDir = path.join(ROOT, "infra/docker/.integration-lab-certs");
const crt = path.join(certDir, "lab.crt");
const key = path.join(certDir, "lab.key");

function resolveOpenssl() {
  const candidates = [
    "openssl",
    "C:\\Program Files\\Git\\usr\\bin\\openssl.exe",
    "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe",
  ];
  for (const command of candidates) {
    try {
      execFileSync(command, ["version"], { stdio: "ignore" });
      return command;
    } catch {
      // try next
    }
  }
  throw new Error(
    "openssl is required to mint the loopback lab certificate (Git for Windows includes it).",
  );
}

mkdirSync(certDir, { recursive: true });
if (existsSync(crt) && existsSync(key)) {
  console.log(
    "ACI-0144 lab TLS material already present under untracked infra/docker/.integration-lab-certs.",
  );
  process.exit(0);
}

const openssl = resolveOpenssl();
execFileSync(
  openssl,
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-sha256",
    "-days",
    "30",
    "-nodes",
    "-keyout",
    key,
    "-out",
    crt,
    "-subj",
    "/CN=127.0.0.1",
    "-addext",
    "subjectAltName=IP:127.0.0.1,DNS:localhost",
  ],
  { stdio: "pipe" },
);

console.log(
  "ACI-0144 loopback lab certificate minted. Files are untracked; private key not printed.",
);
