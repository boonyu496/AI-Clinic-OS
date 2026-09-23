import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { validateProductionBomDirectory } from "../../docker/production/validate-production-bom.mjs";
import {
  validatePolicy,
  validatePortPolicy,
  validateReverseProxy,
} from "../../security/validate-deployment-security.mjs";

const DEFAULT_ROOT = process.cwd();

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

export const REQUIRED_PAPER_FORMS = [
  "PAPER-VISIT",
  "PAPER-RX",
  "PAPER-CHARGE",
  "PAPER-DISPENSE",
  "PAPER-RECONCILE",
];

export const REQUIRED_ALERT_EVENTS = [
  "AUDIT_WRITE_FAILED",
  "CLINICAL_WRITE_OUTCOME_UNKNOWN",
  "BILLING_STOCK_SYNC_UNKNOWN",
  "BACKUP_DRILL_FAILED",
  "DISK_OR_CERT_EXPIRING",
];

export const REQUIRED_FIELD_CHECKS = [
  "DEVICE_AGNOSTIC",
  "SCANNER_HID_NO_AUTO_DISPENSE",
  "SCANNER_HID_NO_AUTO_CHARGE",
  "PRINTER_REPRINT_COPY_MARK",
  "A11Y_FONT_SCALE_16_19_22",
  "A11Y_ZOOM_200_320PX",
];

function verifyT05AcceptedEvidence(root, options = {}) {
  const acceptancePath =
    options.t05AcceptancePath ??
    path.join(
      root,
      ".agents",
      "work-items",
      "approvals",
      "ACI-0270-owner-final-acceptance.json",
    );
  invariant(
    existsSync(acceptancePath),
    `ACI-0270 owner final acceptance record (AP-027001) missing: ${acceptancePath}`,
  );
  const acceptance = JSON.parse(readFileSync(acceptancePath, "utf8"));
  invariant(
    acceptance.acceptance_id === "AP-027001",
    "T-05 acceptance_id must be AP-027001",
  );
  invariant(
    acceptance.work_item_id === "ACI-0270",
    "T-05 work_item_id must be ACI-0270",
  );
  invariant(
    acceptance.acceptance_type === "OWNER_FINAL_ACCEPTANCE",
    "T-05 acceptance_type must be OWNER_FINAL_ACCEPTANCE",
  );
  invariant(
    acceptance.accepted_candidate?.baseline_sha ===
      "99a4445c726752ca5e469499d706b8a7a5c07573",
    "T-05 accepted candidate baseline_sha mismatch",
  );
  invariant(
    acceptance.accepted_candidate?.validation_report === "VR-027007",
    "T-05 accepted validation report must be VR-027007",
  );

  const t05ScriptPath = path.join(
    root,
    acceptance.accepted_candidate.script_path,
  );
  invariant(
    existsSync(t05ScriptPath),
    `T-05 drill script missing: ${t05ScriptPath}`,
  );
  const scriptContent = readFileSync(t05ScriptPath);
  const actualScriptSha = createHash("sha256")
    .update(scriptContent)
    .digest("hex");
  const expectedScriptSha =
    options.t05ExpectedScriptSha ?? acceptance.accepted_candidate.script_sha256;
  invariant(
    actualScriptSha === expectedScriptSha,
    `T-05 drill script sha256 mismatch: expected ${expectedScriptSha}, got ${actualScriptSha}`,
  );

  const reviewReportPath =
    options.t05ReviewReportPath ??
    path.join(
      root,
      ".agents",
      "work-items",
      "validation-reports",
      "ACI-0270-independent-review.json",
    );
  invariant(
    existsSync(reviewReportPath),
    `ACI-0270 independent review report missing: ${reviewReportPath}`,
  );
  const reviewReport = JSON.parse(readFileSync(reviewReportPath, "utf8"));
  invariant(
    reviewReport.report_id === "VR-027007",
    "T-05 review report_id must be VR-027007",
  );
  invariant(
    reviewReport.conclusion === "PASS",
    "T-05 review report conclusion must be PASS",
  );

  const aci0270WorkItemPath =
    options.t05WorkItemPath ??
    path.join(root, ".agents", "work-items", "ACI-0270.json");
  invariant(
    existsSync(aci0270WorkItemPath),
    `ACI-0270 work item missing: ${aci0270WorkItemPath}`,
  );
  const aci0270WorkItem = JSON.parse(readFileSync(aci0270WorkItemPath, "utf8"));
  invariant(
    aci0270WorkItem.status === "ACCEPTED",
    "ACI-0270 work item status must be ACCEPTED",
  );

  return "PASS_ACCEPTED_EVIDENCE";
}

