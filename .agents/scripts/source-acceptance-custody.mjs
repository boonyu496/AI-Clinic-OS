import fs from "node:fs";
import path from "node:path";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  checkAcceptance,
  readRef,
  sha256,
  git,
  requireGate,
  safeRelative,
} from "./release-gate.mjs";

const same = (a, b) =>
  canonicalHash({ value: a }) === canonicalHash({ value: b });
function shape(value, keys) {
  requireGate(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      same(Object.keys(value).sort(), keys.slice().sort()),
    "SOURCE_CUSTODY_SHAPE",
  );
}
function relative(value) {
  requireGate(
    typeof value === "string" && /^[A-Za-z0-9_./-]+$/.test(value),
    "SOURCE_CUSTODY_PATH",
  );
  return safeRelative(value);
}
function reference(value) {
  shape(value, ["uri", "integrity_sha256"]);
  requireGate(
    /^repo:\/\//.test(value.uri) &&
      /^[a-f0-9]{64}$/.test(value.integrity_sha256),
    "SOURCE_CUSTODY_REFERENCE",
  );
  return relative(value.uri.slice(7));
}
function protectedStat(file, directory) {
  const stat = fs.lstatSync(file);
  requireGate(
    !stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile()),
    "SOURCE_CUSTODY_FILE_TYPE",
  );
  requireGate(
    stat.uid === 0 && (stat.mode & 0o222) === 0,
    "SOURCE_CUSTODY_MUTABLE_OR_UNOWNED",
  );
  if (!directory)
    requireGate(
      stat.nlink === 1 && stat.size <= 8 * 1024 * 1024,
      "SOURCE_CUSTODY_FILE_LIMIT",
    );
}
function protectedRoot(sourceRoot, root) {
  requireGate(
    process.platform === "linux",
    "SOURCE_CUSTODY_POSIX_HOST_REQUIRED",
  );
  requireGate(
    typeof root === "string" &&
      path.isAbsolute(root) &&
      root === path.resolve(root),
    "SOURCE_CUSTODY_ROOT",
  );
  requireGate(fs.realpathSync(root) === root, "SOURCE_CUSTODY_ROOT_SYMLINK");
  const source = fs.realpathSync(sourceRoot);
  const overlaps = (a, b) => {
    const r = path.relative(a, b);
    return (
      !r ||
      (!r.startsWith(".." + path.sep) && r !== ".." && !path.isAbsolute(r))
    );
  };
  requireGate(
    !overlaps(source, root) && !overlaps(root, source),
    "SOURCE_CUSTODY_SOURCE_OVERLAP",
  );
  protectedStat(root, true);
  // The immutable root must not be replaceable by an untrusted ancestor.
  // Root-owned sticky /tmp is allowed for controlled local tests/operator staging.
  for (let parent = path.dirname(root); ; parent = path.dirname(parent)) {
    const stat = fs.lstatSync(parent);
    requireGate(
      stat.isDirectory() &&
        !stat.isSymbolicLink() &&
        stat.uid === 0 &&
        ((stat.mode & 0o022) === 0 || (stat.mode & 0o1000) !== 0),
      "SOURCE_CUSTODY_UNTRUSTED_PARENT",
    );
    if (parent === path.dirname(parent)) break;
  }
}
function inventory(root, folder = root, depth = 0, found = []) {
  requireGate(depth < 64, "SOURCE_CUSTODY_FILE_LIMIT");
  for (const name of fs.readdirSync(folder)) {
    const file = path.join(folder, name),
      stat = fs.lstatSync(file);
    requireGate(!stat.isSymbolicLink(), "SOURCE_CUSTODY_FILE_TYPE");
    protectedStat(file, stat.isDirectory());
    if (stat.isDirectory()) inventory(root, file, depth + 1, found);
    else {
      found.push(relative(path.relative(root, file)));
      requireGate(found.length <= 4096, "SOURCE_CUSTODY_FILE_LIMIT");
    }
  }
  return found.sort();
}

