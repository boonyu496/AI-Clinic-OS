import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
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

export function verifyN3PrePilotGates(
  root = DEFAULT_ROOT,
  { runSubprocesses = true } = {},
) {
  invariant(existsSync(root), `Root directory does not exist: ${root}`);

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
    existsSync(deploymentSecurityPolicyPath),
    `Missing ${deploymentSecurityPolicyPath}`,
  );
  invariant(existsSync(portPolicyPath), `Missing ${portPolicyPath}`);
  invariant(existsSync(proxyPath), `Missing ${proxyPath}`);
  invariant(existsSync(productionBomDir), `Missing ${productionBomDir}`);
  invariant(existsSync(opsAlertPolicyPath), `Missing ${opsAlertPolicyPath}`);
  invariant(
    existsSync(fieldWalkthroughPolicyPath),
    `Missing ${fieldWalkthroughPolicyPath}`,
  );

  const paperContent = readFileSync(paperPath, "utf8");
  const fieldWalkthroughContent = readFileSync(fieldWalkthroughDocPath, "utf8");
  const n3FieldPackContent = readFileSync(n3FieldPackPath, "utf8");

  // 2. Verify 5 paper forms
  for (const formId of REQUIRED_PAPER_FORMS) {
    invariant(
      paperContent.includes(formId) && n3FieldPackContent.includes(formId),
      `Paper form ${formId} must be documented in both 18-PAPER-CONTINUITY and 26-N3-PRE-PILOT-GATES-FIELD-PACK`,
    );
  }

  // Verify PAPER-CHARGE required fields
  invariant(
    n3FieldPackContent.includes("应收金额") &&
      n3FieldPackContent.includes("实收金额") &&
      n3FieldPackContent.includes("欠款金额") &&
      n3FieldPackContent.includes("按 ERP 价目补录") &&
      n3FieldPackContent.includes("禁止自报价"),
    "PAPER-CHARGE in N3 field pack must specify 应收金额, 实收金额, 欠款金额 and prohibit unauthorized pricing (按 ERP 价目补录)",
  );

  // Verify PAPER-RECONCILE required fields
  invariant(
    n3FieldPackContent.includes("纸质单据编号") &&
      n3FieldPackContent.includes("电子记录 ID") &&
      n3FieldPackContent.includes("Safety Engine 复验") &&
      n3FieldPackContent.includes("PENDING_RECONCILIATION") &&
      n3FieldPackContent.includes("STOP_NO_WRITE"),
    "PAPER-RECONCILE in N3 field pack must specify per-order reconciliation mapping (纸质单据编号, 电子记录 ID, Safety Engine 复验, PENDING_RECONCILIATION, STOP_NO_WRITE)",
  );

  // 3. Verify alert events
  for (const alertEvent of REQUIRED_ALERT_EVENTS) {
    invariant(
      n3FieldPackContent.includes(alertEvent),
      `Alert event ${alertEvent} must be documented in N3 field pack`,
    );
  }

  // 4. Verify field walkthrough rules
  for (const check of REQUIRED_FIELD_CHECKS) {
    invariant(
      fieldWalkthroughContent.includes(check) ||
        n3FieldPackContent.includes(check),
      `Field walkthrough check ${check} must be documented in field walkthrough specs`,
    );
  }

  // 5. Verify T-01 & T-06 deployment security and production BOM
  const deploymentPolicy = JSON.parse(
    readFileSync(deploymentSecurityPolicyPath, "utf8"),
  );
  validatePolicy(deploymentPolicy);
  const portPolicy = JSON.parse(readFileSync(portPolicyPath, "utf8"));
  validatePortPolicy(portPolicy);
  validateReverseProxy(readFileSync(proxyPath, "utf8"));
  validateProductionBomDirectory(productionBomDir);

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

  // 9. Run live subprocess checks if enabled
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

    runScript(recoveryLabScript);
    subprocessResults.recoveryLabDrill = "PASS_SYNTHETIC";

    runScript(rehearsalScript);
    subprocessResults.p0Rehearsal = "PASS_SYNTHETIC";

    runScript(pilotMonitorScript);
    subprocessResults.pilotMonitor = "PASS_SYNTHETIC";

    runScript(goLiveDecisionScript);
    subprocessResults.goLiveDecision = "PASS_SYNTHETIC";

    // Run vitest for domain alert & field walkthrough policies if vitest binary is present
    const vitestMjs = path.join(
      root,
      "services",
      "integration",
      "node_modules",
      "vitest",
      "vitest.mjs",
    );
    if (existsSync(vitestMjs)) {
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
  }

  const machineVerified = {
    deploymentSecurity: "PASS_SYNTHETIC",
    productionBom: "PASS_SYNTHETIC",
    opsAlertsPolicy: "PASS_SYNTHETIC",
    fieldWalkthroughPolicy: "PASS_SYNTHETIC",
    paperContinuityPolicy: "PASS_SYNTHETIC",
    pilotMonitorSignals: "PASS_SYNTHETIC",
    goLiveDecisionRules: "PASS_SYNTHETIC",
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
  const positive = verifyN3PrePilotGates(root, { runSubprocesses: true });
  invariant(positive.ok === true, "Positive self-test failed");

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

  return {
    ok: true,
    selfTest: "PASS",
    positiveVerified: true,
    negativeMissingRootRejected: true,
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
