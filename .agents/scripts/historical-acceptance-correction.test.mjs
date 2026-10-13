import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  correctionPath,
  draftPath,
  signaturePath,
  correctionFactsHash,
  validateHistoricalCorrectionFacts,
  validateHistoricalCorrection,
  assertHistoricalCorrectionOwner,
  historicalCorrectionPreflight,
} from "./historical-acceptance-correction.mjs";
const root = process.cwd();
const draft = JSON.parse(fs.readFileSync(draftPath));
test("real independent split and original hashes validate without granting owner authority", () => {
  const proof = validateHistoricalCorrectionFacts(root, draft);
  assert.equal(proof.facts, "CONFIRMED_TWO_RECORDED_SCOPES");
  assert.equal(proof.historical_host_integration_verified, false);
  assert.equal(proof.release_authorized, false);
});
test("real unsigned draft cannot become accepted correction", () => {
  assert.throws(
    () => validateHistoricalCorrection(root, draft),
    /HISTORICAL_OWNER_CORRECTION_REQUIRED/,
  );
});
test("actual CI runs the historical contract and retains real entry preflight", () => {
  const workflow = fs.readFileSync(
    ".github/workflows/immutable-release.yml",
    "utf8",
  );
  assert.ok(
    workflow.includes(
      "node --test .agents/scripts/historical-acceptance-correction.test.mjs",
    ),
  );
  assert.ok(
    workflow.includes(
      "node .agents/scripts/formal-release-entry.mjs --preflight",
    ),
  );
  assert.ok(
    workflow.includes(
      "node .agents/scripts/accepted-scope-successor-check.mjs",
    ),
  );
});
for (const [name, mutate, error] of [
  [
    "one actor used for both scopes",
    (r) => {
      r.layers[1].implementation_principal = "antigravity@host";
    },
    /RECORDED_LAYERS/,
  ],
  [
    "R4 candidate drift",
    (r) => {
      r.layers[1].candidate_sha = "1".repeat(40);
    },
    /RECORDED_LAYERS/,
  ],
  [
    "original raw digest substituted",
    (r) => {
      r.original_acceptance_ref.integrity_sha256 = "0".repeat(64);
    },
    /ORIGINAL_REFERENCE/,
  ],
  [
    "supplemental canonical digest changed",
    (r) => {
      r.canonical_digests.original_ap030501 = "0".repeat(64);
    },
    /CANONICAL_SUPPLEMENT/,
  ],
  [
    "clinical activation enabled",
    (r) => {
      r.clinical_activation_authorized = true;
    },
    /NO_AUTHORITY_EXPANSION/,
  ],
  [
    "old host NOT_RUN relabeled integration PASS",
    (r) => {
      r.historical_host_integration_verified = true;
    },
    /NO_AUTHORITY_EXPANSION/,
  ],
  [
    "old failures discarded",
    (r) => {
      r.original_failures_preserved = false;
    },
    /NO_AUTHORITY_EXPANSION/,
  ],
  [
    "unknown skip switch",
    (r) => {
      r.skipLegacyEvidence = true;
    },
    /CORRECTION_SHAPE/,
  ],
])
  test("correction facts reject " + name, () => {
    const value = structuredClone(draft);
    mutate(value);
    value.integrity_sha256 = canonicalHash(value);
    assert.throws(() => validateHistoricalCorrectionFacts(root, value), error);
  });

