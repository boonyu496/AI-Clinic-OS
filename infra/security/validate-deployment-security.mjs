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
  const requiredClosed = [
    3001, 3306, 3307, 5432, 5556, 6379, 8000, 8080, 8103, 8104, 8443, 9000,
    9001,
  ];
  invariant(
    requiredClosed.every((port) => closed.has(port)),
    "Database, Redis, ERPNext and internal service ports must be closed",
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

export function validatePublicNginxConfig(
  configText,
  fileName = "public-nginx.conf",
) {
  invariant(
    configText.includes("ssl_protocols TLSv1.2 TLSv1.3;"),
    `${fileName} must permit only TLSv1.2/TLSv1.3`,
  );
  invariant(
    configText.includes("server_tokens off;"),
    `${fileName} must turn off server_tokens`,
  );
  invariant(
    configText.includes("return 308 https://$host$request_uri;"),
    `${fileName} must redirect HTTP traffic with 308`,
  );
  invariant(
    configText.includes("Strict-Transport-Security"),
    `${fileName} must include HSTS header`,
  );
  invariant(
    configText.includes("X-Content-Type-Options"),
    `${fileName} must include X-Content-Type-Options header`,
  );
  invariant(
    configText.includes("X-Frame-Options"),
    `${fileName} must include X-Frame-Options header`,
  );
}

export function validateFirewallScript(
  scriptText,
  fileName = "clinic-os-firewall.sh",
) {
  invariant(
    scriptText.includes(
      'ROLE="${1:-${ROLE:?explicit clinical or operations role required}}"',
    ),
    `${fileName} must require a host role from the unit environment or argument`,
  );
  invariant(
    scriptText.includes('iptables -A "$CHAIN4" -j DROP'),
    `${fileName} must enforce default deny (DROP) on IPv4`,
  );
  invariant(
    scriptText.includes('ip6tables -A "$CHAIN6" -j DROP'),
    `${fileName} must enforce default deny (DROP) on IPv6`,
  );
  invariant(
    scriptText.includes("PROHIBITED_PORTS=(") &&
      scriptText.includes("start+=15") &&
      scriptText.includes("${PROHIBITED_PORTS[*]:start:15}"),
    `${fileName} must batch prohibited ports within the multiport limit`,
  );
  invariant(
    scriptText.includes("trap cleanup_staging EXIT") &&
      scriptText.includes('iptables -I INPUT 1 -j "$CHAIN4"') &&
      scriptText.includes('ip6tables -I INPUT 1 -j "$CHAIN6"') &&
      !scriptText.includes("iptables -F CLINIC-OS-INPUT"),
    `${fileName} must stage both chains before switching INPUT`,
  );
  const clinicalBlock = scriptText.match(
    /if \[ "\$ROLE" = "clinical" \]; then([\s\S]*?)\nelse/,
  )?.[1];
  const internalHttpsPermits = new Set([
    'iptables -A "$CHAIN4" -i docker0 -s 172.17.0.0/16 -d 172.17.0.1 -p tcp --dport 443 -j ACCEPT',
    'iptables -A "$CHAIN4" -i br+ -s 172.18.0.0/16 -d 172.17.0.1 -p tcp --dport 443 -j ACCEPT',
    'iptables -A "$CHAIN4" -i br+ -s 172.18.0.0/16 -d 172.18.0.1 -p tcp --dport 443 -j ACCEPT',
  ]);
  const httpAccepts =
    clinicalBlock
      ?.split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /--dport (?:80|443)\s+-j ACCEPT/.test(line)) ?? [];
  invariant(
    clinicalBlock &&
      httpAccepts.every((line) => internalHttpsPermits.has(line)),
    `${fileName} must keep clinical public HTTP/HTTPS closed`,
  );
  const operationsBlock = scriptText.match(
    /else\s*\n([\s\S]*?)\nfi\s*\n\s*iptables -A "\$CHAIN4" -j DROP/,
  )?.[1];
  invariant(
    operationsBlock &&
      /-s "\$CLINICAL_IP" -p tcp --dport 22 -j ACCEPT/.test(operationsBlock) &&
      !/iptables -A "\$CHAIN4" -p tcp --dport 22 -j ACCEPT/.test(
        operationsBlock,
      ),
    `${fileName} must restrict operations SSH to the clinical source`,
  );
  for (const port of ["3306", "5432", "6379", "8000", "8103", "8104"]) {
    invariant(
      scriptText.includes(port),
      `${fileName} must explicitly block internal port ${port}`,
    );
  }
}

