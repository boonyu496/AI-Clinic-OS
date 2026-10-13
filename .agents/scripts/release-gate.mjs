import fs from "node:fs";
import path from "node:path";
import { createHash, createPublicKey, verify } from "node:crypto";
import { execFileSync } from "node:child_process";
import { canonicalHash } from "./request-fulfillment.mjs";
import { sourceAcceptance } from "./source-acceptance-custody.mjs";
import {
  scopeSelector,
  activeSuccessorScope,
  validateSuccessorScope,
} from "./accepted-scope-successor.mjs";
import { validateFormalSelectorCandidate } from "./formal-scope-compatibility.mjs";

export const sha256 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
const same = (a, b) =>
  canonicalHash({ value: a }) === canonicalHash({ value: b });
export function requireGate(ok, code) {
  if (!ok) throw new Error(code);
}
export function safeRelative(name) {
  requireGate(
    typeof name === "string" &&
      name.length > 0 &&
      !/[\\:]/.test(name) &&
      !name.includes(String.fromCharCode(0)) &&
      !name.split("/").some((p) => !p || p === "." || p === ".."),
    "UNSAFE_PATH",
  );
  return name;
}
export function inside(root, name) {
  const file = path.resolve(root, safeRelative(name));
  const actual = fs.realpathSync(file);
  const rel = path.relative(fs.realpathSync(root), actual);
  requireGate(!rel.startsWith("..") && !path.isAbsolute(rel), "PATH_ESCAPE");
  return actual;
}
export function readRef(root, ref, controlled = false) {
  requireGate(
    /^repo:\/\//.test(ref?.uri || "") &&
      /^[a-f0-9]{64}$/.test(ref?.integrity_sha256 || ""),
    "INVALID_REFERENCE",
  );
  const bytes = fs.readFileSync(inside(root, ref.uri.slice(7)));
  requireGate(
    sha256(bytes) === ref.integrity_sha256,
    "REFERENCE_BYTES_CHANGED",
  );
  if (!controlled) return bytes;
  const value = JSON.parse(bytes);
  requireGate(
    canonicalHash(value) === value.integrity_sha256,
    "CONTROLLED_HASH_CHANGED",
  );
  return value;
}
function nestedRefs(root, value) {
  if (!value || typeof value !== "object") return;
  if ("uri" in value && "integrity_sha256" in value) readRef(root, value);
  else for (const child of Object.values(value)) nestedRefs(root, child);
}
export function checkAcceptance(root, ref, candidate) {
  const ap = readRef(root, ref, true);
  requireGate(
    ap.acceptance_granted === true &&
      ap.acceptance_type === "OWNER_FINAL_ACCEPTANCE" &&
      ap.acceptance_principal === "project_owner@ai-clinic-os" &&
      ap.accepted_candidate?.commit_sha === candidate &&
      ap.implementation_principal !== ap.validation_principal &&
      ![ap.implementation_principal, ap.validation_principal].includes(
        ap.acceptance_principal,
      ),
    "ACCEPTANCE_BINDING",
  );
  nestedRefs(root, ap);
  const chain = ap.accepted_validation_chain.map((r) => readRef(root, r, true));
  for (const v of chain) nestedRefs(root, v);
  requireGate(
    chain.some(
      (v) =>
        v.conclusion === "PASS" &&
        v.commit_or_tree_ref === candidate &&
        v.work_item_id === ap.work_item_id &&
        v.validation_principal === ap.validation_principal &&
        v.implementation_principal === ap.implementation_principal &&
        v.report_id === ap.accepted_candidate.validation_report &&
        v.results?.length > 0 &&
        v.results.every((r) => r.status === "PASS"),
    ),
    "INDEPENDENT_REVIEW_BINDING",
  );
  return ap;
}
export function git(root, ...args) {
  return execFileSync("git", args, {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}
export function gitHashes(root, candidate, paths) {
  const bytes = execFileSync("git", ["cat-file", "--batch"], {
    cwd: root,
    input: paths.map((p) => candidate + ":" + p).join("\n") + "\n",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 128 * 1024 * 1024,
  });
  let offset = 0;
  return Object.fromEntries(
    paths.map((p) => {
      const end = bytes.indexOf(10, offset);
      const header = bytes.subarray(offset, end).toString();
      const match = header.match(/^[a-f0-9]{40} blob (\d+)$/);
      requireGate(match, "GIT_BLOB_MISSING");
      const size = Number(match[1]);
      offset = end + 1;
      const digest = sha256(bytes.subarray(offset, offset + size));
      offset += size + 1;
      return [p, digest];
    }),
  );
}
export function cleanSource(root, candidate) {
  requireGate(/^[a-f0-9]{40}$/.test(candidate || ""), "INVALID_SOURCE");
  requireGate(
    git(root, "rev-parse", "HEAD").toString().trim() === candidate,
    "SOURCE_HEAD_MISMATCH",
  );
  requireGate(
    git(root, "status", "--porcelain=v1", "--untracked-files=all").length === 0,
    "DIRTY_SOURCE",
  );
  return {
    commit_sha: candidate,
    tree_sha: git(root, "show", "-s", "--format=%T", candidate)
      .toString()
      .trim(),
    lock_sha256: sha256(git(root, "show", candidate + ":pnpm-lock.yaml")),
  };
}
export function acceptedScope(root, candidate) {
  const h = {
    git,
    gitHashes,
    sha256,
    inside,
    safeRelative,
    readRef,
    checkAcceptance,
    requireGate,
  };
  const selector = scopeSelector(root, candidate, h);
  if (selector) return activeSuccessorScope(root, candidate, selector, h);
  const registry = JSON.parse(
    fs.readFileSync(
      path.join(
        root,
        ".agents/work-items/evidence/ACI-0316-accepted-scope.json",
      ),
    ),
  );
  const ap = checkAcceptance(
    root,
    registry.acceptance_ref,
    registry.candidate_sha,
  );
  requireGate(
    ap.accepted_candidate.tree_sha === registry.tree_sha &&
      git(root, "show", "-s", "--format=%T", registry.candidate_sha)
        .toString()
        .trim() === registry.tree_sha,
    "ACCEPTED_TREE_MISMATCH",
  );
  git(root, "merge-base", "--is-ancestor", registry.candidate_sha, candidate);
  requireGate(
    sha256(
      git(
        root,
        "show",
        registry.candidate_sha +
          ":.agents/work-items/evidence/ACI-0315-inclusion-map.json",
      ),
    ) === registry.inclusion_ref.integrity_sha256,
    "INCLUSION_SNAPSHOT_CHANGED",
  );
  readRef(root, registry.inclusion_ref);
  const expected = git(
    root,
    "ls-tree",
    "-r",
    "--name-only",
    registry.candidate_sha,
    "--",
    "apps",
    "packages",
    "services",
    "pnpm-lock.yaml",
  )
    .toString()
    .trim()
    .split("\n");
  requireGate(
    same(expected.slice().sort(), Object.keys(registry.files).sort()),
    "ACCEPTED_SCOPE_OMISSION",
  );
  const current = git(
    root,
    "ls-tree",
    "-r",
    "--name-only",
    candidate,
    "--",
    "apps",
    "packages",
    "services",
    "pnpm-lock.yaml",
  )
    .toString()
    .trim()
    .split("\n");
  requireGate(
    same(expected.slice().sort(), current.slice().sort()),
    "UNAPPROVED_BEHAVIOR_PATHS",
  );
  requireGate(
    same(gitHashes(root, registry.candidate_sha, expected), registry.files),
    "ACCEPTED_REGISTRY_TAMPER",
  );
  const currentHashes = gitHashes(root, candidate, expected);
  for (const p of expected)
    requireGate(
      currentHashes[p] === registry.files[p],
      "UNAPPROVED_SUCCESSOR:" + p,
    );
  const inclusion = JSON.parse(readRef(root, registry.inclusion_ref));
  const required = [
    "W00",
    ...inclusion.sources.map((s) => s.id),
    "drug-import-baseline",
  ].sort();
  requireGate(
    same(required, registry.required_items.slice().sort()),
    "ACCEPTED_ITEM_OMISSION",
  );
  return {
    scope_id: registry.scope_id,
    candidate_sha: registry.candidate_sha,
    acceptance_ref: registry.acceptance_ref,
    required_items: registry.required_items,
    snapshot_sha256: sha256(
      fs.readFileSync(
        path.join(
          root,
          ".agents/work-items/evidence/ACI-0316-accepted-scope.json",
        ),
      ),
    ),
  };
}
export function successorScopePreflight(root, candidate) {
  const h = {
    git,
    gitHashes,
    sha256,
    inside,
    safeRelative,
    readRef,
    checkAcceptance,
    requireGate,
  };
  const selector = scopeSelector(root, candidate, h);
  requireGate(selector, "SCOPE_SELECTOR_REQUIRED");
  if (selector.schema_version === "3.0.0")
    return validateFormalSelectorCandidate(root, candidate, selector);
  return validateSuccessorScope(root, candidate, selector.registry_ref, h);
}
export function hashFiles(root) {
  const entries = {};
  function visit(dir, prefix = "") {
    for (const entry of fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const name = prefix + entry.name;
      safeRelative(name);
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(path.join(dir, entry.name));
        const rel = path.relative(
          fs.realpathSync(root),
          fs.realpathSync(path.join(dir, entry.name)),
        );
        requireGate(
          !rel.startsWith("..") && !path.isAbsolute(rel),
          "ARTIFACT_SYMLINK_ESCAPE",
        );
        entries[name] = sha256("symlink:" + target.replaceAll("\\", "/"));
      } else if (entry.isDirectory())
        visit(path.join(dir, entry.name), name + "/");
      else {
        requireGate(entry.isFile(), "ARTIFACT_NOT_FILE");
        entries[name] = sha256(fs.readFileSync(path.join(dir, entry.name)));
      }
    }
  }
  visit(root);
  requireGate(Object.keys(entries).length > 0, "EMPTY_ARTIFACT");
  return entries;
}
export function verifyFiles(root, expected) {
  requireGate(same(hashFiles(root), expected), "RUNTIME_BYTES_DRIFT");
}
export function verifySigned(
  document,
  trust,
  purpose,
  subject,
  now = Date.now(),
) {
  requireGate(
    document && typeof document === "object",
    "SIGNED_DOCUMENT_MISSING",
  );
  const { signature, ...payload } = document;
  const key = trust.keys?.find((k) => k.key_id === payload.key_id);
  requireGate(
    key &&
      key.purpose === purpose &&
      key.principal === payload.principal &&
      payload.purpose === purpose &&
      payload.subject_sha256 === subject &&
      payload.target_environment === "https://clinic.boonai.cn" &&
      Date.parse(payload.issued_at) <= now &&
      Date.parse(payload.expires_at) > now &&
      Date.parse(payload.issued_at) > now - 24 * 60 * 60 * 1000,
    "SIGNED_RECEIPT_BINDING",
  );
  const publicKey = createPublicKey(key.public_key);
  requireGate(
    publicKey.asymmetricKeyType === "ed25519" &&
      typeof signature === "string" &&
      Buffer.from(signature, "base64").length === 64 &&
      verify(
        null,
        Buffer.from(canonicalHash(payload)),
        publicKey,
        Buffer.from(signature, "base64"),
      ),
    "SIGNATURE_REJECTED",
  );
  return payload;
}
export function externalEvidence(root, document) {
  requireGate(
    document.evidence && Object.keys(document.evidence).length > 0,
    "EVIDENCE_FILES_MISSING",
  );
  for (const ref of Object.values(document.evidence)) {
    requireGate(
      ref && /^[a-f0-9]{64}$/.test(ref.sha256 || ""),
      "EVIDENCE_HASH_MISSING",
    );
    requireGate(
      sha256(fs.readFileSync(inside(root, ref.file))) === ref.sha256,
      "EVIDENCE_BYTES_CHANGED",
    );
  }
}
const hasEvidence = (proof, name) =>
  /^[a-f0-9]{64}$/.test(proof.evidence?.[name]?.sha256 || "");
function exactKeys(value, keys) {
  requireGate(
    value && same(Object.keys(value).sort(), keys.slice().sort()),
    "MANIFEST_UNKNOWN_OR_MISSING_FIELDS",
  );
}
export function checkManifest(manifest) {
  exactKeys(manifest, [
    "schema_version",
    "status",
    "release_id",
    "target_environment",
    "source",
    "build",
    "accepted_scope",
    "artifacts",
    "migrations",
    "versions",
    "integrity_sha256",
  ]);
  exactKeys(manifest.source, ["commit_sha", "tree_sha", "lock_sha256"]);
  exactKeys(manifest.build, ["method", "parameters"]);
  exactKeys(manifest.accepted_scope, [
    "scope_id",
    "candidate_sha",
    "acceptance_ref",
    "required_items",
    "snapshot_sha256",
  ]);
  exactKeys(manifest.artifacts, ["web", "integration"]);
  exactKeys(manifest.versions, [
    "tenant_id",
    "clinic_id",
    "configuration",
    "knowledge",
    "rules",
  ]);
  for (const c of ["configuration", "knowledge", "rules"])
    exactKeys(manifest.versions[c], ["version", "sha256"]);
  requireGate(
    manifest?.schema_version === "1.0.0" &&
      manifest.status === "CANDIDATE_BUILD" &&
      canonicalHash(manifest) === manifest.integrity_sha256,
    "MANIFEST_HASH",
  );
  requireGate(
    /^[A-Za-z0-9][A-Za-z0-9_-]{2,80}$/.test(manifest.release_id) &&
      manifest.target_environment === "https://clinic.boonai.cn" &&
      /^[a-f0-9]{40}$/.test(manifest.source?.commit_sha || "") &&
      /^[a-f0-9]{40}$/.test(manifest.source?.tree_sha || "") &&
      /^[a-f0-9]{64}$/.test(manifest.source?.lock_sha256 || ""),
    "MANIFEST_SOURCE_TARGET",
  );
  requireGate(
    manifest.build?.method === "GIT_ARCHIVE_DOCKER" &&
      manifest.build.parameters === "FROZEN_LOCKFILE_DEFAULT" &&
      manifest.accepted_scope?.required_items?.length >= 9 &&
      new Set(manifest.accepted_scope.required_items).size ===
        manifest.accepted_scope.required_items.length &&
      /^[a-f0-9]{64}$/.test(manifest.accepted_scope?.snapshot_sha256 || ""),
    "MANIFEST_BUILD_SCOPE",
  );
  for (const component of ["web", "integration"]) {
    const item = manifest.artifacts?.[component];
    exactKeys(item, ["image_id", "archive_sha256", "archive_file", "files"]);
    requireGate(
      /^sha256:[a-f0-9]{64}$/.test(item?.image_id || "") &&
        /^[a-f0-9]{64}$/.test(item?.archive_sha256 || "") &&
        item.archive_file === component + ".tar" &&
        Object.keys(item.files || {}).length > 0,
      "MANIFEST_ARTIFACT",
    );
    for (const [p, h] of Object.entries(item.files)) {
      safeRelative(p);
      requireGate(/^[a-f0-9]{64}$/.test(h), "MANIFEST_FILE_HASH");
    }
  }
  requireGate(
    Object.keys(manifest.migrations || {}).length > 0,
    "MISSING_MIGRATIONS",
  );
  requireGate(
    manifest.artifacts.web.files["source-revision"] ===
      sha256(manifest.source.commit_sha + "\n"),
    "WEB_SOURCE_MARKER_MISMATCH",
  );
  for (const [p, h] of Object.entries(manifest.migrations)) {
    requireGate(
      /^\d{4}_[A-Za-z0-9_-]+\.sql$/.test(p) && /^[a-f0-9]{64}$/.test(h),
      "MIGRATION_HASH",
    );
    requireGate(
      manifest.artifacts.integration.files["migrations/" + p] === h,
      "MIGRATION_ARTIFACT_MISMATCH",
    );
  }
  const v = manifest.versions;
  requireGate(
    /^ten_[A-Za-z0-9_-]{3,128}$/.test(v?.tenant_id || "") &&
      /^cli_[A-Za-z0-9_-]{3,128}$/.test(v?.clinic_id || "") &&
      ["configuration", "knowledge", "rules"].every(
        (k) =>
          v[k] &&
          typeof v[k].version === "string" &&
          v[k].version.length > 0 &&
          /^[a-f0-9]{64}$/.test(v[k].sha256 || ""),
      ),
    "MISSING_SCOPED_VERSIONS",
  );
  return manifest;
}
export function bundleCheck(bundle, manifest) {
  checkManifest(manifest);
  for (const c of ["web", "integration"]) {
    requireGate(
      sha256(
        fs.readFileSync(inside(bundle, manifest.artifacts[c].archive_file)),
      ) === manifest.artifacts[c].archive_sha256,
      "ARCHIVE_CHANGED",
    );
  }
  verifyFiles(path.join(bundle, "web"), manifest.artifacts.web.files);
}
export function deploymentPreflight(manifest, documents, trust, root, now) {
  checkManifest(manifest);
  const subject = manifest.integrity_sha256;
  const approval = verifySigned(
    documents.approval,
    trust,
    "DEPLOY_APPROVAL",
    subject,
    now,
  );
  requireGate(
    approval.principal === "project_owner@ai-clinic-os" &&
      approval.release_id === manifest.release_id &&
      same(approval.versions, manifest.versions) &&
      same(approval.required_items, manifest.accepted_scope.required_items),
    "DEPLOY_APPROVAL_SCOPE",
  );
  sourceAcceptance(root, manifest, documents, approval);
  const backup = verifySigned(
    documents.backup,
    trust,
    "BACKUP_RESTORE",
    subject,
    now,
  );
  requireGate(
    backup.result === "PASS" &&
      backup.restore_test_sha256?.match(/^[a-f0-9]{64}$/) &&
      backup.backup_sha256?.match(/^[a-f0-9]{64}$/) &&
      backup.rollback_release_id &&
      backup.rollback_manifest_sha256?.match(/^[a-f0-9]{64}$/) &&
      backup.database_policy === "NO_AUTOMATIC_DOWNGRADE" &&
      backup.forward_compatible === true &&
      backup.write_stop_enforced === true &&
      hasEvidence(backup, "stop_write") &&
      backup.principal !== approval.principal &&
      backup.evidence?.backup?.sha256 === backup.backup_sha256 &&
      backup.evidence?.restore?.sha256 === backup.restore_test_sha256,
    "BACKUP_ROLLBACK_MISSING",
  );
  return { approval, backup };
}
export async function controlledTransition(effects) {
  await effects.audit("CONTROLLED_SWITCH", "STARTED");
  try {
    // Treat a timeout after successful start as a possible change; always restore.
    await effects.start();
    await effects.switchWeb();
    const actual = await effects.readback();
    await effects.audit("RUNTIME_READBACK", "DEPLOYED_UNVERIFIED");
    return actual;
  } catch (error) {
    let auditFailed = false;
    try {
      await effects.audit("DEPLOY_FAILED", error.message);
    } catch {
      auditFailed = true;
    }
    try {
      await effects.restore();
      await effects.verifyRollback();
    } catch {
      try {
        await effects.audit("ROLLBACK", "FAILED_OPERATOR_REQUIRED");
      } catch {
        /* Already fail closed. */
      }
      throw new Error("ROLLBACK_FAILED_OPERATOR_REQUIRED");
    }
    try {
      await effects.audit(
        "ROLLBACK",
        "RESTORED_APPLICATION_VERIFY_BEFORE_WRITES",
      );
    } catch {
      auditFailed = true;
    }
    if (auditFailed)
      throw new Error("AUDIT_FAILED_APPLICATION_RESTORED_OPERATOR_REQUIRED", {
        cause: error,
      });
    throw error;
  }
}
export function readbackCheck(manifest, actual) {
  checkManifest(manifest);
  requireGate(
    actual.source_revision === manifest.source.commit_sha &&
      actual.image_id === manifest.artifacts.integration.image_id &&
      actual.target_environment === manifest.target_environment &&
      actual.release_id === manifest.release_id &&
      same(actual.versions, manifest.versions),
    "RUNTIME_SOURCE_TARGET_CONFIGURATION",
  );
  requireGate(
    same(actual.web_files, manifest.artifacts.web.files) &&
      same(actual.integration_files, manifest.artifacts.integration.files),
    "RUNTIME_BYTES_DRIFT",
  );
  requireGate(
    same(actual.migrations, manifest.migrations),
    "MIGRATION_APPLICATION_MISMATCH",
  );
  requireGate(
    actual.read_only === true && actual.artifact_mounts === false,
    "RUNTIME_WRITABLE_OR_MOUNTED",
  );
  return {
    status: "DEPLOYED_UNVERIFIED",
    manifest_sha256: manifest.integrity_sha256,
    ...actual,
  };
}
export function productionCheck(manifest, actual, document, trust, now) {
  readbackCheck(manifest, actual);
  const proof = verifySigned(
    document,
    trust,
    "PRODUCTION_VERIFICATION",
    manifest.integrity_sha256,
    now,
  );
  requireGate(
    proof.result === "PASS" &&
      proof.release_id === manifest.release_id &&
      proof.runtime_sha256 === canonicalHash(actual) &&
      same(proof.required_items, manifest.accepted_scope.required_items) &&
      proof.validation_principal === proof.principal &&
      proof.validation_principal !== proof.deployment_principal &&
      proof.deployment_principal === actual.deployment_principal &&
      ["api", "browser", "fhir", "erp", "audit"].every((k) =>
        hasEvidence(proof, k),
      ),
    "PRODUCTION_EVIDENCE_MISSING",
  );
  return {
    status: "PRODUCTION_VERIFIED",
    release_id: manifest.release_id,
    manifest_sha256: manifest.integrity_sha256,
    runtime_sha256: canonicalHash(actual),
    verification_principal: proof.principal,
  };
}
