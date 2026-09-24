import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(process.cwd());

function getFileByteHash(relPath) {
  const cleanPath = relPath.replace(/^repo:\/\//, "");
  const fullPath = path.resolve(ROOT, cleanPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Referenced file does not exist: ${fullPath} (${relPath})`);
  }
  const buf = fs.readFileSync(fullPath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function computeSelfHash(obj) {
  const copy = { ...obj };
  delete copy.integrity_sha256;
  const canonical = JSON.stringify(copy);
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

console.log("=== CANDIDATE INTEGRITY & GOVERNANCE GATE VERIFIER ===");
console.log(`Repository Root: ${ROOT}\n`);

let hasFailure = false;
let totalSelfChecked = 0;
let totalSelfPassed = 0;
let totalRefsChecked = 0;
let totalRefsPassed = 0;

const candidateIds = ["ACI-0274", "ACI-0275", "ACI-0276"];
const targetFiles = [];

for (const id of candidateIds) {
  targetFiles.push(`.agents/work-items/${id}.json`);
  targetFiles.push(`.agents/work-items/task-requests/${id}.json`);
  targetFiles.push(`.agents/work-items/agent-outputs/${id}.json`);
}

// 1. Verify 9/9 root self-hashes
console.log("--- 1. Root Content Self-Hashes (9 Objects) ---");
for (const rel of targetFiles) {
  totalSelfChecked++;
  const fullPath = path.resolve(ROOT, rel);
  if (!fs.existsSync(fullPath)) {
    console.error(`[FAIL] File missing: ${rel}`);
    hasFailure = true;
    continue;
  }
  const content = fs.readFileSync(fullPath, "utf8");
  let obj;
  try {
    obj = JSON.parse(content);
  } catch (err) {
    console.error(`[FAIL] JSON parse error in ${rel}: ${err.message}`);
    hasFailure = true;
    continue;
  }
  const declared = obj.integrity_sha256;
  const actual = computeSelfHash(obj);
  if (declared === actual) {
    totalSelfPassed++;
    console.log(`[PASS] ${rel} -> self-hash match: ${declared.slice(0, 16)}...`);
  } else {
    hasFailure = true;
    console.error(`[FAIL] ${rel} SELF-HASH MISMATCH!`);
    console.error(`       Declared: ${declared}`);
    console.error(`       Actual:   ${actual}`);
  }
}

// 2. Recursively verify all declared file references
console.log("\n--- 2. External File References (Raw-Byte SHA-256) ---");
function scanRefs(obj, fileLabel) {
  if (!obj || typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object") {
      if (v.uri && v.integrity_sha256) {
        totalRefsChecked++;
        try {
          const actualByteHash = getFileByteHash(v.uri);
          if (actualByteHash === v.integrity_sha256) {
            totalRefsPassed++;
            console.log(`[PASS] ${fileLabel} [${k}] -> ${v.uri} (${actualByteHash.slice(0, 12)}...)`);
          } else {
            hasFailure = true;
            console.error(`[FAIL] ${fileLabel} [${k}] REF HASH MISMATCH for ${v.uri}!`);
            console.error(`       Declared: ${v.integrity_sha256}`);
            console.error(`       Actual:   ${actualByteHash}`);
          }
        } catch (e) {
          hasFailure = true;
          console.error(`[FAIL] ${fileLabel} [${k}] Error checking ${v.uri}: ${e.message}`);
        }
      }
      scanRefs(v, fileLabel);
    }
  }
}

for (const rel of targetFiles) {
  const fullPath = path.resolve(ROOT, rel);
  if (fs.existsSync(fullPath)) {
    const obj = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    scanRefs(obj, rel);
  }
}

// 3. Verify ACI-0275 Owner Decision Human Gate Primary Record (G1)
console.log("\n--- 3. Primary Owner Gate Record Verification (G1) ---");
const gatePath = path.resolve(
  ROOT,
  ".agents/work-items/human-gates/ACI-0275-owner-modal-drawer-contract-ruling.json"
);
if (!fs.existsSync(gatePath)) {
  hasFailure = true;
  console.error(`[FAIL] G1 Primary Human Gate Record missing at: ${gatePath}`);
} else {
  try {
    const gate = JSON.parse(fs.readFileSync(gatePath, "utf8"));
    if (gate.schema_version !== "1.0.0") {
      hasFailure = true;
      console.error(`[FAIL] G1 schema_version expected 1.0.0, got ${gate.schema_version}`);
    } else if (gate.approval_principal !== "project_owner@ai-clinic-os") {
      hasFailure = true;
      console.error(`[FAIL] G1 approval_principal expected project_owner@ai-clinic-os`);
    } else if (gate.approval_type !== "OWNER_PRODUCT_RULING") {
      hasFailure = true;
      console.error(`[FAIL] G1 approval_type expected OWNER_PRODUCT_RULING`);
    } else if (!gate.owner_instruction_summary.includes("确认采用“右侧滑入式模态抽屉（Modal Drawer）”契约")) {
      hasFailure = true;
      console.error(`[FAIL] G1 owner_instruction_summary does not contain verbatim owner decision`);
    } else {
      console.log(`[PASS] G1 Human Gate Record valid: ${gate.approval_id} (${gate.approved_at})`);
      console.log(`       Decision: ${gate.owner_instruction_summary}`);
    }
  } catch (err) {
    hasFailure = true;
    console.error(`[FAIL] G1 Human Gate JSON invalid: ${err.message}`);
  }
}

console.log("\n=== SUMMARY ===");
console.log(`Root Self-Hashes: ${totalSelfPassed}/${totalSelfChecked} passed`);
console.log(`External File Refs: ${totalRefsPassed}/${totalRefsChecked} passed`);
console.log(`Overall Result: ${hasFailure ? "FAIL" : "PASS"}`);

if (hasFailure) {
  process.exit(1);
} else {
  process.exit(0);
}
