import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  selfTestProductionBomValidator,
  validateProductionBomDirectory,
} from "../docker/production/validate-production-bom.mjs";

const ROOT = process.cwd();
const SECURITY_DIR = path.join(ROOT, "infra", "security");
const POLICY_PATH = path.join(
  SECURITY_DIR,
  "deployment-security-baseline.json",
);
const PORT_POLICY_PATH = path.join(SECURITY_DIR, "port-policy.json");
const PROXY_PATH = path.join(SECURITY_DIR, "nginx.pilot.conf.template");

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

export function validatePolicy(policy) {
  invariant(policy.schemaVersion === "1.0.0", "Unsupported security policy");
  invariant(
    policy.scope === "SYNTHETIC_DEVELOPMENT_TEST_ONLY",
    "Policy must not claim production scope",
  );
  invariant(policy.productionReady === false, "Production must remain blocked");
  invariant(
    policy.tls.minimumProtocol === "TLSv1.2",
    "TLS minimum must be TLSv1.2",
  );
  invariant(
    policy.tls.preferredProtocol === "TLSv1.3",
    "TLSv1.3 must be preferred",
  );
  invariant(
    policy.tls.repositoryPrivateKeysAllowed === false,
    "Repository private keys must be forbidden",
  );
  invariant(
    policy.tls.expiryWarningDays > policy.tls.expiryStopDays &&
      policy.tls.expiryStopDays > 0,
    "Certificate warning and stop windows are invalid",
  );

  const requiredStates = new Set([
    "CREATED",
    "ACTIVE",
    "ROTATING",
    "REVOKED",
    "DESTROYED",
  ]);
  for (const state of policy.secretLifecycle.requiredStates ?? []) {
    requiredStates.delete(state);
  }
  invariant(
    requiredStates.size === 0,
    `Missing secret lifecycle states: ${[...requiredStates].join(", ")}`,
  );
  invariant(
    policy.secretLifecycle.forbiddenSources.includes("SOURCE_CONTROL") &&
      policy.secretLifecycle.forbiddenSources.includes("ORDINARY_LOG"),
    "Source control and ordinary logs must be forbidden secret sources",
  );
  invariant(
    policy.secretLifecycle.classes.length >= 4 &&
      policy.secretLifecycle.classes.every(
        (item) => item.id && item.ownerRole && item.rotationReviewDays > 0,
      ),
    "Every secret class needs an owner and rotation review interval",
  );
  invariant(
    policy.recoveryObjectives.criticalDataRpoSeconds === 900 &&
      policy.recoveryObjectives.coreClinicalRtoSeconds === 14400,
    "Recovery objectives must preserve the approved provisional targets",
  );
  invariant(
    policy.recoveryObjectives.productionAcceptanceRequired === true,
    "Production recovery acceptance must remain a human gate",
  );
}

function publishedPortLines(composeText) {
  const lines = composeText.split(/\r?\n/);
  const result = [];
  let portsIndent = null;
  for (const line of lines) {
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;
    if (trimmed === "ports:") {
      portsIndent = indent;
      continue;
    }
    if (portsIndent === null) continue;
    if (trimmed && indent <= portsIndent) {
      portsIndent = null;
      continue;
    }
    if (trimmed.startsWith("- ")) result.push(trimmed.slice(2));
  }
  return result;
}

