import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function publishedPortMappings(composeText) {
  const result = [];
  const lines = composeText.split(/\r?\n/u);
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

function validateLoopbackPorts(text, fileName) {
  for (const raw of publishedPortMappings(text)) {
    const mapping = raw.replace(/^['"]|['"]$/gu, "");
    invariant(
      mapping.startsWith("127.0.0.1:"),
      `${fileName} contains a non-loopback published port: ${mapping}`,
    );
  }
}

function validateEmptySecretPlaceholders(text, fileName) {
  for (const [index, line] of text.split(/\r?\n/u).entries()) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const match = /^([A-Z0-9_]+)=(.*)$/u.exec(line);
    if (!match) continue;
    const [, key, value] = match;
    if (
      /(PASSWORD|SECRET|TOKEN|API_KEY|KEY_HEX|OPERATION_KEY)$/u.test(key) &&
      value.trim() !== ""
    ) {
      throw new Error(
        `${fileName}:${index + 1} must keep ${key} empty in the repository`,
      );
    }
  }
}

export function validateRuntimeImageReference(value, key) {
  invariant(
    /^[a-z0-9][a-z0-9._/-]*(?::[a-z0-9._-]+)?@sha256:[a-f0-9]{64}$/u.test(
      value,
    ),
    `${key} must be an immutable registry reference pinned by sha256 digest`,
  );
}

export function validateProductionBomFiles(files) {
  const clinical = files["compose.clinical.yml"] ?? "";
  const operations = files["compose.operations.yml"] ?? "";
  const clinicalEnv = files["clinical.env.example"] ?? "";
  const operationsEnv = files["operations.env.example"] ?? "";
  const dex = files["dex.yaml.example"] ?? "";
  const tunnel = files["cross-host-tunnel.md"] ?? "";
  const unit = files["clinic-erp-tunnel.service.example"] ?? "";

  for (const name of [
    "compose.clinical.yml",
    "compose.operations.yml",
    "clinical.env.example",
    "operations.env.example",
    "dex.yaml.example",
    "cross-host-tunnel.md",
    "clinic-erp-tunnel.service.example",
    "tunnel.env.example",
    "init/00-create-dex-database.sh",
    "Dockerfile.integration",
    "Dockerfile.erpnext",
    "register-healthcare.py",
    "dex-web/templates/header.html",
    "dex-web/templates/footer.html",
    "dex-web/templates/login.html",
  ]) {
    invariant(Boolean(files[name]), `Missing production BOM file: ${name}`);
  }

  invariant(
    !/(cloud-test|erpnext-lab|marley-lab)/u.test(`${clinical}\n${operations}`),
    "Production Compose must not reference cloud-test or lab runtime artifacts",
  );
  invariant(
    clinical.includes(
      "image: ${PROD_INTEGRATION_IMAGE:?PROD_INTEGRATION_IMAGE must be pinned by digest}",
    ),
    "Clinical Compose must require a production Integration image",
  );
  invariant(
    files["Dockerfile.integration"].includes("filter @ai-clinic/integration") &&
      files["Dockerfile.integration"].includes("deploy --prod"),
    "Production Integration Dockerfile must build and deploy the Integration package",
  );
  invariant(
    !files["Dockerfile.integration"].includes("seed-cloud-test-practitioner"),
    "Production Integration image must not include cloud-test seed scripts",
  );
  invariant(
    files["Dockerfile.erpnext"].includes("frappe/erpnext:v16.32.0"),
    "Production ERP image must start from official frappe/erpnext v16.32.0",
  );
  invariant(
    files["Dockerfile.erpnext"].includes("apps/healthcare") &&
      files["Dockerfile.erpnext"].includes(
        "pip install --quiet -e apps/healthcare",
      ),
    "Production ERP image must include Marley",
  );
  invariant(
    !files["Dockerfile.erpnext"].includes("erpnext-lab-entrypoint"),
    "Production ERP image must not use the lab entrypoint",
  );
  invariant(
    operations.includes(
      "image: ${PROD_ERPNEXT_IMAGE:?PROD_ERPNEXT_IMAGE must be pinned by digest}",
    ),
    "Operations Compose must require a production ERPNext/Marley image",
  );
  invariant(
    clinical.includes("pull_policy: never") &&
      operations.includes("pull_policy: never"),
    "Host-built production images must not be pulled from a public registry",
  );

  for (const service of [
    "erpnext-backend:",
    "erpnext-frontend:",
    "erpnext-websocket:",
    "erpnext-queue-short:",
    "erpnext-queue-long:",
    "erpnext-scheduler:",
  ]) {
    invariant(operations.includes(service), `Missing ERP process: ${service}`);
  }

  for (const key of [
    "DEX_POSTGRES_DATABASE",
    "DEX_POSTGRES_USER",
    "DEX_POSTGRES_PASSWORD",
    "DEX_POSTGRES_HOST",
    "DEX_OIDC_CLIENT_ID",
  ]) {
    invariant(
      clinical.includes(`${key}: \${${key}:?`),
      `Clinical Compose does not require ${key}`,
    );
    invariant(
      new RegExp(`^${key}=`, "mu").test(clinicalEnv),
      `clinical.env.example is missing ${key}`,
    );
  }
  invariant(
    clinical.includes(
      "MFA_ENCRYPTION_KEY_HEX: ${MFA_ENCRYPTION_KEY_HEX:?MFA_ENCRYPTION_KEY_HEX is required}",
    ),
    "Clinical Compose must require the TOTP encryption key",
  );
  invariant(
    dex.includes("caFile: /etc/dex/postgres/ca.crt"),
    "Dex PostgreSQL must use the mounted CA file",
  );
  invariant(
    clinical.includes("./dex-web:/srv/dex/web:ro") &&
      dex.includes("dir: /srv/dex/web"),
    "Production Dex must mount and enable its login templates",
  );
  invariant(
    !/^staticPasswords:/mu.test(dex),
    "Production Dex must not contain staticPasswords",
  );

  invariant(
    clinical.includes("MEDPLUM_BINARY_STORAGE: file:/app/medplum/binary") &&
      clinical.includes("prod-clinical-medplum-binary:/app/medplum/binary"),
    "Medplum file binary storage must use a persistent volume",
  );

  invariant(
    unit.includes("EnvironmentFile=/etc/clinic-os/tunnel.env") &&
      unit.includes("tunnel@${OPERATIONS_HOST}") &&
      unit.includes("BatchMode=yes") &&
      unit.includes("StrictHostKeyChecking=yes") &&
      unit.includes("UserKnownHostsFile=/etc/clinic-os/known_hosts"),
    "Tunnel unit must define a non-interactive, host-key-verified target",
  );
  invariant(
    !unit.includes("OPERATIONS_HOST_IP") && !tunnel.includes("WireGuard"),
    "Tunnel catalog must expose one deterministic autossh topology",
  );

  validateLoopbackPorts(clinical, "compose.clinical.yml");
  validateLoopbackPorts(operations, "compose.operations.yml");
  validateEmptySecretPlaceholders(clinicalEnv, "clinical.env.example");
  validateEmptySecretPlaceholders(operationsEnv, "operations.env.example");

  for (const [name, text] of Object.entries(files)) {
    invariant(
      !/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u.test(text),
      `${name} contains private key material`,
    );
    invariant(
      !/Bearer\s+eyJ[A-Za-z0-9_-]{8,}/u.test(text),
      `${name} contains a bearer token literal`,
    );
  }
}

export function loadProductionBomFiles(directory = SCRIPT_DIR) {
  const files = {};
  const walk = (current, prefix = "") => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(absolute, relative);
      } else if (entry.isFile()) {
        files[relative] = readFileSync(absolute, "utf8");
      }
    }
  };
  walk(directory);
  return files;
}