export function verifyN3PrePilotGates(root = DEFAULT_ROOT, options = {}) {
  const {
    runSubprocesses = true,
    mode = "FULL_AUDIT",
    vitestMjsPath,
    t05AcceptancePath,
    t05ExpectedScriptSha,
    t05ReviewReportPath,
    t05WorkItemPath,
  } = options;

  invariant(existsSync(root), `Root directory does not exist: ${root}`);

  if (mode === "FULL_AUDIT") {
    invariant(
      runSubprocesses === true,
      "FULL_AUDIT requires runSubprocesses to be true; subtests cannot be skipped or disabled",
    );
  }

  const correlationId = randomUUID();

  // 1. Resolve all paths relative to the supplied root
  const paperPath = path.join(root, "docs", "18-PAPER-CONTINUITY.md");
  const monitorDocPath = path.join(root, "docs", "19-PILOT-MONITOR.md");
  const fieldWalkthroughDocPath = path.join(
    root,
    "docs",
    "25-FIELD-WALKTHROUGH.md",
  );
  const n3FieldPackPath = path.join(
    root,
    "docs",
    "26-N3-PRE-PILOT-GATES-FIELD-PACK.md",
  );
  const pilotMonitorPolicyPath = path.join(
    root,
    "infra",
    "operations",
    "pilot-monitor",
    "pilot-monitor-policy.json",
  );
  const goLiveDecisionPolicyPath = path.join(
    root,
    "infra",
    "operations",
    "go-live-decision",
    "go-live-decision-policy.json",
  );
  const deploymentSecurityPolicyPath = path.join(
    root,
    "infra",
    "security",
    "deployment-security-baseline.json",
  );
  const portPolicyPath = path.join(
    root,
    "infra",
    "security",
    "port-policy.json",
  );
  const proxyPath = path.join(
    root,
    "infra",
    "security",
    "nginx.pilot.conf.template",
  );
  const productionBomDir = path.join(root, "infra", "docker", "production");
  const opsAlertPolicyPath = path.join(
    root,
    "services",
    "integration",
    "src",
    "domain",
    "ops-alert-policy.ts",
  );
  const fieldWalkthroughPolicyPath = path.join(
    root,
    "services",
    "integration",
    "src",
    "domain",
    "field-walkthrough-policy.ts",
  );

  // Check required docs presence
  invariant(existsSync(paperPath), `Missing ${paperPath}`);
  invariant(existsSync(monitorDocPath), `Missing ${monitorDocPath}`);
  invariant(
    existsSync(fieldWalkthroughDocPath),
    `Missing ${fieldWalkthroughDocPath}`,
  );
  invariant(existsSync(n3FieldPackPath), `Missing ${n3FieldPackPath}`);
  invariant(
    existsSync(pilotMonitorPolicyPath),
    `Missing ${pilotMonitorPolicyPath}`,
  );
  invariant(
    existsSync(goLiveDecisionPolicyPath),
    `Missing ${goLiveDecisionPolicyPath}`,
  );

  // 2. Validate deployment security and BOM (T-01, T-06)
  validatePolicy(
    JSON.parse(readFileSync(deploymentSecurityPolicyPath, "utf8")),
  );
  validatePortPolicy(JSON.parse(readFileSync(portPolicyPath, "utf8")));
  validateReverseProxy(readFileSync(proxyPath, "utf8"));
  validateProductionBomDirectory(productionBomDir);

  // 3. Verify 18-PAPER-CONTINUITY content requirements
  const paperContent = readFileSync(paperPath, "utf8");
  for (const form of REQUIRED_PAPER_FORMS) {
    invariant(
      paperContent.includes(form),
      `Paper continuity must include standard form ${form}`,
    );
  }
  invariant(
    paperContent.includes("PENDING_RECONCILIATION"),
    "Paper continuity must define PENDING_RECONCILIATION state",
  );
  invariant(
    paperContent.includes("STOP_NO_WRITE"),
    "Paper continuity must define STOP_NO_WRITE safety default",
  );

  // 4. Verify 26-N3-PRE-PILOT-GATES-FIELD-PACK content requirements
  const fieldPackContent = readFileSync(n3FieldPackPath, "utf8");
  for (const form of REQUIRED_PAPER_FORMS) {
    invariant(
      fieldPackContent.includes(form),
      `Field pack must include form ${form}`,
    );
  }
  for (const check of REQUIRED_FIELD_CHECKS) {
    invariant(
      fieldPackContent.includes(check),
      `Field pack must specify field check ${check}`,
    );
  }
  invariant(
    fieldPackContent.includes("PAPER-VISIT"),
    "Field pack must provide PAPER-VISIT",
  );
  invariant(
    fieldPackContent.includes("PAPER-RX"),
    "Field pack must provide PAPER-RX",
  );
  invariant(
    fieldPackContent.includes("PAPER-CHARGE"),
    "Field pack must provide PAPER-CHARGE",
  );
  invariant(
    fieldPackContent.includes("PAPER-DISPENSE"),
    "Field pack must provide PAPER-DISPENSE",
  );
  invariant(
    fieldPackContent.includes("PAPER-RECONCILE"),
    "Field pack must provide PAPER-RECONCILE",
  );
  invariant(
    fieldPackContent.includes("应收金额"),
    "PAPER-CHARGE must specify 应收金额",
  );
  invariant(
    fieldPackContent.includes("实收金额"),
    "PAPER-CHARGE must specify 实收金额",
  );
  invariant(
    fieldPackContent.includes("欠款"),
    "PAPER-CHARGE must specify 欠款/挂账金额",
  );
  invariant(
    fieldPackContent.includes("按 ERP 价目补录"),
    "PAPER-CHARGE must mandate ERP pricing alignment",
  );
  invariant(
    fieldPackContent.includes("PENDING_RECONCILIATION"),
    "PAPER-RECONCILE must define PENDING_RECONCILIATION state",
  );
  invariant(
    fieldPackContent.includes("STOP_NO_WRITE"),
    "PAPER-RECONCILE must mandate fail-closed STOP_NO_WRITE safety default",
  );

  // 5. Verify Delivery Plan Section 13.1 checklist presence
  invariant(
    fieldPackContent.includes("§13.1-01"),
    "Field pack must include §13.1-01",
  );
  invariant(
    fieldPackContent.includes("§13.1-02"),
    "Field pack must include §13.1-02",
  );
  invariant(
    fieldPackContent.includes("§13.1-03"),
    "Field pack must include §13.1-03",
  );
  invariant(
    fieldPackContent.includes("§13.1-04"),
    "Field pack must include §13.1-04",
  );
  invariant(
    fieldPackContent.includes("§13.1-05"),
    "Field pack must include §13.1-05",
  );
  invariant(
    fieldPackContent.includes("§13.1-06"),
    "Field pack must include §13.1-06",
  );
  invariant(
    fieldPackContent.includes("§13.1-07"),
    "Field pack must include §13.1-07",
  );
  invariant(
    fieldPackContent.includes("§13.1-08"),
    "Field pack must include §13.1-08",
  );
  invariant(
    fieldPackContent.includes("§13.1-09"),
    "Field pack must include §13.1-09",
  );
  invariant(
    fieldPackContent.includes("§13.2-01"),
    "Field pack must include Section 13.2 observation duration checklist",
  );
  invariant(
    fieldPackContent.includes("GO_LIVE_WITHHELD"),
    "Field pack must enforce GO_LIVE_WITHHELD",
  );

  // 6. Verify T-04 Ops Alert policy invariants
  const opsAlertSource = readFileSync(opsAlertPolicyPath, "utf8");
  invariant(
    opsAlertSource.includes('catalogId: "clinic.p0.ops-alerts"'),
    "T-04 ops-alert catalogId must be clinic.p0.ops-alerts",
  );
  invariant(
    opsAlertSource.includes('staffingModel: "SOLO_DUAL_HAT"'),
    "T-04 staffing model must be SOLO_DUAL_HAT",
  );
  invariant(
    opsAlertSource.includes("ackTargetMinutes: 15"),
    "T-04 ackTargetMinutes must be 15",
  );
  for (const alertId of [
    "ALERT-AUDIT-FAIL-CLOSED",
    "ALERT-CLINICAL-WRITE-OUTCOME-UNKNOWN",
    "ALERT-STOCK-SYNC-UNKNOWN",
    "ALERT-BILLING-SYNC-UNKNOWN",
    "ALERT-BACKUP-FAILED",
    "ALERT-DISK-PRESSURE",
    "ALERT-CERT-EXPIRY",
  ]) {
    invariant(
      opsAlertSource.includes(alertId),
      `T-04 ops alert policy must define ${alertId}`,
    );
  }

  // 7. Verify T-08 Field Walkthrough policy invariants
  const fieldWalkthroughSource = readFileSync(
    fieldWalkthroughPolicyPath,
    "utf8",
  );
  invariant(
    fieldWalkthroughSource.includes('d06bStatus: "DEVICE_AGNOSTIC"'),
    "T-08 d06bStatus must be DEVICE_AGNOSTIC",
  );
  invariant(
    fieldWalkthroughSource.includes('vendorSdk: "FORBIDDEN"'),
    "T-08 vendorSdk must be FORBIDDEN",
  );
  invariant(
    fieldWalkthroughSource.includes('doctorSignOff: "WITHHELD"'),
    "T-08 doctorSignOff must remain WITHHELD",
  );

  // 8. Verify Pilot Monitor & Go-Live policies
  const pilotMonitorPolicy = JSON.parse(
    readFileSync(pilotMonitorPolicyPath, "utf8"),
  );
  invariant(
    pilotMonitorPolicy.classification === "SYNTHETIC_TEST_ONLY",
    "Pilot monitor must be SYNTHETIC_TEST_ONLY",
  );
  invariant(
    pilotMonitorPolicy.d06a === "STOP_UNTIL_D06A",
    "D-06A must be STOP_UNTIL_D06A",
  );
  invariant(
    pilotMonitorPolicy.d06b === "NOT_CLOSED",
    "D-06B must be NOT_CLOSED",
  );
  invariant(pilotMonitorPolicy.d07 === "NOT_SIGNED", "D-07 must be NOT_SIGNED");
  invariant(
    pilotMonitorPolicy.section131SignOff === "NOT_SIGNED",
    "Section 13.1 must be NOT_SIGNED",
  );
  invariant(
    pilotMonitorPolicy.pilotStarted === false,
    "pilotStarted must be false",
  );

  const goLivePolicy = JSON.parse(
    readFileSync(goLiveDecisionPolicyPath, "utf8"),
  );
  invariant(
    goLivePolicy.classification === "SYNTHETIC_TEST_ONLY",
    "Go-live policy must be SYNTHETIC_TEST_ONLY",
  );
  invariant(
    goLivePolicy.goLiveAuthorized === false,
    "Go-live must not be authorized",
  );
  invariant(
    goLivePolicy.productionReady === false,
    "Production ready must be false",
  );
  invariant(
    goLivePolicy.controlledPilotReady === false,
    "Controlled pilot ready must be false",
  );
  invariant(
    goLivePolicy.section131SignOff === "NOT_SIGNED",
    "Section 13.1 sign-off must remain unsigned",
  );
  invariant(
    goLivePolicy.section132SignOff === "NOT_SIGNED",
    "Section 13.2 sign-off must remain unsigned",
  );

  // 9. Verify accepted T-05 evidence from repository governance
  const t05RecoveryResult = verifyT05AcceptedEvidence(root, {
    t05AcceptancePath,
    t05ExpectedScriptSha,
    t05ReviewReportPath,
    t05WorkItemPath,
  });

  // 10. Run live subprocess checks if enabled
  const subprocessResults = {};
  if (runSubprocesses) {
    const recoveryLabScript = path.join(
      root,
      "infra",
      "operations",
      "recovery-lab",
      "run-recovery-drill.mjs",
    );
    const rehearsalScript = path.join(
      root,
      "testing",
      "rehearsal",
      "run-p0-rehearsal.mjs",
    );
    const pilotMonitorScript = path.join(
      root,
      "infra",
      "operations",
      "pilot-monitor",
      "run-pilot-monitor.mjs",
    );
    const goLiveDecisionScript = path.join(
      root,
      "infra",
      "operations",
      "go-live-decision",
      "run-go-live-decision.mjs",
    );

    const runScript = (script) => {
      execFileSync(process.execPath, [script, "--self-test"], {
        cwd: root,
        encoding: "utf8",
        stdio: "pipe",
      });
    };

    // ACI-0134 synthetic algorithm test
    runScript(recoveryLabScript);
    subprocessResults.recoveryLabAlgorithmSelfTest = "PASS_SYNTHETIC";

    runScript(rehearsalScript);
    subprocessResults.p0Rehearsal = "PASS_SYNTHETIC";

    runScript(pilotMonitorScript);
    subprocessResults.pilotMonitor = "PASS_SYNTHETIC";

    runScript(goLiveDecisionScript);
    subprocessResults.goLiveDecision = "PASS_SYNTHETIC";

    // Run vitest for domain alert & field walkthrough policies
    const vitestMjs =
      vitestMjsPath ??
      path.join(
        root,
        "services",
        "integration",
        "node_modules",
        "vitest",
        "vitest.mjs",
      );
    invariant(
      existsSync(vitestMjs),
      `Vitest executable not found at ${vitestMjs}; domain test suite cannot be skipped in FULL_AUDIT mode`,
    );

    execFileSync(
      process.execPath,
      [
        vitestMjs,
        "run",
        "src/domain/ops-alert-policy.test.ts",
        "src/domain/field-walkthrough-policy.test.ts",
      ],
      {
        cwd: path.join(root, "services", "integration"),
        encoding: "utf8",
        stdio: "pipe",
      },
    );
    subprocessResults.domainPoliciesVitest = "PASS_SYNTHETIC";
  }

  const machineVerified = {
    deploymentSecurity: "PASS_SYNTHETIC",
    productionBom: "PASS_SYNTHETIC",
    opsAlertsPolicy: "PASS_SYNTHETIC",
    fieldWalkthroughPolicy: "PASS_SYNTHETIC",
    paperContinuityPolicy: "PASS_SYNTHETIC",
    pilotMonitorSignals: "PASS_SYNTHETIC",
    goLiveDecisionRules: "PASS_SYNTHETIC",
    recoveryLabAlgorithmSelfTest:
      subprocessResults.recoveryLabAlgorithmSelfTest ?? "NOT_RUN",
    t05RecoveryLabEvidence: t05RecoveryResult,
    prePilotGateAudit: "PASS_SYNTHETIC",
    ...subprocessResults,
  };

  const pendingHumanPhysicalExecution = {
    physicalPrinterWiringAndPrintout: "PENDING_CLINIC_EXECUTION",
    barcodeScannerPhysicalVerification: "PENDING_CLINIC_EXECUTION",
    doctorFieldWalkthroughSignoff: "PENDING_DOCTOR_SIGNATURE",
    paperContinuityOfflineDrill: "PENDING_CLINIC_EXECUTION",
    section131PilotSignoff: "PENDING_HUMAN_SIGNATURE",
    section132GoLiveSignoff: "PENDING_HUMAN_SIGNATURE",
  };

  if (mode !== "FULL_AUDIT") {
    return {
      ok: false,
      evidenceGrade: "SPEC_DEFINED",
      classification: "SYNTHETIC_TEST_ONLY",
      correlationId,
      gateStatus: "STATIC_PRECHECK_ONLY",
      goLiveStatus: "GO_LIVE_WITHHELD",
      machineVerified: {
        ...machineVerified,
        prePilotGateAudit: "WITHHELD_INCOMPLETE",
      },
    };
  }

  return {
    ok: true,
    evidenceGrade: "TESTED",
    classification: "SYNTHETIC_TEST_ONLY",
    correlationId,
    gateStatus: "N3_PRE_PILOT_GATES_AUDITED",
    goLiveStatus: "GO_LIVE_WITHHELD",
    formsCount: REQUIRED_PAPER_FORMS.length,
    alertsCount: REQUIRED_ALERT_EVENTS.length,
    fieldChecksCount: REQUIRED_FIELD_CHECKS.length,
    machineVerified,
    pendingHumanPhysicalExecution,
    notClaimed: [
      "CONTROLLED_PILOT_READY",
      "INTEGRATION-VERIFIED",
      "E2E-VERIFIED",
      "PRODUCTION-READY",
      "REAL_DOCTOR_WALKTHROUGH_COMPLETE",
      "PHYSICAL_DEVICES_ATTACHED",
    ],
  };
}

