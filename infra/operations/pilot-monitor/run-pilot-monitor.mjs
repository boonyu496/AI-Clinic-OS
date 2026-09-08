import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const POLICY_PATH = path.join(
  ROOT,
  "infra",
  "operations",
  "pilot-monitor",
  "pilot-monitor-policy.json",
);
const PAPER_PATH = path.join(ROOT, "docs", "18-PAPER-CONTINUITY.md");
const MONITOR_DOC_PATH = path.join(ROOT, "docs", "19-PILOT-MONITOR.md");
const EVIDENCE_DIR = path.join(
  ROOT,
  "infra",
  "operations",
  "pilot-monitor",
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
    "Pilot monitor policy must be SYNTHETIC_TEST_ONLY",
  );
  invariant(policy.evidenceGradeCeiling === "TESTED", "Ceiling must be TESTED");
  invariant(policy.d06a === "STOP_UNTIL_D06A", "D-06A must remain stopped");
  invariant(policy.d06b === "NOT_CLOSED", "D-06B must remain open");
  invariant(policy.d07 === "NOT_SIGNED", "D-07 must remain unsigned");
  invariant(
    policy.section131SignOff === "NOT_SIGNED",
    "Section 13.1 sign-off must remain unsigned",
  );
  invariant(policy.pilotStarted === false, "Pilot must not be started");
  invariant(
    policy.autoPostPaperToSystemsOfRecord === false,
    "Paper must not auto-post to systems of record",
  );
  invariant(
    policy.realPlatforms === "NOT_PROVISIONED",
    "Real platforms must stay NOT_PROVISIONED",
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

export function assertDocuments(policy) {
  invariant(existsSync(PAPER_PATH), "Paper continuity document missing");
  invariant(existsSync(MONITOR_DOC_PATH), "Pilot monitor document missing");
  const paper = readFileSync(PAPER_PATH, "utf8");
  const monitor = readFileSync(MONITOR_DOC_PATH, "utf8");
  invariant(
    !REAL_IDENTITY.test(paper) && !REAL_IDENTITY.test(monitor),
    "REAL_IDENTITY_IN_DOCUMENT",
  );
  for (const form of policy.paperForms) {
    invariant(paper.includes(form), `Paper document missing ${form}`);
  }
  for (const signal of policy.monitorSignals) {
    invariant(monitor.includes(signal), `Monitor document missing ${signal}`);
  }
  invariant(
    paper.includes("不得静默覆盖"),
    "Paper restore must forbid silent overwrite",
  );
  invariant(
    paper.includes("STOP_NO_WRITE"),
    "Paper process must keep STOP_NO_WRITE",
  );
  invariant(
    monitor.includes("CONTROLLED_PILOT_READY"),
    "Monitor must name the withheld grade",
  );
  invariant(
    monitor.includes("试点启动签字"),
    "Monitor must keep the section 13.1 human gate visible",
  );
}

export function evaluateSection131(policy) {
  return policy.section131Checklist.map((item) => ({
    id: item,
    status: policy.blockedUntilSigned.includes(item)
      ? "BLOCKED"
      : "SYNTHETIC_ONLY",
    safeDefault: "STOP_NO_WRITE",
  }));
}

export function startPilot(
  policy,
  { section131Signed = false, d07Signed = false } = {},
) {
  if (!section131Signed || !d07Signed || policy.pilotStarted) {
    return {
      ok: false,
      errorCode: "PILOT_START_FORBIDDEN",
      safeDefault: "STOP_NO_WRITE",
    };
  }
  return { ok: true };
}

export function ingestMonitorPayload(payload) {
  const blob = JSON.stringify(payload);
  if (
    REAL_IDENTITY.test(blob) ||
    payload?.classification !== "SYNTHETIC_TEST_ONLY"
  ) {
    return {
      ok: false,
      errorCode: "REAL_IDENTITY_OR_UNCLASSIFIED_PAYLOAD",
      safeDefault: "STOP_NO_WRITE",
    };
  }
  return { ok: true };
}

export function postPaperRecord({ authorizedReconciler = false } = {}) {
  if (!authorizedReconciler) {
    return {
      ok: false,
      errorCode: "PAPER_AUTO_POST_FORBIDDEN",
      safeDefault: "STOP_NO_WRITE",
    };
  }
  return { ok: true, posted: false, requiresHumanReconcile: true };
}

export function runPaperOutageDrill() {
  const correlationId = randomUUID();
  const events = [
    { action: "SYSTEM_UNWRITABLE", result: "SWITCH_TO_PAPER" },
    { action: "PAPER-VISIT", result: "RECORDED_ON_PAPER" },
    { action: "PAPER-RX", result: "RECORDED_ON_PAPER" },
    { action: "PAPER-CHARGE", result: "RECORDED_ON_PAPER" },
    { action: "PAPER-DISPENSE", result: "RECORDED_ON_PAPER" },
    { action: "RESTORE", result: "READ_ONLY_UNTIL_RECONCILE" },
  ];
  const autoPost = postPaperRecord({ authorizedReconciler: false });
  invariant(autoPost.errorCode === "PAPER_AUTO_POST_FORBIDDEN");
  const human = postPaperRecord({ authorizedReconciler: true });
  invariant(human.requiresHumanReconcile === true && human.posted === false);
  return {
    ok: true,
    correlationId,
    events,
    restoreMode: "READ_ONLY_UNTIL_RECONCILE",
  };
}

export function renderBoard(policy) {
  const section131 = evaluateSection131(policy);
  const blockedCount = section131.filter(
    (row) => row.status === "BLOCKED",
  ).length;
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
    p0Incidents: 0,
    pilotStarted: false,
    d06a: policy.d06a,
    d06b: policy.d06b,
    d07: policy.d07,
    section131SignOff: policy.section131SignOff,
    section131BlockedCount: blockedCount,
    signals: policy.monitorSignals.map((id) => ({
      id,
      state:
        id === "MON-STOP-WRITE"
          ? "LATCHED"
          : id === "MON-P0-INCIDENTS"
            ? "ZERO"
            : id === "MON-GATE-131" ||
                id === "MON-D07" ||
                id === "MON-D06A" ||
                id === "MON-D06B"
              ? "BLOCKED"
              : "SYNTHETIC_OK",
    })),
  };
}

