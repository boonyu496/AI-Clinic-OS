import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const POLICY_PATH = path.join(
  ROOT,
  "infra",
  "operations",
  "go-live-decision",
  "go-live-decision-policy.json",
);
const DOC_PATH = path.join(ROOT, "docs", "20-GO-LIVE-ROLLBACK.md");
const EVIDENCE_DIR = path.join(
  ROOT,
  "infra",
  "operations",
  "go-live-decision",
  "evidence",
);
const REAL_IDENTITY = /\b(?:\d{17}[\dXx]|1[3-9]\d{9})\b/;

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function loadPolicy(policyPath = POLICY_PATH) {
  return JSON.parse(readFileSync(policyPath, "utf8"));
}

export function assertPolicyInvariants(policy) {
  invariant(
    policy.classification === "SYNTHETIC_TEST_ONLY",
    "Go-live policy must be SYNTHETIC_TEST_ONLY",
  );
  invariant(policy.evidenceGradeCeiling === "TESTED", "Ceiling must be TESTED");
  invariant(policy.d06a === "STOP_UNTIL_D06A", "D-06A must remain stopped");
  invariant(policy.d06b === "NOT_CLOSED", "D-06B must remain open");
  invariant(policy.d07 === "NOT_SIGNED", "D-07 must remain unsigned");
  invariant(
    policy.section131SignOff === "NOT_SIGNED",
    "Section 13.1 sign-off must remain unsigned",
  );
  invariant(
    policy.section132SignOff === "NOT_SIGNED",
    "Section 13.2 sign-off must remain unsigned",
  );
  invariant(
    policy.goLiveAuthorized === false,
    "Go-live must stay unauthorized",
  );
  invariant(
    policy.productionReady === false,
    "PRODUCTION-READY must stay false",
  );
  invariant(
    policy.controlledPilotReady === false,
    "CONTROLLED_PILOT_READY must stay false",
  );
  invariant(policy.autoDeploy === false, "Auto-deploy must stay disabled");
  invariant(
    policy.requiredSignatories.length === 3,
    "Exactly three human signatories are required",
  );
}

export function assertCoverageFiles(policy, root = ROOT) {
  for (const rel of policy.coverageFiles) {
    invariant(
      existsSync(path.join(root, rel)),
      `Coverage file missing: ${rel}`,
    );
  }
}

export function assertDocument(policy) {
  invariant(existsSync(DOC_PATH), "Go-live decision document missing");
  const doc = readFileSync(DOC_PATH, "utf8");
  invariant(!REAL_IDENTITY.test(doc), "REAL_IDENTITY_IN_DOCUMENT");
  for (const id of policy.goLiveCriteria) {
    invariant(doc.includes(id), `Go-live document missing ${id}`);
  }
  for (const id of policy.rollbackActions) {
    invariant(doc.includes(id), `Go-live document missing ${id}`);
  }
  invariant(
    doc.includes("STOP_NO_WRITE"),
    "Decision pack must keep STOP_NO_WRITE",
  );
  invariant(
    doc.includes("PRODUCTION-READY"),
    "Decision pack must name the withheld production grade",
  );
  invariant(
    doc.includes("正式上线签字") || doc.includes("共同签字"),
    "Human sign-off must stay visible",
  );
}

export function evaluateGoLiveCriteria(policy) {
  return policy.goLiveCriteria.map((id) => ({
    id,
    status:
      id === "GL-P0-RESTART"
        ? "RULE_ACTIVE"
        : policy.blockedUntilSigned.includes(id)
          ? "BLOCKED"
          : "SYNTHETIC_ONLY",
    safeDefault: "STOP_NO_WRITE",
  }));
}

export function startGoLive(
  policy,
  {
    section132Signed = false,
    clinicSigned = false,
    clinicalSigned = false,
    techSigned = false,
    observationComplete = false,
    p0Closed = false,
    trainingComplete = false,
  } = {},
) {
  if (
    !policy.goLiveAuthorized ||
    !section132Signed ||
    !clinicSigned ||
    !clinicalSigned ||
    !techSigned ||
    !observationComplete ||
    !p0Closed ||
    !trainingComplete
  ) {
    return {
      ok: false,
      errorCode: "GO_LIVE_FORBIDDEN",
      safeDefault: "STOP_NO_WRITE",
    };
  }
  return { ok: true };
}

