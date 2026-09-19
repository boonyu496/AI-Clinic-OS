#!/usr/bin/env node
/**
 * ACI-0246 P1 source/hash/path consistency check.
 *
 * Hash algorithm:
 * - File SHA-256: SHA-256 of the raw file bytes.
 *   Get-FileHash -Algorithm SHA256 <path>
 *   crypto.createHash("sha256").update(fs.readFileSync(path)).digest("hex")
 * - WorkItem.integrity_sha256: parse JSON, delete integrity_sha256, then
 *   SHA-256 of Buffer.from(JSON.stringify(obj, null, 2) + "\n", "utf8").
 *
 * Usage:
 *   node .agents/work-items/evidence/check-aci0246-p1-sources.mjs
 *   node .agents/work-items/evidence/check-aci0246-p1-sources.mjs --write-catalog
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const BASE = "8c277d96905130ceb3c7cf582c8d1955f01dcf22";
const CATALOG_REL =
  ".agents/work-items/evidence/ACI-0246-p1-source-catalog.json";
const PLACEHOLDER = /0246aa0|0000000000000000/;
const writeCatalog = process.argv.includes("--write-catalog");
const errors = [];

function abs(p) {
  return path.join(ROOT, p);
}
function fileSha(relPath) {
  return createHash("sha256")
    .update(fs.readFileSync(abs(relPath)))
    .digest("hex");
}
function jsonSelfSha(obj) {
  const copy = JSON.parse(JSON.stringify(obj));
  delete copy.integrity_sha256;
  return createHash("sha256")
    .update(Buffer.from(`${JSON.stringify(copy, null, 2)}\n`, "utf8"))
    .digest("hex");
}
function readJson(relPath) {
  return JSON.parse(fs.readFileSync(abs(relPath), "utf8"));
}
function mustExist(relPath, label) {
  if (!fs.existsSync(abs(relPath))) errors.push(`${label}: missing ${relPath}`);
}

const SOURCES = [
  {
    id: "ACI-0238",
    role: "G0",
    work_item: ".agents/work-items/ACI-0238.json",
    status: "ACCEPTED",
    exact_sha: "30c358a55b085ab21123096fe512a3ef789461a7",
    vr_id: "VR-023802",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0238-independent-rereview-30c358a.json",
    vr_conclusion: "PASS",
    ap_id: "AP-023801",
    ap_path:
      ".agents/work-items/approvals/ACI-0238-owner-final-acceptance.json",
    ap_decision: "ACCEPTED",
  },
  {
    id: "ACI-0239",
    role: "V1",
    work_item: ".agents/work-items/ACI-0239.json",
    status: "VALIDATED_CANDIDATE",
    exact_sha: "0acaaec3abe4e0ecd33aef0f71b1776245e0103b",
    vr_id: "VR-023901",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0239-independent-review-0acaaec.json",
    vr_conclusion: "PASS",
    ap_id: "AP-023901",
    ap_path: null,
    ap_decision: "UNSIGNED",
  },
  {
    id: "ACI-0240",
    role: "S1",
    work_item: ".agents/work-items/ACI-0240.json",
    status: "VALIDATED_CANDIDATE",
    exact_sha: "c76dab5eced8eec12a2bd190667f91830017b9c7",
    vr_id: "VR-024001",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0240-independent-review-c76dab5.json",
    vr_conclusion: "PASS",
    ap_id: "AP-024001",
    ap_path: null,
    ap_decision: "UNSIGNED",
  },
  {
    id: "ACI-0241",
    role: "R1",
    work_item: ".agents/work-items/ACI-0241.json",
    status: "VALIDATED_CANDIDATE",
    exact_sha: "ecf5bb37c9e7066c233bc99df8dd9f9b188f70d8",
    vr_id: "VR-024101",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0241-independent-review-ecf5bb3.json",
    vr_conclusion: "PASS",
    ap_id: "AP-024101",
    ap_path: null,
    ap_decision: "UNSIGNED",
  },
  {
    id: "ACI-0242",
    role: "K1",
    work_item: ".agents/work-items/ACI-0242.json",
    status: "VALIDATED_CANDIDATE",
    exact_sha: "d04324d9bf2a0460a6dbc39e372829ebb26f4bc7",
    vr_id: "VR-024201",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0242-independent-review-d04324d.json",
    vr_conclusion: "PASS",
    ap_id: "AP-024201",
    ap_path: null,
    ap_decision: "UNSIGNED",
    extra: {
      k1_list: ".agents/work-items/evidence/ACI-0242-k1-publish-list.json",
      k1_status: "BLOCKED",
    },
  },
  {
    id: "ACI-0243",
    role: "E1",
    work_item: ".agents/work-items/ACI-0243.json",
    status: "VALIDATED_CANDIDATE",
    exact_sha: "50633f68ac1bdf383fafeee5005e2b57b9697a6a",
    vr_id: "VR-024301",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0243-independent-review-50633f6.json",
    vr_conclusion: "PASS",
    ap_id: "AP-024301",
    ap_path: null,
    ap_decision: "UNSIGNED",
  },
  {
    id: "ACI-0244",
    role: "T1",
    work_item: ".agents/work-items/ACI-0244.json",
    status: "VALIDATED_CANDIDATE",
    exact_sha: "09734bd6ad822f30d0a04888562ae956641f36ac",
    vr_id: "VR-024401",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0244-independent-review-09734bd.json",
    vr_conclusion: "PASS",
    ap_id: "AP-024401",
    ap_path: null,
    ap_decision: "UNSIGNED",
  },
  {
    id: "ACI-0245",
    role: "X1",
    work_item: ".agents/work-items/ACI-0245.json",
    status: "VALIDATED_CANDIDATE",
    exact_sha: "d3c17c426474b25b1f626bfb492e9bfb27350066",
    vr_id: "VR-024501",
    vr_path:
      ".agents/work-items/validation-reports/ACI-0245-independent-review-d3c17c4.json",
    vr_conclusion: "PASS",
    ap_id: "AP-024501",
    ap_path: null,
    ap_decision: "UNSIGNED",
  },
];

const PLAN31 =
  "docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md";
const README = "docs/README.md";
const MATRIX = ".agents/work-items/evidence/ACI-0246-p1-enablement-matrix.md";
const WORK = ".agents/work-items/ACI-0246.json";
const OUTPUT = ".agents/work-items/agent-outputs/ACI-0246.json";
const HANDOFF = ".agents/work-items/handoffs/ACI-0246.md";
const INDEX = ".agents/work-items/handoffs/HANDOFF-INDEX.md";

const catalogSources = [];
for (const src of SOURCES) {
  mustExist(src.work_item, src.id);
  mustExist(src.vr_path, src.id);
  if (src.ap_path) mustExist(src.ap_path, src.id);
  if (src.extra?.k1_list) mustExist(src.extra.k1_list, src.id);
  if (!fs.existsSync(abs(src.work_item))) continue;
  const work = readJson(src.work_item);
  if (work.status !== src.status) {
    errors.push(`${src.id}: work item status ${work.status} != ${src.status}`);
  }
  const vr = readJson(src.vr_path);
  if (vr.report_id !== src.vr_id) {
    errors.push(`${src.id}: VR id ${vr.report_id} != ${src.vr_id}`);
  }
  if (vr.conclusion !== src.vr_conclusion) {
    errors.push(
      `${src.id}: VR conclusion ${vr.conclusion} != ${src.vr_conclusion}`,
    );
  }
  if (src.ap_path) {
    const ap = readJson(src.ap_path);
    if (ap.decision !== src.ap_decision) {
      errors.push(
        `${src.id}: AP decision ${ap.decision} != ${src.ap_decision}`,
      );
    }
  }
  if (src.extra?.k1_list) {
    const k1 = readJson(src.extra.k1_list);
    if (k1.status !== src.extra.k1_status) {
      errors.push(`K1 list status ${k1.status} != ${src.extra.k1_status}`);
    }
  }
  catalogSources.push({
    ...src,
    work_item_sha256: fileSha(src.work_item),
    vr_sha256: fileSha(src.vr_path),
    ap_sha256: src.ap_path ? fileSha(src.ap_path) : null,
    k1_list_sha256: src.extra?.k1_list ? fileSha(src.extra.k1_list) : null,
  });
}

mustExist(PLAN31, "31-plan");
mustExist(README, "README");
mustExist(MATRIX, "matrix");
mustExist(WORK, "ACI-0246");
mustExist(OUTPUT, "agent-output");
mustExist(HANDOFF, "handoff");

if (fs.existsSync(abs(PLAN31))) {
  const plan = fs.readFileSync(abs(PLAN31), "utf8");
  if (!plan.includes("### Phase 6"))
    errors.push("31-plan missing Phase 6 heading");
  if (!plan.includes("| P1")) errors.push("31-plan missing P1 row");
  if (!plan.includes("### 13.4")) errors.push("31-plan missing section 13.4");
}
if (fs.existsSync(abs(README))) {
  const readme = fs.readFileSync(abs(README), "utf8");
  if (
    !readme.includes(
      "31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md",
    )
  ) {
    errors.push("docs/README.md missing 31-plan link");
  }
}
if (fs.existsSync(abs(MATRIX))) {
  const matrix = fs.readFileSync(abs(MATRIX), "utf8");
  if (!matrix.includes("VR-023802")) {
    errors.push("matrix must cite VR-023802 for G0");
  }
  if (
    !matrix.includes("SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD")
  ) {
    errors.push("matrix missing overall WITHHELD status");
  }
  for (const src of SOURCES) {
    if (!matrix.includes(src.id)) errors.push(`matrix missing ${src.id}`);
  }
}

if (
  fs.existsSync(abs(WORK)) &&
  fs.existsSync(abs(OUTPUT)) &&
  fs.existsSync(abs(HANDOFF))
) {
  const work = readJson(WORK);
  const output = readJson(OUTPUT);
  const handoff = fs.readFileSync(abs(HANDOFF), "utf8");
  const index = fs.readFileSync(abs(INDEX), "utf8");
  if (work.status !== "AWAITING_VALIDATION") {
    errors.push(`WorkItem status ${work.status} != AWAITING_VALIDATION`);
  }
  if (output.status !== "AWAITING_VALIDATION") {
    errors.push(`AgentOutput status ${output.status} != AWAITING_VALIDATION`);
  }
  if (!handoff.includes("状态：AWAITING_VALIDATION")) {
    errors.push("handoff status != AWAITING_VALIDATION");
  }
  if (!index.includes("| ACI-0246 | AWAITING_VALIDATION")) {
    errors.push("HANDOFF-INDEX ACI-0246 status != AWAITING_VALIDATION");
  }
  for (const [name, ref] of [
    ["human_gate_record", work.human_gate_record],
    ["task_request_ref", work.task_request_ref],
    ["agent_output_ref", work.agent_output_ref],
  ]) {
    if (!ref?.uri || !ref.integrity_sha256) {
      errors.push(`WorkItem.${name} missing`);
      continue;
    }
    if (PLACEHOLDER.test(ref.integrity_sha256)) {
      errors.push(`WorkItem.${name} placeholder hash`);
    }
    const fileRel = ref.uri.replace(/^repo:\/\//, "");
    if (!fs.existsSync(abs(fileRel))) {
      errors.push(`WorkItem.${name} target missing ${fileRel}`);
      continue;
    }
    const actual = fileSha(fileRel);
    if (actual !== ref.integrity_sha256) {
      errors.push(
        `WorkItem.${name} hash mismatch declared=${ref.integrity_sha256} actual=${actual}`,
      );
    }
  }
  const selfActual = jsonSelfSha(work);
  if (PLACEHOLDER.test(work.integrity_sha256 || "")) {
    errors.push("WorkItem.integrity_sha256 is placeholder");
  }
  if (work.integrity_sha256 !== selfActual) {
    errors.push(
      `WorkItem.integrity_sha256 mismatch declared=${work.integrity_sha256} actual=${selfActual}`,
    );
  }
  const declared = new Set(
    [...(output.changed_paths || []), ...(output.stamp_paths || [])].map((p) =>
      p.split("\\").join("/"),
    ),
  );
  const diff = spawnSync("git", ["diff", "--name-only", `${BASE}..HEAD`], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (diff.status !== 0) {
    errors.push(`git diff failed: ${diff.stderr || diff.stdout}`);
  } else {
    const changed = new Set(
      diff.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((p) => p.split("\\").join("/")),
    );
    const extra = spawnSync("git", ["status", "--porcelain"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    for (const line of extra.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const raw = line.slice(3).trim().split(" -> ").pop();
      if (raw) changed.add(raw.split("\\").join("/"));
    }
    const declaredNotChanged = [...declared].filter((p) => !changed.has(p));
    const changedNotDeclared = [...changed].filter((p) => !declared.has(p));
    if (declaredNotChanged.length) {
      errors.push(
        `declared-not-changed=${declaredNotChanged.length}: ${declaredNotChanged.join(",")}`,
      );
    }
    if (changedNotDeclared.length) {
      errors.push(
        `changed-not-declared=${changedNotDeclared.length}: ${changedNotDeclared.join(",")}`,
      );
    }
  }
}

const catalog = {
  schema_version: "1.0.0",
  work_item_id: "ACI-0246",
  hash_algorithm: {
    file_sha256: "SHA-256 of raw file bytes",
    workitem_self_sha256:
      "JSON.parse, delete integrity_sha256, SHA-256 of JSON.stringify(obj, null, 2) + newline",
  },
  base_sha: BASE,
  overall_status: "SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD",
  production_ready: false,
  sources: catalogSources,
  plan31: fs.existsSync(abs(PLAN31))
    ? { path: PLAN31, sha256: fileSha(PLAN31) }
    : null,
};

if (writeCatalog) {
  fs.writeFileSync(
    abs(CATALOG_REL),
    `${JSON.stringify(catalog, null, 2)}\n`,
    "utf8",
  );
}

if (fs.existsSync(abs(CATALOG_REL)) && !writeCatalog) {
  const frozen = readJson(CATALOG_REL);
  for (const src of frozen.sources || []) {
    if (src.work_item_sha256 !== fileSha(src.work_item)) {
      errors.push(`catalog ${src.id} work_item hash drift`);
    }
    if (src.vr_sha256 !== fileSha(src.vr_path)) {
      errors.push(`catalog ${src.id} vr hash drift`);
    }
  }
}

if (errors.length) {
  console.error("ACI0246_P1_SOURCE_CHECK=FAIL");
  for (const e of errors) console.error(`- ${e}`);
  process.exit(1);
}
console.log("ACI0246_P1_SOURCE_CHECK=PASS");
console.log(`sources=${SOURCES.length}`);
console.log("production_enablement=WITHHELD");
