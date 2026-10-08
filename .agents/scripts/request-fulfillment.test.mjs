import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  validateLedger,
  verifyChangedPaths,
  canonicalHash,
} from "./request-fulfillment.mjs";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const schema = JSON.parse(
  fs.readFileSync(
    path.join(root, ".agents/schemas/request-fulfillment-ledger.schema.json"),
  ),
);
const source = JSON.parse(
  fs.readFileSync(
    path.join(root, "docs/governance/REQUEST-FULFILLMENT-LEDGER.json"),
  ),
);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-request-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function put(file, value, selfHash = false) {
    if (selfHash) value.integrity_sha256 = canonicalHash(value);
    const bytes = typeof value === "string" ? value : JSON.stringify(value);
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), bytes);
    return { uri: "repo://" + file, integrity_sha256: digest(bytes) };
  }
  const ledger = structuredClone(source);
  const r = ledger.requirements[0];
  ledger.requirements = [r];
  r.implementation_status = "NOT_STARTED";
  r.implementation_evidence_ref = null;
  r.candidate_sha = null;
  r.validation_ref = null;
  r.acceptance_ref = null;
  r.depends_on = [];
  r.scope_ids = ["S1"];
  r.finding_ids = ["F1"];
  const plan = {
    tasks: [{ id: "W00", depends_on: [] }],
    original_scope_crosswalk: [
      { scope_id: "S1", required: true, task_ids: ["W00"] },
    ],
    findings: [{ id: "F1", task_ids: ["W00"] }],
    release_batches: [{ id: "B0", requires: ["W00"] }],
  };
  ledger.plan_ref = put("plan.json", plan);
  ledger.source_request_ref = put(
    "owner.md",
    "Direct user instruction: execute W00 after reviewing plan.",
  );
  r.source_ref = ledger.source_request_ref;
  r.execution_authorization_ref = ledger.source_request_ref;
  r.allowed_change_paths = ["apps/doctor-web/src/NewButton.tsx"];
  const wi = {
    schema_version: "2.1.0",
    work_item_id: "ACI-0314",
    implementation_principal: "codex@host",
    validation_principal: "copilot@host",
    approval_principal: "project_owner@ai-clinic-os",
    allowed_paths: r.allowed_change_paths,
    scope: { scope_type: "PROJECT", tenant_id: "GLOBAL", clinic_id: "GLOBAL" },
  };
  put(".agents/work-items/ACI-0314.json", wi, true);
  const options = { root: dir, schema };
  const check = () => validateLedger(ledger, options);
  function accept() {
    r.candidate_sha = "a".repeat(40);
    r.implementation_evidence_ref = put("test.json", {
      result: "PASS",
      requirement_id: r.requirement_id,
      work_item_id: "ACI-0314",
      implementation_principal: "codex@host",
      commands: ["synthetic test fixture"],
      artifacts: [put(r.allowed_change_paths[0], "synthetic artifact")],
    });
    const vr = {
      schema_version: "2.1.0",
      report_id: "VR-031401",
      work_item_id: "ACI-0314",
      scope: wi.scope,
      implementation_principal: "codex@host",
      validation_principal: "copilot@host",
      approval_principal: "project_owner@ai-clinic-os",
      commit_or_tree_ref: r.candidate_sha,
      conclusion: "PASS",
      results: [{ status: "PASS", evidence_ref: ledger.source_request_ref }],
      evidence: [ledger.source_request_ref],
    };
    r.validation_ref = put("vr.json", vr, true);
    const ap = {
      work_item_id: "ACI-0314",
      acceptance_type: "OWNER_FINAL_ACCEPTANCE",
      acceptance_principal: "project_owner@ai-clinic-os",
      implementation_principal: "codex@host",
      validation_principal: "copilot@host",
      acceptance_granted: true,
      final_owner_decision: "ACCEPTED",
      authorization_source_ref: ledger.source_request_ref,
      accepted_candidate: {
        commit_sha: r.candidate_sha,
        validation_report: vr.report_id,
      },
      accepted_validation_chain: [r.validation_ref],
    };
    r.acceptance_ref = put("ap.json", ap, true);
    r.implementation_status = "OWNER_ACCEPTED";
    r.production_status = "RELEASE_PENDING";
    r.blocked_reason = "Pending release in B0; no production evidence.";
    return { vr, ap };
  }
  return { dir, ledger, r, options, put, check, accept, wi };
}