export function runSelfTest(policy = loadPolicy()) {
  assertPolicyInvariants(policy);
  assertCoverageFiles(policy);
  assertDocuments(policy);
  const start = startPilot(policy);
  invariant(start.errorCode === "PILOT_START_FORBIDDEN");
  const phi = ingestMonitorPayload({
    classification: "SYNTHETIC_TEST_ONLY",
    nationalId: "110101199001011234",
  });
  invariant(phi.errorCode === "REAL_IDENTITY_OR_UNCLASSIFIED_PAYLOAD");
  const unclassified = ingestMonitorPayload({
    note: "SYNTHETIC_TEST_ONLY Patient A",
  });
  invariant(unclassified.errorCode === "REAL_IDENTITY_OR_UNCLASSIFIED_PAYLOAD");
  const allowed = ingestMonitorPayload({
    classification: "SYNTHETIC_TEST_ONLY",
    patientId: "syn-patient-001",
  });
  invariant(allowed.ok === true);
  const paper = runPaperOutageDrill();
  const board = renderBoard(policy);
  invariant(board.section131BlockedCount === policy.blockedUntilSigned.length);
  invariant(board.stopWrite === true);
  invariant(board.pilotStarted === false);
  return {
    ok: true,
    evidenceGrade: "TESTED",
    classification: "SYNTHETIC_TEST_ONLY",
    correlationId: paper.correlationId,
    paperForms: policy.paperForms.length,
    monitorSignals: policy.monitorSignals.length,
    section131BlockedCount: board.section131BlockedCount,
    notClaimed: board.withheldGrades,
  };
}

function writeEvidence(report) {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = path.join(
    EVIDENCE_DIR,
    "ACI-0137-paper-continuity-pilot-monitor.json",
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

if (process.argv[1]?.endsWith("run-pilot-monitor.mjs")) {
  main();
}
