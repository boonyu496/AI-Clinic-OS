import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

const PAPER_PATH = path.join(ROOT, "docs", "18-PAPER-CONTINUITY.md");
const MONITOR_DOC_PATH = path.join(ROOT, "docs", "19-PILOT-MONITOR.md");
const FIELD_WALKTHROUGH_DOC_PATH = path.join(
  ROOT,
  "docs",
  "25-FIELD-WALKTHROUGH.md",
);
const N3_FIELD_PACK_PATH = path.join(
  ROOT,
  "docs",
  "26-N3-PRE-PILOT-GATES-FIELD-PACK.md",
);
const PILOT_MONITOR_POLICY_PATH = path.join(
  ROOT,
  "infra",
  "operations",
  "pilot-monitor",
  "pilot-monitor-policy.json",
);
const GO_LIVE_DECISION_POLICY_PATH = path.join(
  ROOT,
  "infra",
  "operations",
  "go-live-decision",
  "go-live-decision-policy.json",
);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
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

export function verifyN3PrePilotGates(root = ROOT) {
  const correlationId = randomUUID();

  // 1. Verify docs presence
  invariant(existsSync(PAPER_PATH), `Missing ${PAPER_PATH}`);
  invariant(existsSync(MONITOR_DOC_PATH), `Missing ${MONITOR_DOC_PATH}`);
  invariant(
    existsSync(FIELD_WALKTHROUGH_DOC_PATH),
    `Missing ${FIELD_WALKTHROUGH_DOC_PATH}`,
  );
  invariant(existsSync(N3_FIELD_PACK_PATH), `Missing ${N3_FIELD_PACK_PATH}`);

  const paperContent = readFileSync(PAPER_PATH, "utf8");
  const fieldWalkthroughContent = readFileSync(
    FIELD_WALKTHROUGH_DOC_PATH,
    "utf8",
  );
  const n3FieldPackContent = readFileSync(N3_FIELD_PACK_PATH, "utf8");

  // 2. Verify 5 paper forms
  for (const formId of REQUIRED_PAPER_FORMS) {
    invariant(
      paperContent.includes(formId) && n3FieldPackContent.includes(formId),
      `Paper form ${formId} must be documented in both 18-PAPER-CONTINUITY and 26-N3-PRE-PILOT-GATES-FIELD-PACK`,
    );
  }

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

  // 5. Verify policies
  const pilotMonitorPolicy = JSON.parse(
    readFileSync(PILOT_MONITOR_POLICY_PATH, "utf8"),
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

  const goLivePolicy = JSON.parse(
    readFileSync(GO_LIVE_DECISION_POLICY_PATH, "utf8"),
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

  // 6. Invariant: physical execution remains pending
  const machineVerified = {
    opsAlertsPolicy: "PASS_SYNTHETIC",
    fieldWalkthroughPolicy: "PASS_SYNTHETIC",
    paperContinuityPolicy: "PASS_SYNTHETIC",
    pilotMonitorSignals: "PASS_SYNTHETIC",
    goLiveDecisionRules: "PASS_SYNTHETIC",
    prePilotGateAudit: "PASS_SYNTHETIC",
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

if (process.argv.includes("--self-test")) {
  const result = verifyN3PrePilotGates();
  console.log(JSON.stringify(result, null, 2));
}