export function validateDimension3LoopbackConfig(configText) {
  const listenAddresses = [
    ...configText.matchAll(/^\s*listen\s+([^;\s]+)/gm),
  ].map((match) => match[1]);
  const expected = [
    "127.0.0.1:80",
    "127.0.0.1:443",
    "172.17.0.1:443",
    "172.18.0.1:443",
    "127.0.0.1:8080",
  ];
  invariant(
    listenAddresses.length === expected.length &&
      listenAddresses.every((address) => expected.includes(address)) &&
      expected.every((address) => listenAddresses.includes(address)),
    "Dimension 3 Nginx listeners must match the loopback and bridge allowlist",
  );
  invariant(
    configText.includes("ssl_protocols TLSv1.2 TLSv1.3;") &&
      configText.includes("Strict-Transport-Security") &&
      configText.includes("/.well-known/acme-challenge/") &&
      configText.includes("return 308 https://$host$request_uri;"),
    "Dimension 3 Nginx config lost TLS or HTTP-01 safety behavior",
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

  let rejectedMissingHsts = false;
  try {
    validatePublicNginxConfig(
      "server { listen 443; ssl_protocols TLSv1.2 TLSv1.3; server_tokens off; return 308 https://$host$request_uri; }",
      "test.conf",
    );
  } catch {
    rejectedMissingHsts = true;
  }
  invariant(
    rejectedMissingHsts,
    "Self-test missed missing HSTS in nginx config",
  );

  let rejectedPermissiveFirewall = false;
  try {
    validateFirewallScript(
      "iptables -A CLINIC-OS-INPUT -p tcp --dport 22 -j ACCEPT\n",
      "test-firewall.sh",
    );
  } catch {
    rejectedPermissiveFirewall = true;
  }
  invariant(
    rejectedPermissiveFirewall,
    "Self-test missed missing default DROP in firewall",
  );

  const dimension3Config = readFileSync(DIMENSION3_NGINX_PATH, "utf8");
  validateDimension3LoopbackConfig(dimension3Config);
  let rejectedWildcard = false;
  try {
    validateDimension3LoopbackConfig(
      dimension3Config.replace("listen 127.0.0.1:443", "listen 0.0.0.0:443"),
    );
  } catch {
    rejectedWildcard = true;
  }
  invariant(
    rejectedWildcard,
    "Self-test missed a wildcard dimension 3 listener",
  );

  const firewallScript = readFileSync(FIREWALL_SH_PATH, "utf8");
  validateFirewallScript(firewallScript);
  let rejectedPublicAccept = false;
  try {
    validateFirewallScript(
      firewallScript.replace(
        'iptables -A "$CHAIN4" -p tcp --dport 22 -j ACCEPT',
        'iptables -A "$CHAIN4" -p tcp --dport 80 -j ACCEPT\n  iptables -A "$CHAIN4" -p tcp --dport 22 -j ACCEPT',
      ),
    );
  } catch {
    rejectedPublicAccept = true;
  }
  invariant(rejectedPublicAccept, "Self-test missed a public 80 ACCEPT");
  let rejectedPublicHttps = false;
  try {
    validateFirewallScript(
      firewallScript.replace(
        'iptables -A "$CHAIN4" -p tcp --dport 22 -j ACCEPT',
        'iptables -A "$CHAIN4" -p tcp --dport 443 -j ACCEPT\n  iptables -A "$CHAIN4" -p tcp --dport 22 -j ACCEPT',
      ),
    );
  } catch {
    rejectedPublicHttps = true;
  }
  invariant(rejectedPublicHttps, "Self-test missed a public 443 ACCEPT");

  selfTestProductionBomValidator();
}

const PUBLIC_CONF_PATH = path.join(ROOT, "output", "clinic-os-public.conf");
const FIREWALL_SH_PATH = path.join(ROOT, "output", "clinic-os-firewall.sh");
const DIMENSION3_NGINX_PATH = path.join(
  ROOT,
  "infra",
  "operations",
  "aci-0302",
  "clinic-os-loopback.conf",
);
const PROD_NGINX_EXAMPLE = path.join(
  ROOT,
  "infra",
  "docker",
  "production",
  "nginx.clinic.boonai.cn.conf.example",
);

if (process.argv.includes("--self-test")) {
  selfTest();
  console.log(
    "ACI-0134 / ACI-0296 deployment security validator self-test: PASS",
  );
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

  // Validate perimeter security configs if present
  try {
    const publicConf = readFileSync(PUBLIC_CONF_PATH, "utf8");
    validatePublicNginxConfig(publicConf, "output/clinic-os-public.conf");
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }

  try {
    const firewallScript = readFileSync(FIREWALL_SH_PATH, "utf8");
    validateFirewallScript(firewallScript, "output/clinic-os-firewall.sh");
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }

  validateDimension3LoopbackConfig(readFileSync(DIMENSION3_NGINX_PATH, "utf8"));

  try {
    const prodNginx = readFileSync(PROD_NGINX_EXAMPLE, "utf8");
    validatePublicNginxConfig(
      prodNginx,
      "infra/docker/production/nginx.clinic.boonai.cn.conf.example",
    );
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }

  console.log(
    "ACI-0134 deployment security baseline: PASS (development/test scope only)",
  );
  console.log(
    "ACI-0296 network perimeter validation: PASS (TLSv1.2/1.3, HSTS, port isolation)",
  );
}
