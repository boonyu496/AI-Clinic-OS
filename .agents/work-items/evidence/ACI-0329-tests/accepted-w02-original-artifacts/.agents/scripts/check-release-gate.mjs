import fs from "node:fs";
import {
  acceptedScope,
  git,
  requireGate,
  sha256,
  readRef,
} from "./release-gate.mjs";
try {
  const root = process.cwd();
  const source = git(root, "rev-parse", "HEAD").toString().trim();
  const scope = acceptedScope(root, source);
  const w00 = JSON.parse(
    fs.readFileSync(
      ".agents/work-items/evidence/ACI-0314-accepted-freeze.json",
    ),
  );
  const w01 = JSON.parse(
    fs.readFileSync(
      ".agents/work-items/evidence/ACI-0315-accepted-freeze.json",
    ),
  );
  for (const freeze of [w00, w01]) {
    requireGate(
      git(root, "rev-parse", freeze.tag + "^{commit}")
        .toString()
        .trim() === freeze.candidate_sha,
      "FROZEN_TAG_CHANGED",
    );
    readRef(root, freeze.owner_acceptance_ref, true);
  }
  for (const p of [
    ".agents/scripts/request-fulfillment.mjs",
    ".agents/scripts/check-request-fulfillment.mjs",
    ".agents/scripts/request-fulfillment.test.mjs",
    ".agents/schemas/request-fulfillment-ledger.schema.json",
  ]) {
    requireGate(
      sha256(git(root, "show", source + ":" + p)) ===
        sha256(git(root, "show", w00.candidate_sha + ":" + p)),
      "UNAPPROVED_W00_SUCCESSOR",
    );
  }
  requireGate(
    fs
      .readFileSync(
        "infra/docker/production/release-production-images.md",
        "utf8",
      )
      .includes("infra/operations/release/release-production.mjs"),
    "RELEASE_ENTRY_NOT_WIRED",
  );
  const workflow = fs.readFileSync(
    ".github/workflows/immutable-release.yml",
    "utf8",
  );
  requireGate(
    workflow.includes("node --test .agents/scripts/release-gate.test.mjs") &&
      workflow.includes("node .agents/scripts/check-release-gate.mjs"),
    "CI_RELEASE_GATE_NOT_WIRED",
  );
  requireGate(
    fs
      .readFileSync(".github/workflows/agent-governance.yml", "utf8")
      .includes("run: pnpm verify"),
    "EXISTING_CI_ENTRY_REMOVED",
  );
  console.log(
    "RELEASE_GATE=PASS accepted_items=" +
      scope.required_items.length +
      " evidence=LOCAL_SOURCE_ONLY no_deploy=true",
  );
} catch (error) {
  console.error("RELEASE_GATE=FAIL " + error.message);
  process.exitCode = 1;
}