// Synthetic owner declarations are confined to memory/temporary roots. They
// test the binding contract only and never constitute real approval records.
function syntheticDeclaration() {
  const receipt = structuredClone(draft);
  receipt.acceptance_granted = true;
  receipt.owner_signed_at = "2026-10-13T00:00:00Z";
  const authorization = {
    schema_version: "1.0.0",
    principal: "project_owner@ai-clinic-os",
    recording_clerk: "codex@host",
    source_kind: "DIRECT_HUMAN_CHAT_INSTRUCTION",
    decision: "APPROVE_HISTORICAL_RECORD_CORRECTION",
    receipt_id: receipt.receipt_id,
    decided_at: receipt.owner_signed_at,
    correction_facts_sha256: correctionFactsHash(receipt),
    user_text: "SYNTHETIC_CONTRACT_TEST_ONLY_NOT_AN_OWNER_DECISION",
  };
  authorization.integrity_sha256 = canonicalHash(authorization);
  receipt.owner_signature_ref = {
    uri: "repo://" + signaturePath,
    integrity_sha256: "0".repeat(64),
  };
  receipt.integrity_sha256 = canonicalHash(receipt);
  return { receipt, authorization };
}
test("synthetic owner fact binding accepts the exact declared split only", () => {
  const { receipt, authorization } = syntheticDeclaration();
  assert.doesNotThrow(() =>
    assertHistoricalCorrectionOwner(receipt, authorization),
  );
  receipt.layers[1].implementation_principal = "antigravity@host";
  assert.throws(
    () => assertHistoricalCorrectionOwner(receipt, authorization),
    /FACT_BINDING/,
  );
  const missingZone = syntheticDeclaration();
  missingZone.receipt.owner_signed_at = "2026-10-13T00:00:00";
  assert.throws(
    () =>
      assertHistoricalCorrectionOwner(
        missingZone.receipt,
        missingZone.authorization,
      ),
    /OWNER_CORRECTION_REQUIRED/,
  );
});
test("another acceptance file cannot substitute for owner-specific correction", () => {
  const { receipt, authorization } = syntheticDeclaration();
  receipt.owner_signature_ref.uri =
    "repo://.agents/work-items/approvals/ACI-0386-owner-final-acceptance.json";
  assert.throws(
    () => assertHistoricalCorrectionOwner(receipt, authorization),
    /OWNER_CORRECTION_REQUIRED/,
  );
});
test("recording clerk cannot impersonate owner", () => {
  const { receipt, authorization } = syntheticDeclaration();
  authorization.principal = "codex@host";
  authorization.integrity_sha256 = canonicalHash(authorization);
  assert.throws(
    () => assertHistoricalCorrectionOwner(receipt, authorization),
    /FACT_BINDING/,
  );
});
function sandbox(run) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "aci0387-contract-"));
  try {
    const gitdir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(gitdir.status, 0);
    fs.writeFileSync(
      path.join(temp, ".git"),
      "gitdir: " + gitdir.stdout.trim() + "\n",
    );
    for (const value of Object.values(draft))
      if (value?.uri?.startsWith("repo://")) {
        const name = value.uri.slice(7),
          dest = path.join(temp, name);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(root, name), dest);
      }
    return run(temp);
  } finally {
    assert.equal(path.dirname(path.resolve(temp)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temp).startsWith("aci0387-contract-"));
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
test("missing actual receipt preserves both historical owner blockers", () =>
  sandbox((temp) => {
    const proof = historicalCorrectionPreflight(temp);
    assert.deepEqual(proof.blockers, [
      "HISTORICAL_IMPLEMENTATION_PRINCIPAL_DISPUTED",
      "HISTORICAL_OWNER_CORRECTIVE_SIGNATURE_REQUIRED",
    ]);
    assert.equal(proof.release_authorized, false);
  }));
test("unsigned receipt file presence does not satisfy the gate", () =>
  sandbox((temp) => {
    const file = path.join(temp, correctionPath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(draft));
    assert.throws(
      () => historicalCorrectionPreflight(temp),
      /OWNER_CORRECTION_REQUIRED/,
    );
  }));
test("synthetic signed binding still withholds this successor acceptance and release", () => {
  sandbox((temp) => {
    const { receipt, authorization } = syntheticDeclaration();
    const bytes = Buffer.from(JSON.stringify(authorization) + "\n");
    const sigFile = path.join(temp, signaturePath);
    fs.mkdirSync(path.dirname(sigFile), { recursive: true });
    fs.writeFileSync(sigFile, bytes);
    receipt.owner_signature_ref.integrity_sha256 = createHash("sha256")
      .update(bytes)
      .digest("hex");
    receipt.integrity_sha256 = canonicalHash(receipt);
    const file = path.join(temp, correctionPath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(receipt));
    const proof = historicalCorrectionPreflight(temp);
    assert.equal(proof.status, "OWNER_CORRECTED_TWO_RECORDED_SCOPES");
    assert.deepEqual(proof.blockers, [
      "HISTORICAL_CORRECTION_ENTRY_SUCCESSOR_ACCEPTANCE_REQUIRED",
    ]);
    assert.equal(proof.historical_host_integration_verified, false);
    assert.equal(proof.release_authorized, false);
    fs.appendFileSync(sigFile, " ");
    assert.throws(
      () => historicalCorrectionPreflight(temp),
      /REFERENCE_BYTES_CHANGED/,
    );
  });
});