export function selfTest(root = DEFAULT_ROOT) {
  // 1. Positive control
  const positive = verifyN3PrePilotGates(root, {
    runSubprocesses: true,
    mode: "FULL_AUDIT",
  });
  invariant(
    positive.ok === true &&
      positive.gateStatus === "N3_PRE_PILOT_GATES_AUDITED",
    "Positive self-test failed",
  );

  // 2. Negative control: Missing root directory
  const nonExistentRoot = path.join(
    root,
    ".tmp-nonexistent-root-" + randomUUID(),
  );
  let rejectedMissingRoot = false;
  try {
    verifyN3PrePilotGates(nonExistentRoot, { runSubprocesses: false });
  } catch {
    rejectedMissingRoot = true;
  }
  invariant(
    rejectedMissingRoot,
    "Self-test missed rejecting a non-existent root directory",
  );

  // 3. Negative control: Disabled subprocesses in FULL_AUDIT mode
  let rejectedDisabledSubprocesses = false;
  try {
    verifyN3PrePilotGates(root, {
      runSubprocesses: false,
      mode: "FULL_AUDIT",
    });
  } catch {
    rejectedDisabledSubprocesses = true;
  }
  invariant(
    rejectedDisabledSubprocesses,
    "Self-test missed rejecting runSubprocesses: false in FULL_AUDIT mode",
  );

  // 4. Negative control: Missing Vitest binary
  let rejectedMissingVitest = false;
  try {
    verifyN3PrePilotGates(root, {
      runSubprocesses: true,
      mode: "FULL_AUDIT",
      vitestMjsPath: path.join(root, ".tmp-nonexistent-vitest-" + randomUUID()),
    });
  } catch {
    rejectedMissingVitest = true;
  }
  invariant(
    rejectedMissingVitest,
    "Self-test missed rejecting missing Vitest binary in FULL_AUDIT mode",
  );

  // 5. Negative control: Missing T-05 acceptance record
  let rejectedMissingT05Acceptance = false;
  try {
    verifyN3PrePilotGates(root, {
      t05AcceptancePath: path.join(
        root,
        ".tmp-missing-t05-acceptance-" + randomUUID(),
      ),
    });
  } catch {
    rejectedMissingT05Acceptance = true;
  }
  invariant(
    rejectedMissingT05Acceptance,
    "Self-test missed rejecting missing T-05 acceptance record",
  );

  // 6. Negative control: Corrupted T-05 drill script sha256
  let rejectedCorruptT05Sha = false;
  try {
    verifyN3PrePilotGates(root, {
      t05ExpectedScriptSha:
        "0000000000000000000000000000000000000000000000000000000000000000",
    });
  } catch {
    rejectedCorruptT05Sha = true;
  }
  invariant(
    rejectedCorruptT05Sha,
    "Self-test missed rejecting corrupted T-05 script SHA-256",
  );

  // 7. Negative control: Non-PASS T-05 validation report
  let rejectedNonPassT05 = false;
  const tempReportFile = path.join(
    root,
    ".tmp-t05-nonpass-" + randomUUID() + ".json",
  );
  try {
    writeFileSync(
      tempReportFile,
      JSON.stringify({ report_id: "VR-027007", conclusion: "FAIL" }),
    );
    try {
      verifyN3PrePilotGates(root, { t05ReviewReportPath: tempReportFile });
    } catch {
      rejectedNonPassT05 = true;
    }
  } finally {
    if (existsSync(tempReportFile)) unlinkSync(tempReportFile);
  }
  invariant(
    rejectedNonPassT05,
    "Self-test missed rejecting non-PASS T-05 validation report",
  );

  return {
    ok: true,
    selfTest: "PASS",
    positiveVerified: true,
    negativeMissingRootRejected: true,
    negativeDisabledSubprocessesRejected: true,
    negativeMissingVitestRejected: true,
    negativeMissingT05AcceptanceRejected: true,
    negativeCorruptT05ShaRejected: true,
    negativeNonPassT05Rejected: true,
    correlationId: positive.correlationId,
    machineVerified: positive.machineVerified,
  };
}

const isDirect =
  path.normalize(process.argv[1] ?? "") ===
    path.normalize(fileURLToPath(import.meta.url)) ||
  process.argv[1]?.endsWith("run-n3-pre-pilot-gates-audit.mjs");

if (isDirect) {
  if (process.argv.includes("--self-test")) {
    const report = selfTest();
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const report = verifyN3PrePilotGates();
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
}
