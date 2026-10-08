import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { canonicalHash } from "../../../.agents/scripts/request-fulfillment.mjs";
import {
  acceptedScope,
  cleanSource,
  sha256,
  hashFiles,
  git,
  requireGate,
  checkManifest,
  bundleCheck,
  deploymentPreflight,
  verifySigned,
  externalEvidence,
  readbackCheck,
  productionCheck,
  controlledTransition,
} from "../../../.agents/scripts/release-gate.mjs";

const RELEASES = "/srv/clinic-os/releases";
const CURRENT = "/srv/clinic-os/current";
const RECEIPTS = "/var/lib/clinic-os/release-receipts";
const TRUST = "/etc/clinic-os/release-trust.json";
const ENV = "/etc/clinic-os/clinical.env";
const COMPOSE = "/etc/clinic-os/compose.clinical.yml";
const VERSIONS = "/etc/clinic-os/release-versions.json";
const json = (p) => JSON.parse(fs.readFileSync(p));
function run(command, args, options = {}) {
  try {
    return execFileSync(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30 * 60 * 1000,
      maxBuffer: 128 * 1024 * 1024,
      ...options,
    });
  } catch {
    throw new Error("COMMAND_FAILED:" + command);
  } // Never echo Docker/env/DB diagnostics.
}
function exclusive(p, value) {
  fs.writeFileSync(p, JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}
function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "clinic-release-"));
}
function removeTemp(p) {
  requireGate(
    path.dirname(p) === os.tmpdir() &&
      path.basename(p).startsWith("clinic-release-"),
    "TEMP_BOUNDARY",
  );
  fs.rmSync(p, { recursive: true, force: true });
}
function owned(p) {
  const stat = fs.lstatSync(p);
  requireGate(
    stat.isFile() && stat.uid === 0 && (stat.mode & 0o022) === 0,
    "UNTRUSTED_HOST_FILE",
  );
}
function trust() {
  owned(TRUST);
  return json(TRUST);
}
function documentSet(file) {
  const documents = json(file);
  for (const name of ["backup", "supply_chain", "versions", "verification"]) {
    if (documents[name])
      externalEvidence(path.dirname(path.resolve(file)), documents[name]);
  }
  return documents;
}
function imageInfo(id) {
  return JSON.parse(run("docker", ["image", "inspect", id]))[0];
}
function extractImage(id, location, output) {
  const container = run("docker", ["create", id]).toString().trim();
  try {
    fs.mkdirSync(output);
    run("docker", ["cp", container + ":" + location + "/.", output]);
  } finally {
    run("docker", ["rm", container]);
  }
}
export function build(root, options) {
  const source = cleanSource(root, options.source);
  const scope = acceptedScope(root, options.source);
  requireGate(
    /^[A-Za-z0-9][A-Za-z0-9_-]{2,80}$/.test(options.release || ""),
    "INVALID_RELEASE_ID",
  );
  const output = path.resolve(options.out || "");
  const relative = path.relative(fs.realpathSync(root), output);
  requireGate(
    relative.startsWith("..") || path.isAbsolute(relative),
    "BUILD_OUTPUT_INSIDE_SOURCE",
  );
  requireGate(
    path.isAbsolute(options.versions || "") &&
      path.isAbsolute(options.out || ""),
    "ABSOLUTE_BUILD_INPUTS_REQUIRED",
  );
  requireGate(!fs.existsSync(output), "RELEASE_ALREADY_EXISTS");
  const workspace = temp();
  // The only build context is the exact Git object archive; ignored files never enter.
  try {
    const archive = path.join(workspace, "source.tar"),
      context = path.join(workspace, "context");
    fs.mkdirSync(context);
    git(root, "archive", "--format=tar", "--output=" + archive, options.source);
    run("tar", ["-xf", archive, "-C", context]);
    fs.mkdirSync(output, { recursive: false });
    const artifacts = {};
    for (const component of ["web", "integration"]) {
      const iid = path.join(workspace, component + ".iid");
      run("docker", [
        "build",
        "--iidfile",
        iid,
        "--build-arg",
        "REVISION=" + options.source,
        "-f",
        path.join(
          context,
          "infra/docker/production",
          component === "web"
            ? "Dockerfile.web-artifact"
            : "Dockerfile.integration",
        ),
        context,
      ]);
      const imageId = fs.readFileSync(iid, "utf8").trim();
      requireGate(
        imageInfo(imageId).Config.Labels[
          "org.opencontainers.image.revision"
        ] === options.source,
        "BUILD_REVISION_MISMATCH",
      );
      const extracted = path.join(workspace, component);
      extractImage(imageId, component === "web" ? "/web" : "/app", extracted);
      if (component === "web") {
        fs.writeFileSync(
          path.join(extracted, "source-revision"),
          options.source + "\n",
        );
        fs.cpSync(extracted, path.join(output, "web"), { recursive: true });
      }
      const archiveFile = component + ".tar";
      run("docker", [
        "save",
        "--output",
        path.join(output, archiveFile),
        imageId,
      ]);
      artifacts[component] = {
        image_id: imageId,
        archive_file: archiveFile,
        archive_sha256: sha256(fs.readFileSync(path.join(output, archiveFile))),
        files: hashFiles(extracted),
      };
    }
    const migrations = Object.fromEntries(
      Object.entries(
        hashFiles(path.join(context, "services/integration/migrations")),
      ).filter(([p]) => p.endsWith(".sql")),
    );
    const value = {
      schema_version: "1.0.0",
      status: "CANDIDATE_BUILD",
      release_id: options.release,
      target_environment: "https://clinic.boonai.cn",
      source,
      accepted_scope: scope,
      artifacts,
      migrations,
      versions: json(options.versions),
      build: {
        method: "GIT_ARCHIVE_DOCKER",
        parameters: "FROZEN_LOCKFILE_DEFAULT",
      },
    };
    value.integrity_sha256 = canonicalHash(value);
    checkManifest(value);
    cleanSource(root, options.source);
    exclusive(path.join(output, "manifest.json"), value);
    bundleCheck(output, value);
    return {
      status: "CANDIDATE_BUILD",
      manifest_sha256: value.integrity_sha256,
    };
  } catch (error) {
    if (fs.existsSync(output))
      exclusive(path.join(output, "BUILD_FAILED.json"), {
        status: "FAILED_INCOMPLETE_DO_NOT_RELEASE",
        code: error.message,
      });
    throw error;
  } finally {
    removeTemp(workspace);
  }
}
function override(manifest, directory) {
  const file = path.join(directory, "integration.override.json");
  const value = {
    services: {
      integration: {
        image: manifest.artifacts.integration.image_id,
        pull_policy: "never",
        read_only: true,
        tmpfs: ["/tmp:rw,noexec,nosuid,size=64m"],
      },
    },
  };
  if (!fs.existsSync(file)) exclusive(file, value);
  else
    requireGate(
      canonicalHash(json(file)) === canonicalHash(value),
      "OVERRIDE_CHANGED",
    );
  return file;
}
function compose(manifest, directory, ...args) {
  return run("docker", [
    "compose",
    "--env-file",
    ENV,
    "-f",
    COMPOSE,
    "-f",
    override(manifest, directory),
    ...args,
  ]);
}
function currentId() {
  requireGate(fs.lstatSync(CURRENT).isSymbolicLink(), "CURRENT_NOT_LINK");
  const target = fs.realpathSync(CURRENT);
  requireGate(
    path.dirname(path.dirname(target)) === RELEASES &&
      path.basename(target) === "web",
    "CURRENT_OUTSIDE_RELEASES",
  );
  return path.basename(path.dirname(target));
}
function switchWeb(directory) {
  const next = CURRENT + ".next-" + process.pid;
  requireGate(!fs.existsSync(next), "SWITCH_ALREADY_PENDING");
  fs.symlinkSync(path.join(directory, "web"), next, "dir");
  fs.renameSync(next, CURRENT);
}
function sealDirectory(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) sealDirectory(file);
    else if (!entry.isSymbolicLink()) fs.chmodSync(file, 0o444);
  }
  fs.chmodSync(directory, 0o555);
}
function rollbackReadback(manifest, directory) {
  requireGate(currentId() === manifest.release_id, "ROLLBACK_LINK_MISMATCH");
  const id = compose(manifest, directory, "ps", "-q", "integration")
    .toString()
    .trim();
  const info = JSON.parse(run("docker", ["container", "inspect", id]))[0];
  requireGate(
    info.State.Running &&
      info.Image === manifest.artifacts.integration.image_id &&
      info.HostConfig.ReadonlyRootfs === true &&
      !info.Mounts.some(
        (m) => m.Destination === "/app" || m.Destination.startsWith("/app/"),
      ),
    "ROLLBACK_RUNTIME_MISMATCH",
  );
  const scratch = temp();
  try {
    fs.mkdirSync(path.join(scratch, "app"));
    run("docker", ["cp", id + ":/app/.", path.join(scratch, "app")]);
    requireGate(
      canonicalHash(hashFiles(path.join(scratch, "app"))) ===
        canonicalHash(manifest.artifacts.integration.files),
      "ROLLBACK_BYTES_DRIFT",
    );
    requireGate(
      canonicalHash(hashFiles(fs.realpathSync(CURRENT))) ===
        canonicalHash(manifest.artifacts.web.files),
      "ROLLBACK_WEB_DRIFT",
    );
  } finally {
    removeTemp(scratch);
  }
}
function migrationReadback(container) {
  const program =
    'const {Pool}=await import("pg"); const p=new Pool({connectionString:process.env.DATABASE_URL}); try { const r=await p.query("SELECT name,checksum FROM integration_schema_migration ORDER BY name"); process.stdout.write(JSON.stringify(Object.fromEntries(r.rows.map(x=>[x.name,x.checksum.trim()])))); } finally {await p.end();}';
  return JSON.parse(
    run("docker", [
      "exec",
      container,
      "node",
      "--input-type=module",
      "-e",
      program,
    ]),
  );
}
function runtimeVersions(manifest, documents, trusted) {
  owned(ENV);
  owned(VERSIONS);
  const versions = json(VERSIONS);
  requireGate(
    sha256(fs.readFileSync(ENV)) === versions.configuration.sha256,
    "LIVE_CONFIGURATION_CHANGED",
  );
  const proof = verifySigned(
    documents.versions,
    trusted,
    "VERSION_READBACK",
    manifest.integrity_sha256,
  );
  requireGate(
    proof.result === "PASS" &&
      canonicalHash(proof.versions) === canonicalHash(versions) &&
      ["knowledge", "rules"].every((k) =>
        /^[a-f0-9]{64}$/.test(proof.evidence?.[k]?.sha256 || ""),
      ),
    "LIVE_KNOWLEDGE_RULES_UNVERIFIED",
  );
  return versions;
}
export async function collect(manifest, directory, documents, trusted) {
  requireGate(currentId() === manifest.release_id, "CURRENT_RELEASE_MISMATCH");
  const id = compose(manifest, directory, "ps", "-q", "integration")
    .toString()
    .trim();
  requireGate(/^[a-f0-9]{12,64}$/.test(id), "CONTAINER_NOT_FOUND");
  const info = JSON.parse(run("docker", ["container", "inspect", id]))[0];
  requireGate(
    info.State.Running &&
      info.Config.Labels["org.opencontainers.image.revision"] ===
        manifest.source.commit_sha,
    "RUNTIME_MARKER_MISMATCH",
  );
  const scratch = temp();
  try {
    fs.mkdirSync(path.join(scratch, "app"));
    run("docker", ["cp", id + ":/app/.", path.join(scratch, "app")]);
    const actual = {
      release_id: manifest.release_id,
      target_environment: manifest.target_environment,
      source_revision: info.Config.Labels["org.opencontainers.image.revision"],
      image_id: info.Image,
      read_only: info.HostConfig.ReadonlyRootfs === true,
      artifact_mounts: info.Mounts.some(
        (m) => m.Destination === "/app" || m.Destination.startsWith("/app/"),
      ),
      integration_files: hashFiles(path.join(scratch, "app")),
      web_files: hashFiles(fs.realpathSync(CURRENT)),
      migrations: migrationReadback(id),
      versions: runtimeVersions(manifest, documents, trusted),
    };
    const deployment = json(
      path.join(RECEIPTS, manifest.release_id, "deployment-actor.json"),
    );
    actual.deployment_principal = verifySigned(
      deployment,
      trusted,
      "DEPLOY_OPERATOR",
      manifest.integrity_sha256,
    ).principal;
    readbackCheck(manifest, actual);
    // Verify the publicly served bytes as well as the host directory; TLS errors fail.
    for (const [file, digest] of Object.entries(manifest.artifacts.web.files)) {
      const response = await fetch(
        manifest.target_environment +
          "/" +
          file.split("/").map(encodeURIComponent).join("/"),
        {
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          cache: "no-store",
        },
      );
      requireGate(
        response.ok &&
          sha256(Buffer.from(await response.arrayBuffer())) === digest,
        "PUBLIC_ASSET_MISMATCH",
      );
    }
    return actual;
  } finally {
    removeTemp(scratch);
  }
}
export async function deploy(root, options) {
  requireGate(
    process.platform === "linux" && process.getuid() === 0,
    "PRODUCTION_HOST_REQUIRED",
  );
  owned(COMPOSE);
  const trusted = trust(),
    documents = documentSet(options.documents);
  const bundle = fs.realpathSync(options.bundle),
    manifest = checkManifest(json(path.join(bundle, "manifest.json")));
  requireGate(
    canonicalHash(cleanSource(root, manifest.source.commit_sha)) ===
      canonicalHash(manifest.source),
    "SOURCE_TREE_LOCK_MISMATCH",
  );
  requireGate(
    canonicalHash(acceptedScope(root, manifest.source.commit_sha)) ===
      canonicalHash(manifest.accepted_scope),
    "RELEASE_ACCEPTED_SCOPE_MISMATCH",
  );
  bundleCheck(bundle, manifest);
  const { backup, approval } = deploymentPreflight(
    manifest,
    documents,
    trusted,
    root,
  );
  const operator = verifySigned(
    documents.operator,
    trusted,
    "DEPLOY_OPERATOR",
    manifest.integrity_sha256,
  );
  verifySigned(
    documents.supply_chain,
    trusted,
    "SUPPLY_CHAIN",
    manifest.integrity_sha256,
  );
  requireGate(
    documents.supply_chain.result === "PASS" &&
      ["audit", "sbom", "licenses", "security"].every((k) =>
        /^[a-f0-9]{64}$/.test(
          documents.supply_chain.evidence?.[k]?.sha256 || "",
        ),
      ),
    "SUPPLY_CHAIN_WITHHELD",
  );
  runtimeVersions(manifest, documents, trusted);
  const oldId = currentId();
  requireGate(oldId === backup.rollback_release_id, "ROLLBACK_TARGET_MISMATCH");
  const oldDirectory = path.join(RELEASES, oldId),
    oldManifest = checkManifest(json(path.join(oldDirectory, "manifest.json")));
  requireGate(
    oldManifest.integrity_sha256 === backup.rollback_manifest_sha256,
    "ROLLBACK_MANIFEST_CHANGED",
  );
  bundleCheck(oldDirectory, oldManifest); // Verify rollback bytes BEFORE changing current.
  requireGate(
    imageInfo(oldManifest.artifacts.integration.image_id).Id ===
      oldManifest.artifacts.integration.image_id,
    "ROLLBACK_IMAGE_MISSING",
  );
  const directory = path.join(RELEASES, manifest.release_id),
    receiptDir = path.join(RECEIPTS, manifest.release_id);
  requireGate(
    !fs.existsSync(directory) && !fs.existsSync(receiptDir),
    "RELEASE_ALREADY_EXISTS",
  );
  fs.mkdirSync(receiptDir, { recursive: true, mode: 0o700 });
  exclusive(path.join(receiptDir, "deployment-actor.json"), documents.operator);
  const event = (action, status) =>
    fs.appendFileSync(
      path.join(receiptDir, "events.jsonl"),
      JSON.stringify({
        timestamp: new Date().toISOString(),
        actor: operator.principal,
        approved_by: approval.principal,
        correlation_id: manifest.release_id,
        manifest_sha256: manifest.integrity_sha256,
        action,
        status,
      }) + "\n",
      { mode: 0o600 },
    );
  event("DEPLOY_PREFLIGHT", "PASS"); // Required audit succeeds before any formal change.
  fs.cpSync(bundle, directory, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  bundleCheck(directory, manifest);
  run("docker", ["load", "--input", path.join(directory, "integration.tar")]);
  requireGate(
    imageInfo(manifest.artifacts.integration.image_id).Id ===
      manifest.artifacts.integration.image_id,
    "LOADED_IMAGE_MISMATCH",
  );
  compose(manifest, directory, "config", "--quiet");
  sealDirectory(directory);
  await controlledTransition({
    audit: event,
    start: () =>
      compose(
        manifest,
        directory,
        "up",
        "-d",
        "--no-deps",
        "--wait",
        "--wait-timeout",
        "60",
        "integration",
      ),
    switchWeb: () => switchWeb(directory),
    readback: async () => {
      const actual = await collect(manifest, directory, documents, trusted);
      exclusive(path.join(receiptDir, "runtime.json"), actual);
      return actual;
    },
    restore: () => {
      compose(
        oldManifest,
        oldDirectory,
        "up",
        "-d",
        "--no-deps",
        "--wait",
        "--wait-timeout",
        "60",
        "integration",
      );
      switchWeb(oldDirectory);
    },
    verifyRollback: () => rollbackReadback(oldManifest, oldDirectory),
  });
  return {
    status: "DEPLOYED_UNVERIFIED",
    release_id: manifest.release_id,
    next_action:
      "Independent signed API/browser/FHIR/ERP/audit verification required; write-stop remains under operator control",
  };
}
export async function verifyProduction(root, options) {
  requireGate(
    process.platform === "linux" && process.getuid() === 0,
    "PRODUCTION_HOST_REQUIRED",
  );
  const manifest = checkManifest(
    json(path.join(options.bundle, "manifest.json")),
  );
  const documents = documentSet(options.documents),
    trusted = trust();
  requireGate(
    canonicalHash(cleanSource(root, manifest.source.commit_sha)) ===
      canonicalHash(manifest.source),
    "SOURCE_TREE_LOCK_MISMATCH",
  );
  checkAcceptanceForVerification(root, documents, manifest);
  bundleCheck(options.bundle, manifest);
  const actual = await collect(
    manifest,
    path.join(RELEASES, manifest.release_id),
    documents,
    trusted,
  );
  const receipt = productionCheck(
    manifest,
    actual,
    documents.verification,
    trusted,
  );
  exclusive(
    path.join(RECEIPTS, manifest.release_id, "production-verification.json"),
    {
      ...receipt,
      actual,
      signed_verification: documents.verification,
      verified_at: new Date().toISOString(),
    },
  );
  return receipt;
}
function checkAcceptanceForVerification(root, documents, manifest) {
  // Reuse the same human/source/backup gate; a readback cannot bypass the approved release.
  deploymentPreflight(manifest, documents, trust(), root);
}
export async function main(args, root = process.cwd()) {
  const [mode, ...rest] = args,
    options = {};
  const keys = {
    build: ["source", "release", "versions", "out"],
    deploy: ["bundle", "documents"],
    verify: ["bundle", "documents"],
  };
  requireGate(
    keys[mode] && rest.length === keys[mode].length * 2,
    "USAGE_RELEASE_BUILD_DEPLOY_VERIFY",
  );
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i].slice(2);
    requireGate(
      rest[i].startsWith("--") &&
        keys[mode].includes(key) &&
        !(key in options) &&
        rest[i + 1],
      "INVALID_ARGUMENT",
    );
    options[key] = rest[i + 1];
  }
  if (mode === "build") return build(root, options);
  if (mode === "deploy") return deploy(root, options);
  return verifyProduction(root, options);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main(process.argv.slice(2))
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => {
      console.error("RELEASE_GATE=FAIL " + error.message);
      process.exitCode = 1;
    });
}