// The location is operational; the portable index (source/tree/AP/all raw bytes)
// is immutable and cryptographically bound by the verified owner approval.
export function sourceAcceptance(root, manifest, documents, approval) {
  const custody = documents.source_acceptance_custody;
  if (
    custody === undefined &&
    approval.source_acceptance_custody_sha256 === undefined
  )
    return checkAcceptance(
      root,
      documents.source_acceptance_ref,
      manifest.source.commit_sha,
    );
  try {
    shape(custody, ["schema_version", "root", "index_ref"]);
    requireGate(custody.schema_version === "1.0.0", "SOURCE_CUSTODY_VERSION");
    const indexPath = reference(custody.index_ref);
    requireGate(
      approval.source_acceptance_custody_sha256 ===
        custody.index_ref.integrity_sha256,
      "SOURCE_CUSTODY_APPROVAL_BINDING",
    );
    protectedRoot(root, custody.root);
    const actual = inventory(custody.root);
    protectedStat(path.join(custody.root, indexPath), false);
    const index = readRef(custody.root, custody.index_ref, true);
    shape(index, [
      "schema_version",
      "source",
      "acceptance_ref",
      "files",
      "integrity_sha256",
    ]);
    shape(index.source, ["commit_sha", "tree_sha"]);
    requireGate(
      index.schema_version === "1.0.0" &&
        same(index.source, {
          commit_sha: manifest.source.commit_sha,
          tree_sha: manifest.source.tree_sha,
        }),
      "SOURCE_CUSTODY_SOURCE_BINDING",
    );
    requireGate(
      same(index.acceptance_ref, documents.source_acceptance_ref),
      "SOURCE_CUSTODY_AP_BINDING",
    );
    const apPath = reference(index.acceptance_ref);
    requireGate(
      index.files &&
        typeof index.files === "object" &&
        !Array.isArray(index.files) &&
        !Object.hasOwn(index.files, indexPath) &&
        Object.keys(index.files).length > 0,
      "SOURCE_CUSTODY_INVENTORY",
    );
    const declared = Object.keys(index.files).map(relative).sort();
    requireGate(
      same(actual, [...declared, indexPath].sort()),
      "SOURCE_CUSTODY_INVENTORY",
    );
    for (const file of declared) {
      requireGate(
        /^[a-f0-9]{64}$/.test(index.files[file]) &&
          sha256(fs.readFileSync(path.join(custody.root, file))) ===
            index.files[file],
        "SOURCE_CUSTODY_BYTES_CHANGED",
      );
    }
    const required = new Set([apPath]);
    function graph(value) {
      if (!value || typeof value !== "object") return;
      if ("uri" in value && "integrity_sha256" in value) {
        const p = reference({
          uri: value.uri,
          integrity_sha256: value.integrity_sha256,
        });
        required.add(p);
        requireGate(
          index.files[p] === value.integrity_sha256,
          "SOURCE_CUSTODY_UNPINNED_REFERENCE",
        );
      } else for (const child of Object.values(value)) graph(child);
    }
    graph(index.acceptance_ref);
    const ap = checkAcceptance(
      custody.root,
      index.acceptance_ref,
      manifest.source.commit_sha,
    );
    graph(ap);
    for (const ref of ap.accepted_validation_chain)
      graph(readRef(custody.root, ref, true));
    requireGate(
      same([...required].sort(), declared),
      "SOURCE_CUSTODY_INVENTORY",
    );
    requireGate(
      ap.accepted_candidate.tree_sha === manifest.source.tree_sha &&
        git(root, "rev-parse", manifest.source.commit_sha + "^{tree}")
          .toString()
          .trim() === manifest.source.tree_sha,
      "SOURCE_CUSTODY_TREE_BINDING",
    );
    return ap;
  } catch (error) {
    if (
      /^(SOURCE_CUSTODY_|ACCEPTANCE_BINDING|INDEPENDENT_REVIEW_BINDING|REFERENCE_BYTES_CHANGED|CONTROLLED_HASH_CHANGED|UNSAFE_PATH|PATH_ESCAPE)/.test(
        error.message,
      )
    )
      throw error;
    throw new Error("SOURCE_CUSTODY_UNREADABLE", { cause: error });
  }
}
