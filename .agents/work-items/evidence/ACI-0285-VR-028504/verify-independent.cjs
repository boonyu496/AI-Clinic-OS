"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const reviewRoot = process.argv[2];
const bindingPath = process.argv[3];
const outPath = process.argv[4];
if (!reviewRoot || !bindingPath || !outPath) {
  console.error("usage: node verify-independent.cjs <reviewRoot> <binding> <out>");
  process.exit(2);
}

function git(args) {
  return execFileSync("git", args, {
    cwd: reviewRoot,
    encoding: "utf8",
  }).replace(/\r\n/g, "\n");
}

function shaFile(full) {
  return crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
}

function selfHash(obj) {
  const copy = { ...obj };
  delete copy.integrity_sha256;
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(copy))
    .digest("hex");
}

function nameStatus(from, to) {
  const text = git(["diff", "--name-status", from, to]).trim();
  if (!text) return [];
  return text.split("\n").map((line) => {
    const parts = line.split("\t");
    return { status: parts[0], path: parts.slice(1).join("\t") };
  });
}

function diffList(left, right) {
  const key = (item) => `${item.status}\t${item.path}`;
  const ls = [...left].map(key).sort();
  const rs = [...right].map(key).sort();
  const lset = new Set(ls);
  const rset = new Set(rs);
  return {
    equal: ls.length === rs.length && ls.every((item, i) => item === rs[i]),
    missing_from_git: rs.filter((item) => !lset.has(item)),
    extra_in_git: ls.filter((item) => !rset.has(item)),
    git_count: ls.length,
    claimed_count: rs.length,
  };
}

function walk(value, file, results) {
  if (!value || typeof value !== "object") return;
  if (
    typeof value.uri === "string" &&
    value.uri.startsWith("repo://") &&
    typeof value.integrity_sha256 === "string"
  ) {
    const rel = value.uri.slice("repo://".length);
    const full = path.join(reviewRoot, rel);
    const exists = fs.existsSync(full);
    const actual = exists ? shaFile(full) : null;
    results.push({
      file,
      target: rel,
      declared: value.integrity_sha256,
      actual,
      status: !exists ? "MISSING" : actual === value.integrity_sha256 ? "PASS" : "FAIL",
    });
  }
  for (const child of Object.values(value)) walk(child, file, results);
}

const binding = JSON.parse(fs.readFileSync(bindingPath, "utf8"));
const head = git(["rev-parse", "HEAD"]).trim();
const parent = git(["rev-parse", "HEAD^"]).trim();
const status = git(["status", "--porcelain"]).trim();
const parentCheck = spawnSync("git", ["diff", "--check", parent, "HEAD"], {
  cwd: reviewRoot,
  encoding: "utf8",
});
const baselineCheck = spawnSync(
  "git",
  ["diff", "--check", binding.comparison_baseline, "HEAD"],
  { cwd: reviewRoot, encoding: "utf8" },
);
const repairGit = nameStatus(parent, "HEAD");
const baselineGit = nameStatus(binding.comparison_baseline, "HEAD");
const productionDelta = git([
  "diff",
  "--name-only",
  parent,
  "HEAD",
  "--",
  "apps",
  "services",
  "infra",
  "packages",
  "package.json",
]).trim();

const roots = [
  ".agents/work-items/ACI-0285.json",
  ".agents/work-items/task-requests/ACI-0285.json",
  ".agents/work-items/agent-outputs/ACI-0285.json",
  ".agents/work-items/validation-reports/ACI-0285-VR-028503.json",
];
const hashes = [];
for (const rel of roots) {
  const full = path.join(reviewRoot, rel);
  const obj = JSON.parse(fs.readFileSync(full, "utf8"));
  const actual = selfHash(obj);
  hashes.push({
    file: rel,
    kind: "self",
    declared: obj.integrity_sha256 ?? null,
    actual,
    status: obj.integrity_sha256 === actual ? "PASS" : "FAIL",
  });
  walk(obj, rel, hashes);
}