test("registered open requirement and complete plan mappings pass", (t) => {
  const f = fixture(t);
  assert.deepEqual(f.check(), []);
});
test("unregistered changed button/API is rejected; exact registered path passes", (t) => {
  const f = fixture(t);
  assert.equal(
    verifyChangedPaths(
      f.ledger,
      ["services/integration/src/routes/new-api.ts"],
      f.options,
    ).length,
    1,
  );
  assert.deepEqual(
    verifyChangedPaths(f.ledger, f.r.allowed_change_paths, f.options),
    [],
  );
});
test("no release target or batch is rejected by the actual schema/checker", (t) => {
  const f = fixture(t);
  f.r.target_environment = "";
  f.r.release_batch_id = "";
  assert.match(f.check().join("\n"), /target_environment|release_batch_id/);
});
test("fake completion without evidence cannot pass", (t) => {
  const f = fixture(t);
  f.r.implementation_status = "OWNER_ACCEPTED";
  f.r.lifecycle = "CLOSED";
  assert.match(f.check().join("\n"), /evidence|validation|acceptance|CLOSED/);
});
test("unapproved scope exclusion cannot pass", (t) => {
  const f = fixture(t);
  f.r.scope_status = "EXCLUDED";
  assert.match(f.check().join("\n"), /scope/);
});
test("accepted but not released remains open and cannot be closed", (t) => {
  const f = fixture(t);
  f.r.delivery_kind = "BUSINESS";
  f.r.target_environment = "https://clinic.boonai.cn/";
  f.r.components = ["web"];
  f.accept();
  assert.deepEqual(f.check(), []);
  f.r.lifecycle = "CLOSED";
  assert.match(f.check().join("\n"), /CLOSED/);
});
test("tampering same named PASS bytes is rejected", (t) => {
  const f = fixture(t);
  f.accept();
  fs.appendFileSync(path.join(f.dir, "vr.json"), " ");
  assert.match(f.check().join("\n"), /hash/);
});
test("invented self hash rejected even if raw reference was recomputed", (t) => {
  const f = fixture(t);
  const { vr } = f.accept();
  vr.integrity_sha256 = "0".repeat(64);
  f.r.validation_ref = f.put("vr.json", vr);
  assert.match(f.check().join("\n"), /self.hash/);
});
test("self review and wrong candidate/scope/approval chain rejected", (t) => {
  const f = fixture(t);
  const { vr, ap } = f.accept();
  vr.validation_principal = vr.implementation_principal;
  vr.commit_or_tree_ref = "b".repeat(40);
  vr.scope.clinic_id = "cli_wrong";
  f.r.validation_ref = f.put("vr.json", vr, true);
  ap.accepted_candidate.commit_sha = "c".repeat(40);
  f.r.acceptance_ref = f.put("ap.json", ap, true);
  assert.match(f.check().join("\n"), /separation|candidate|scope|chain/);
});
test("nested evidence byte corruption rejected", (t) => {
  const f = fixture(t);
  f.accept();
  fs.appendFileSync(path.join(f.dir, "owner.md"), "tampered");
  assert.match(f.check().join("\n"), /hash/);
});
test("production claims fail closed pending W02 runtime verifier", (t) => {
  const f = fixture(t);
  f.accept();
  f.r.production_status = "PRODUCTION_VERIFIED";
  f.r.release_receipt_ref = f.ledger.source_request_ref;
  assert.match(f.check().join("\n"), /W02/);
});
test("unknown state, extra property and fake document downgrade rejected", (t) => {
  const f = fixture(t);
  f.r.production_status = "DONE";
  f.r.delivery_kind = "DOCUMENT";
  f.r.unknown = true;
  assert.match(f.check().join("\n"), /enum|unknown|delivery_kind/);
});
test("dependency cycle and missing mapping rejected", (t) => {
  const f = fixture(t);
  f.r.depends_on = [f.r.requirement_id];
  f.r.scope_ids = [];
  f.r.finding_ids = [];
  assert.match(f.check().join("\n"), /cycle|scope|finding/);
});
test("scope drop and erased requirement compared to base cannot pass", (t) => {
  const f = fixture(t);
  const previous = structuredClone(f.ledger);
  f.ledger.requirements = [];
  assert.match(
    validateLedger(f.ledger, { ...f.options, previous }).join("\n"),
    /removed|requirements/,
  );
});
test("accepted status cannot be silently reset after acceptance", (t) => {
  const f = fixture(t);
  f.accept();
  const previous = structuredClone(f.ledger);
  f.r.implementation_status = "NOT_STARTED";
  assert.match(
    validateLedger(f.ledger, { ...f.options, previous }).join("\n"),
    /accepted status/,
  );
});
test("a fabricated PASS receipt with only a source document is rejected", (t) => {
  const f = fixture(t);
  f.r.implementation_status = "TESTED";
  f.r.implementation_evidence_ref = f.put("fake.json", {
    result: "PASS",
    artifacts: [f.ledger.source_request_ref],
  });
  assert.match(f.check().join("\n"), /implementation evidence/);
});
test("implementation artifact bytes cannot drift after local testing", (t) => {
  const f = fixture(t);
  f.accept();
  fs.appendFileSync(path.join(f.dir, f.r.allowed_change_paths[0]), "drift");
  assert.match(f.check().join("\n"), /implementation artifacts.*hash/);
});
test("path traversal and repo escape rejected without reading outside", (t) => {
  const f = fixture(t);
  f.r.source_ref.uri = "repo://../outside.json";
  assert.match(f.check().join("\n"), /path|escape/);
});
test("no execution authority, unknown components or unclaimed WorkItem cannot cover code", (t) => {
  const f = fixture(t);
  f.r.execution_authorization_ref = null;
  assert.ok(
    verifyChangedPaths(f.ledger, f.r.allowed_change_paths, f.options).length,
  );
  f.r.work_item_ids = [];
  assert.ok(
    verifyChangedPaths(f.ledger, f.r.allowed_change_paths, f.options).length,
  );
});
test("new approved requirement can be appended without editing the frozen original plan", (t) => {
  const f = fixture(t);
  const added = structuredClone(f.r);
  added.requirement_id = "REQ-NEW-FEATURE";
  added.task_ids = ["W25"];
  added.scope_ids = [];
  added.finding_ids = [];
  added.work_item_ids = [];
  added.allowed_change_paths = [];
  added.release_batch_id = "B8";
  added.delivery_kind = "BUSINESS";
  added.target_environment = "https://clinic.boonai.cn/";
  f.ledger.requirements.push(added);
  assert.match(f.check().join("\n"), /new task scope/);
  added.scope_decision_ref = f.put(
    "new-decision.json",
    {
      decision_type: "REQUIREMENT_SCOPE",
      requirement_id: added.requirement_id,
      scope_status: "REQUIRED",
      decision_principal: "project_owner@ai-clinic-os",
      authorization_source_ref: f.ledger.source_request_ref,
      release_batch_id: "B8",
      target_environment: added.target_environment,
    },
    true,
  );
  assert.deepEqual(f.check(), []);
});
test("new requirement decision cannot change its approved release target", (t) => {
  const f = fixture(t);
  f.r.task_ids.push("W25");
  f.r.scope_decision_ref = f.put(
    "new-decision.json",
    {
      decision_type: "REQUIREMENT_SCOPE",
      requirement_id: f.r.requirement_id,
      scope_status: "REQUIRED",
      decision_principal: "project_owner@ai-clinic-os",
      authorization_source_ref: f.ledger.source_request_ref,
      release_batch_id: "WRONG",
      target_environment: f.r.target_environment,
    },
    true,
  );
  assert.match(f.check().join("\n"), /release target/);
});
test("real git CLI refuses an unregistered new button commit", (t) => {
  const f = fixture(t);
  f.put(".agents/schemas/request-fulfillment-ledger.schema.json", schema);
  f.put("docs/governance/REQUEST-FULFILLMENT-LEDGER.json", f.ledger);
  const git = (args) =>
    execFileSync("git", args, { cwd: f.dir, encoding: "utf8" });
  git(["init", "-q"]);
  git(["config", "user.email", "synthetic@example.invalid"]);
  git(["config", "user.name", "Synthetic Gate Test"]);
  git(["add", "."]);
  git(["commit", "-qm", "synthetic registered baseline"]);
  const base = git(["rev-parse", "HEAD"]).trim();
  f.put(
    "apps/doctor-web/src/Unregistered.tsx",
    "export const Unregistered = () => null;\n",
  );
  git(["add", "."]);
  git(["commit", "-qm", "unregistered button"]);
  const result = spawnSync(
    process.execPath,
    [
      path.join(root, ".agents/scripts/check-request-fulfillment.mjs"),
      "--base",
      base,
    ],
    { cwd: f.dir, encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unregistered.*Unregistered/);
});
test("actual CLI with git base refuses all four contract-negative classes", (t) => {
  const f = fixture(t);
  f.put(".agents/schemas/request-fulfillment-ledger.schema.json", schema);
  f.put("docs/governance/REQUEST-FULFILLMENT-LEDGER.json", f.ledger);
  const git = (args) =>
    execFileSync("git", args, { cwd: f.dir, encoding: "utf8" });
  git(["init", "-q"]);
  git(["config", "user.email", "synthetic@example.invalid"]);
  git(["config", "user.name", "Synthetic Gate Test"]);
  git(["add", "."]);
  git(["commit", "-qm", "synthetic baseline"]);
  const base = git(["rev-parse", "HEAD"]).trim();
  const invoke = () =>
    spawnSync(
      process.execPath,
      [
        path.join(root, ".agents/scripts/check-request-fulfillment.mjs"),
        "--base",
        base,
      ],
      { cwd: f.dir, encoding: "utf8" },
    );
  f.put(f.r.allowed_change_paths[0], "registered button");
  git(["add", "."]);
  git(["commit", "-qm", "registered change"]);
  assert.equal(invoke().status, 0);
  const original = structuredClone(f.ledger);
  for (const mutate of [
    (ledger) => {
      ledger.requirements[0].allowed_change_paths = [];
    },
    (ledger) => {
      ledger.requirements[0].release_batch_id = "";
    },
    (ledger) => {
      ledger.requirements[0].implementation_status = "OWNER_ACCEPTED";
      ledger.requirements[0].lifecycle = "CLOSED";
    },
    (ledger) => {
      ledger.requirements[0].scope_status = "EXCLUDED";
    },
  ]) {
    const changed = structuredClone(original);
    mutate(changed);
    f.put("docs/governance/REQUEST-FULFILLMENT-LEDGER.json", changed);
    assert.equal(invoke().status, 1);
  }
});
test("CI and root verification invoke the same gate, with full checkout and explicit base", () => {
  const workflow = fs.readFileSync(
    path.join(root, ".github/workflows/agent-governance.yml"),
    "utf8",
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json")));
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(
    workflow,
    /github\.event\.pull_request\.base\.sha \|\| github\.event\.before/,
  );
  assert.match(
    workflow,
    /pnpm validate:request-fulfillment --base "\$REQUIREMENT_BASE_SHA"/,
  );
  assert.match(pkg.scripts.verify, /validate:request-fulfillment/);
  assert.match(pkg.scripts.verify, /test:request-fulfillment/);
});
test("CLI fails closed for missing or invalid diff source", (t) => {
  const f = fixture(t);
  f.put(".agents/schemas/request-fulfillment-ledger.schema.json", schema);
  f.put("docs/governance/REQUEST-FULFILLMENT-LEDGER.json", f.ledger);
  for (const args of [["--base", "bogus"], ["--base"], ["--unknown"]]) {
    const result = spawnSync(
      process.execPath,
      [
        path.join(root, ".agents/scripts/check-request-fulfillment.mjs"),
        ...args,
      ],
      { cwd: f.dir, encoding: "utf8" },
    );
    assert.equal(result.status, 1);
  }
});