export function claimProductionReady(
  policy,
  { section132Signed = false } = {},
) {
  if (!section132Signed || !policy.productionReady) {
    return {
      ok: false,
      errorCode: "PRODUCTION_READY_FORBIDDEN",
      safeDefault: "STOP_NO_WRITE",
    };
  }
  return { ok: true };
}

export function runRollbackDrill() {
  const correlationId = randomUUID();
  const events = policySafeRollbackEvents();
  invariant(events.every((row) => row.result !== "AUTO_DEPLOYED"));
  return {
    ok: true,
    correlationId,
    events,
    restoreMode: "READ_ONLY_UNTIL_RECONCILE",
  };
}

function policySafeRollbackEvents() {
  return [
    { action: "RB-STOP-WRITE", result: "LATCHED" },
    { action: "RB-PAPER", result: "SWITCH_TO_PAPER" },
    { action: "RB-READ-ONLY", result: "READ_ONLY_UNTIL_RECONCILE" },
    { action: "RB-NO-SILENT-OVERWRITE", result: "OVERWRITE_FORBIDDEN" },
    { action: "RB-NO-AUTO-DEPLOY", result: "DEPLOY_FORBIDDEN" },
  ];
}

export function renderDecisionBoard(policy) {
  const criteria = evaluateGoLiveCriteria(policy);
  return {
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    withheldGrades: [
      "CONTROLLED_PILOT_READY",
      "INTEGRATION-VERIFIED",
      "E2E-VERIFIED",
      "PRODUCTION-READY",
    ],
    stopWrite: true,
    goLiveAuthorized: false,
    productionReady: false,
    section132SignOff: policy.section132SignOff,
    blockedCount: criteria.filter((row) => row.status === "BLOCKED").length,
    criteria,
    rollbackActions: policy.rollbackActions,
  };
}

export function runSelfTest(policy = loadPolicy()) {
  assertPolicyInvariants(policy);
  assertCoverageFiles(policy);
  assertDocument(policy);
  const start = startGoLive(policy);
  invariant(start.errorCode === "GO_LIVE_FORBIDDEN");
  const ready = claimProductionReady(policy);
  invariant(ready.errorCode === "PRODUCTION_READY_FORBIDDEN");
  const stillBlocked = startGoLive(policy, {
    section132Signed: true,
    clinicSigned: true,
    clinicalSigned: true,
    techSigned: true,
    observationComplete: true,
    p0Closed: true,
    trainingComplete: true,
  });
  invariant(
    stillBlocked.errorCode === "GO_LIVE_FORBIDDEN",
    "Policy goLiveAuthorized=false must keep production closed even if a caller claims signatures",
  );
  const rollback = runRollbackDrill();
  const board = renderDecisionBoard(policy);
  invariant(board.blockedCount === policy.blockedUntilSigned.length);
  invariant(board.stopWrite === true);
  invariant(board.productionReady === false);
  return {
    ok: true,
    evidenceGrade: "TESTED",
    classification: "SYNTHETIC_TEST_ONLY",
    correlationId: rollback.correlationId,
    goLiveCriteria: policy.goLiveCriteria.length,
    rollbackActions: policy.rollbackActions.length,
    blockedCount: board.blockedCount,
    notClaimed: board.withheldGrades,
  };
}

function writeEvidence(report) {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = path.join(
    EVIDENCE_DIR,
    "ACI-0138-go-live-rollback-decision.json",
  );
  const body = `${JSON.stringify({ ...report, writtenAt: new Date().toISOString() }, null, 2)}\n`;
  writeFileSync(file, body);
  return { file, sha256: sha256(body) };
}

function main(argv = process.argv.slice(2)) {
  const report = runSelfTest();
  if (!argv.includes("--self-test")) {
    report.evidence = writeEvidence(report);
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1]?.endsWith("run-go-live-decision.mjs")) {
  main();
}