const work = JSON.parse(
  fs.readFileSync(path.join(reviewRoot, ".agents/work-items/ACI-0285.json"), "utf8"),
);
const task = JSON.parse(
  fs.readFileSync(
    path.join(reviewRoot, ".agents/work-items/task-requests/ACI-0285.json"),
    "utf8",
  ),
);
const matrix = fs.readFileSync(
  path.join(
    reviewRoot,
    ".agents/work-items/evidence/ACI-0285-repair/implementation-matrix.md",
  ),
  "utf8",
);
const rbac = fs.readFileSync(
  path.join(reviewRoot, "docs/09-RBAC-PERMISSIONS.md"),
  "utf8",
);
const contract = {
  forbidden_actions_equal:
    JSON.stringify(task.forbidden_actions) === JSON.stringify(work.forbidden_actions),
  acceptance_equal:
    JSON.stringify(task.acceptance_criteria) ===
    JSON.stringify(work.acceptance_criteria),
  allowed_paths_equal:
    JSON.stringify(task.allowed_paths) === JSON.stringify(work.allowed_paths),
  option_a_roles: ["DOCTOR", "NURSE", "CLINIC_ADMIN"].every((role) =>
    String(work.forbidden_actions[2]).includes(role),
  ),
  physician_boundary: String(work.forbidden_actions[2]).includes("DOCTOR+PHYSICIAN"),
  awaiting_validation: work.status === "AWAITING_VALIDATION",
  principals_distinct: work.implementation_principal !== work.validation_principal,
  matrix_pending_phrase: matrix.includes("R1-F07 仍待所有者裁决"),
  matrix_points_at_old_binding: matrix.includes(
    ".agents/work-items/evidence/ACI-0285-repair/candidate-binding.json",
  ),
  rbac_header_baseline: rbac.includes("状态：`BASELINE`"),
  rbac_registration_boundary: rbac.includes("不授予额外临床权限"),
  rbac_complete_physician: rbac.includes(
    "`ENCOUNTER_COMPLETE` 仅允许精确 tenant/clinic 范围内具有有效 `DOCTOR` 岗位、`PHYSICIAN` 资格",
  ),
};

const report = {
  reviewer: "cursor@host",
  subject_separation:
    "cursor@host authored ancestor 39f137e0 and is a recorded implementation principal; this check is technical evidence and is not final independent acceptance.",
  head,
  parent,
  binding_candidate: binding.candidate,
  binding_immediate_parent: binding.immediate_parent,
  binding_baseline: binding.comparison_baseline,
  head_matches_binding: head === binding.candidate,
  parent_matches_binding: parent === binding.immediate_parent,
  worktree_status: status,
  diff_check_parent_exit: parentCheck.status,
  diff_check_parent_stderr: (parentCheck.stderr || "").trim(),
  diff_check_baseline_exit: baselineCheck.status,
  repair_paths: diffList(repairGit, binding.repair_changed_paths),
  baseline_paths: diffList(baselineGit, binding.baseline_changed_paths),
  production_delta_parent_to_head: productionDelta ? productionDelta.split("\n") : [],
  hash_fail: hashes.filter((item) => item.status !== "PASS").length,
  hash_total: hashes.length,
  hashes,
  contract,
};
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
const failed =
  !report.head_matches_binding ||
  !report.parent_matches_binding ||
  report.worktree_status !== "" ||
  report.diff_check_parent_exit !== 0 ||
  report.diff_check_baseline_exit !== 0 ||
  !report.repair_paths.equal ||
  !report.baseline_paths.equal ||
  report.production_delta_parent_to_head.length !== 0 ||
  report.hash_fail !== 0 ||
  !contract.forbidden_actions_equal ||
  !contract.acceptance_equal ||
  !contract.allowed_paths_equal ||
  !contract.option_a_roles ||
  !contract.physician_boundary ||
  !contract.awaiting_validation ||
  contract.matrix_pending_phrase ||
  !contract.rbac_header_baseline ||
  !contract.rbac_registration_boundary ||
  !contract.rbac_complete_physician;
console.log(
  JSON.stringify({
    failed,
    hash_fail: report.hash_fail,
    hash_total: report.hash_total,
    repair_equal: report.repair_paths.equal,
    baseline_equal: report.baseline_paths.equal,
    production_delta: report.production_delta_parent_to_head.length,
    matrix_points_at_old_binding: contract.matrix_points_at_old_binding,
  }),
);
process.exit(failed ? 1 : 0);