export function validateProductionBomDirectory(directory = SCRIPT_DIR) {
  validateProductionBomFiles(loadProductionBomFiles(directory));
}

function parseEnvFile(text) {
  const values = {};
  for (const line of text.split(/\r?\n/u)) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const match = /^([A-Z0-9_]+)=(.*)$/u.exec(line);
    if (match) values[match[1]] = match[2].trim();
  }
  return values;
}

export function validateRuntimeEnvironmentFiles(clinicalText, operationsText) {
  const clinical = parseEnvFile(clinicalText);
  const operations = parseEnvFile(operationsText);
  validateRuntimeImageReference(
    clinical.PROD_INTEGRATION_IMAGE ?? "",
    "PROD_INTEGRATION_IMAGE",
  );
  validateRuntimeImageReference(
    operations.PROD_ERPNEXT_IMAGE ?? "",
    "PROD_ERPNEXT_IMAGE",
  );
}

export function selfTestProductionBomValidator() {
  validateRuntimeImageReference(
    `registry.example.invalid/clinic/integration@sha256:${"a".repeat(64)}`,
    "PROD_INTEGRATION_IMAGE",
  );
  let rejectedMutableImage = false;
  try {
    validateRuntimeImageReference(
      "registry.example.invalid/clinic/integration:latest",
      "PROD_INTEGRATION_IMAGE",
    );
  } catch {
    rejectedMutableImage = true;
  }
  invariant(rejectedMutableImage, "Mutable image reference was not rejected");

  validateRuntimeEnvironmentFiles(
    `PROD_INTEGRATION_IMAGE=registry.example.invalid/clinic/integration@sha256:${"a".repeat(64)}`,
    `PROD_ERPNEXT_IMAGE=registry.example.invalid/clinic/erpnext@sha256:${"b".repeat(64)}`,
  );
  let rejectedRuntimeEnv = false;
  try {
    validateRuntimeEnvironmentFiles(
      "PROD_INTEGRATION_IMAGE=registry.example.invalid/clinic/integration:latest",
      `PROD_ERPNEXT_IMAGE=registry.example.invalid/clinic/erpnext@sha256:${"b".repeat(64)}`,
    );
  } catch {
    rejectedRuntimeEnv = true;
  }
  invariant(rejectedRuntimeEnv, "Mutable runtime env image was not rejected");

  const files = loadProductionBomFiles();
  const leaked = { ...files };
  leaked["clinical.env.example"] =
    `${files["clinical.env.example"]}\nERPNEXT_API_SECRET=must-fail\n`;
  let rejectedSecret = false;
  try {
    validateProductionBomFiles(leaked);
  } catch {
    rejectedSecret = true;
  }
  invariant(rejectedSecret, "Secret fixture was not rejected");

  const lab = { ...files };
  lab["compose.clinical.yml"] =
    `${files["compose.clinical.yml"]}\n# cloud-test\n`;
  let rejectedLab = false;
  try {
    validateProductionBomFiles(lab);
  } catch {
    rejectedLab = true;
  }
  invariant(rejectedLab, "Lab runtime fixture was not rejected");

  const unmountedDex = { ...files };
  unmountedDex["compose.clinical.yml"] = files["compose.clinical.yml"].replace(
    "./dex-web:/srv/dex/web:ro",
    "",
  );
  let rejectedUnmountedDex = false;
  try {
    validateProductionBomFiles(unmountedDex);
  } catch {
    rejectedUnmountedDex = true;
  }
  invariant(rejectedUnmountedDex, "Unmounted Dex templates were not rejected");
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  if (process.argv.includes("--self-test")) {
    selfTestProductionBomValidator();
    console.log("ACI-0248 production BOM validator self-test: PASS");
  } else {
    validateProductionBomDirectory();
    const clinicalEnvIndex = process.argv.indexOf("--clinical-env");
    const operationsEnvIndex = process.argv.indexOf("--operations-env");
    const hasClinicalEnv = clinicalEnvIndex !== -1;
    const hasOperationsEnv = operationsEnvIndex !== -1;
    invariant(
      hasClinicalEnv === hasOperationsEnv,
      "--clinical-env and --operations-env must be provided together",
    );
    if (hasClinicalEnv) {
      const clinicalEnvPath = process.argv[clinicalEnvIndex + 1];
      const operationsEnvPath = process.argv[operationsEnvIndex + 1];
      invariant(clinicalEnvPath, "--clinical-env requires a file path");
      invariant(operationsEnvPath, "--operations-env requires a file path");
      validateRuntimeEnvironmentFiles(
        readFileSync(clinicalEnvPath, "utf8"),
        readFileSync(operationsEnvPath, "utf8"),
      );
    }
    console.log(
      hasClinicalEnv
        ? "ACI-0248 production BOM: PASS (software catalog + runtime image references)"
        : "ACI-0248 production BOM: PASS (software catalog only)",
    );
  }
}