export function validateComposeLoopback(composeText, fileName) {
  for (const raw of publishedPortLines(composeText)) {
    const mapping = raw.replace(/^['"]|['"]$/g, "");
    invariant(
      mapping.startsWith("127.0.0.1:"),
      `${fileName} publishes a host port without an explicit loopback bind: ${mapping}`,
    );
  }
}

export function validateReverseProxy(template) {
  invariant(
    template.includes("ssl_protocols TLSv1.2 TLSv1.3;"),
    "Reverse proxy must permit only TLSv1.2/TLSv1.3",
  );
  invariant(
    template.includes("ssl_certificate /run/secrets/tls_certificate;") &&
      template.includes("ssl_certificate_key /run/secrets/tls_private_key;"),
    "TLS material must come from runtime secret files",
  );
  invariant(
    template.includes("return 308 https://$host$request_uri;"),
    "Plain HTTP must redirect without serving application content",
  );
}

export function validatePortPolicy(policy) {
  invariant(
    policy.scope === "LOOPBACK_ONLY_VALIDATION",
    "Port policy must remain loopback-only",
  );
  const allowed = new Set(policy.allowedOpenPorts ?? []);
  const closed = new Set(policy.mustBeClosedPorts ?? []);
  invariant(
    [5432, 6379, 9000, 9001].every((port) => closed.has(port)),
    "Database, Redis and object-store ports must be closed",
  );
  invariant(
    [...allowed].every((port) => !closed.has(port)),
    "A port cannot be both allowed and required closed",
  );
  invariant(
    [...allowed, ...closed].every(
      (port) => Number.isInteger(port) && port > 0 && port < 65536,
    ),
    "Port policy contains an invalid port",
  );
}

function validateNoTrackedSecretArtifacts() {
  const tracked = execFileSync("git", ["ls-files"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split(/\r?\n/)
    .filter(Boolean);
  const forbidden = tracked.filter((file) =>
    /(^|\/)(secrets?|credentials?)(\/|$)|\.(pem|key|p12|pfx|token|credentials)$/i.test(
      file,
    ),
  );
  invariant(
    forbidden.length === 0,
    `Tracked secret-like artifacts are forbidden: ${forbidden.join(", ")}`,
  );
}

function collectComposeFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...collectComposeFiles(fullPath));
      continue;
    }
    if (entry.isFile() && /^compose\..+\.ya?ml$/i.test(entry.name)) {
      found.push(fullPath);
    }
  }
  return found;
}

function validateComposeFiles() {
  const dockerDir = path.join(ROOT, "infra", "docker");
  for (const filePath of collectComposeFiles(dockerDir)) {
    const text = readFileSync(filePath, "utf8");
    validateComposeLoopback(text, path.relative(ROOT, filePath));
  }
}

function selfTest() {
  const policy = JSON.parse(readFileSync(POLICY_PATH, "utf8"));
  validatePolicy(policy);
  validatePortPolicy(JSON.parse(readFileSync(PORT_POLICY_PATH, "utf8")));
  validateReverseProxy(readFileSync(PROXY_PATH, "utf8"));

  const invalidPolicy = structuredClone(policy);
  invalidPolicy.productionReady = true;
  let rejectedProductionClaim = false;
  try {
    validatePolicy(invalidPolicy);
  } catch {
    rejectedProductionClaim = true;
  }
  invariant(rejectedProductionClaim, "Self-test missed a production claim");

  let rejectedPublicDatabase = false;
  try {
    validateComposeLoopback(
      "services:\n  db:\n    ports:\n      - '5432:5432'\n",
      "unsafe.yml",
    );
  } catch {
    rejectedPublicDatabase = true;
  }
  invariant(rejectedPublicDatabase, "Self-test missed a public port bind");
  selfTestProductionBomValidator();
}

if (process.argv.includes("--self-test")) {
  selfTest();
  console.log("ACI-0134 deployment security validator self-test: PASS");
} else {
  const policy = JSON.parse(readFileSync(POLICY_PATH, "utf8"));
  validatePolicy(policy);
  validatePortPolicy(JSON.parse(readFileSync(PORT_POLICY_PATH, "utf8")));
  validateReverseProxy(readFileSync(PROXY_PATH, "utf8"));
  validateComposeFiles();
  validateProductionBomDirectory(
    path.join(ROOT, "infra", "docker", "production"),
  );
  validateNoTrackedSecretArtifacts();
  console.log(
    "ACI-0134 deployment security baseline: PASS (development/test scope only)",
  );
}
