import { createHash, createPublicKey, verify } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const OUT = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATE = "176202dc48be031f05405d14a8af5c766d2964d4";
const RECEIPT_PATH =
  ".agents/work-items/evidence/ACI-0301-R1/image-digest-receipts.json";

function gitShow(spec) {
  return execFileSync("git", ["show", spec], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 30 * 1024 * 1024,
  });
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

mkdirSync(OUT, { recursive: true });
const receiptRaw = gitShow(`${CANDIDATE}:${RECEIPT_PATH}`);
const receipt = JSON.parse(receiptRaw);
const publicKey = createPublicKey(receipt.signing.public_key_spki_pem);
const images = receipt.images.map((image) => {
  const payload = `${image.repository}\n${image.tag}\n${image.digest}\n`;
  const signatureOk = verify(
    null,
    Buffer.from(payload),
    publicKey,
    Buffer.from(image.signature, "base64"),
  );
  let inspect = { present: false };
  try {
    const parsed = JSON.parse(
      execFileSync("docker", ["image", "inspect", image.image_id], {
        encoding: "utf8",
        maxBuffer: 20 * 1024 * 1024,
      }),
    )[0];
    inspect = {
      present: true,
      id: parsed.Id,
      id_match: parsed.Id === image.image_id,
      repo_digests: parsed.RepoDigests ?? [],
      repo_tags: parsed.RepoTags ?? [],
      os: parsed.Os,
      architecture: parsed.Architecture,
    };
  } catch (error) {
    inspect = {
      present: false,
      error: String(error.stderr || error.message || error)
        .split(/\r?\n/)
        .slice(0, 2)
        .join(" "),
    };
  }
  return {
    role: image.role,
    reference: image.reference,
    digest: image.digest,
    image_id: image.image_id,
    distribution: image.distribution,
    signature_ok: signatureOk,
    inspect,
  };
});

const signatureReport = {
  candidate_sha: CANDIDATE,
  receipt_git_path: RECEIPT_PATH,
  receipt_raw_sha256: sha256(receiptRaw),
  algorithm: receipt.signing.algorithm,
  private_key_stored: receipt.signing.private_key_stored,
  key_scope: receipt.signing.key_scope,
  go_live: receipt.go_live,
  verified: images.filter((image) => image.signature_ok).length,
  total: images.length,
  local_id_match: images.filter((image) => image.inspect.id_match).length,
  images,
};
writeFileSync(
  path.join(OUT, "image-signature-inspect.json"),
  `${JSON.stringify(signatureReport, null, 2)}\n`,
);

function requiredNames(text) {
  return [
    ...text.matchAll(/\$\{([A-Z0-9_]+):\?/g),
  ].map((match) => match[1]);
}

function summarizeConfig(fileName, extraEnv) {
  const text = readFileSync(path.join(ROOT, "infra/docker/production", fileName), "utf8");
  const env = { ...process.env };
  for (const name of requiredNames(text)) env[name] = "placeholder";
  Object.assign(env, extraEnv);
  let stdout = "";
  let stderr = "";
  let exitCode = 0;
  try {
    stdout = execFileSync(
      "docker",
      ["compose", "-f", path.join(ROOT, "infra/docker/production", fileName), "config"],
      { encoding: "utf8", env, maxBuffer: 20 * 1024 * 1024 },
    );
  } catch (error) {
    exitCode = error.status ?? 1;
    stdout = String(error.stdout || "");
    stderr = String(error.stderr || error.message || "");
  }
  const redacted = stdout.replaceAll("placeholder", "[redacted]");
  const interesting = redacted
    .split(/\r?\n/)
    .filter((line) =>
      /^\s{2}[a-z0-9-]+:$/.test(line) ||
      /image:|ports:|published:|host_ip:|target:|127\.0\.0\.1/.test(line),
    );
  const published = [];
  let pendingHost = null;
  for (const line of redacted.split(/\r?\n/)) {
    const hostIp = line.match(/^\s+host_ip:\s+(\S+)/);
    const publishedPort = line.match(/^\s+published:\s+"?(\d+)"?/);
    const target = line.match(/^\s+target:\s+(\d+)\s*$/);
    if (hostIp) pendingHost = { host_ip: hostIp[1] };
    else if (pendingHost && target) pendingHost.target = target[1];
    else if (pendingHost && publishedPort) {
      published.push({ ...pendingHost, published: publishedPort[1] });
      pendingHost = null;
    } else if (line.trim() && !/^\s+(mode|protocol):/.test(line)) pendingHost = null;
  }
  const images = [...redacted.matchAll(/^\s+image:\s+(.+)$/gm)].map((match) => match[1].trim());
  const serviceNames = [];
  let inServices = false;
  for (const line of redacted.split(/\r?\n/)) {
    if (line === "services:") {
      inServices = true;
      continue;
    }
    if (inServices && line && !line.startsWith(" ")) break;
    const service = line.match(/^ {2}([a-z0-9-]+):\s*$/);
    if (inServices && service) serviceNames.push(service[1]);
  }
  const redactedStderr = stderr
    .replaceAll("placeholder", "[redacted]")
    .split(/\r?\n/)
    .slice(0, 20)
    .join("\n");
  return {
    file: fileName,
    exit_code: exitCode,
    service_count: serviceNames.length,
    services: serviceNames,
    images,
    published_ports: published,
    non_loopback_published: published.filter((port) => port.host_ip && port.host_ip !== "127.0.0.1"),
    port_and_image_lines: interesting,
    stderr: exitCode === 0 ? "" : redactedStderr,
    compose_up: false,
  };
}

const integrationImage =
  "clinic-os/production-integration@sha256:48c7507e11258cab5ad4b4e62d795414070bd07c89055b4e9f7fbb249f27f8fd";
const erpnextImage =
  "clinic-os/production-erpnext-marley@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54";
const tlsDir = mkdtempSync(path.join(tmpdir(), "aci0302-tls-"));
const composeReport = {
  candidate_sha: CANDIDATE,
  compose_up: false,
  public_80_443_opened: false,
  files: [
    summarizeConfig("compose.clinical.yml", {
      PROD_INTEGRATION_IMAGE: integrationImage,
      PROD_POSTGRES_TLS_DIR: tlsDir,
      PROD_POSTGRES_CA_FILE: path.join(tlsDir, "ca.crt"),
    }),
    summarizeConfig("compose.operations.yml", {
      PROD_ERPNEXT_IMAGE: erpnextImage,
    }),
  ],
};
writeFileSync(
  path.join(OUT, "compose-config-summary.json"),
  `${JSON.stringify(composeReport, null, 2)}\n`,
);
console.log(JSON.stringify({
  signatures: `${signatureReport.verified}/${signatureReport.total}`,
  local_id_match: `${signatureReport.local_id_match}/${signatureReport.total}`,
  compose: composeReport.files.map((file) => ({
    file: file.file,
    exit_code: file.exit_code,
    services: file.service_count,
    published: file.published_ports,
    non_loopback: file.non_loopback_published,
  })),
}, null, 2));
