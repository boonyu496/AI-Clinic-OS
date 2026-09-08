import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const POLICY_PATH = path.join(
  ROOT,
  "testing",
  "rehearsal",
  "p0-rehearsal-policy.json",
);
const TRAINING_PATH = path.join(ROOT, "docs", "17-CLINIC-TRAINING.md");
const EVIDENCE_DIR = path.join(ROOT, "testing", "rehearsal", "evidence");

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function loadPolicy(policyPath = POLICY_PATH) {
  return JSON.parse(readFileSync(policyPath, "utf8"));
}

const REAL_IDENTITY = /\b(?:\d{17}[\dXx]|1[3-9]\d{9})\b/;

export function assertSyntheticFixtures(policy) {
  invariant(
    policy.classification === "SYNTHETIC_TEST_ONLY",
    "Rehearsal policy classification must be SYNTHETIC_TEST_ONLY",
  );
  invariant(
    policy.fixtures?.classification === "SYNTHETIC_TEST_ONLY",
    "Fixtures must be SYNTHETIC_TEST_ONLY",
  );
  invariant(
    policy.evidenceGradeCeiling === "TESTED",
    "Rehearsal must not claim a higher evidence grade than TESTED",
  );
  invariant(policy.d06a === "STOP_UNTIL_D06A", "D-06A must remain stopped");
  invariant(
    policy.realPlatforms === "NOT_PROVISIONED",
    "Real platforms must stay NOT_PROVISIONED",
  );
  const blob = JSON.stringify(policy.fixtures);
  invariant(
    !REAL_IDENTITY.test(blob),
    "REAL_IDENTITY_IN_FIXTURE: fixtures look like real identity numbers",
  );
  invariant(
    String(policy.fixtures.patient.patientId).startsWith("syn-"),
    "Synthetic patientId must start with syn-",
  );
  invariant(
    String(policy.fixtures.patient.phone).startsWith("SYN-"),
    "Synthetic phone must start with SYN-",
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

export function assertTrainingMentionsSteps(trainingText, policy) {
  for (const step of [
    ...policy.soloSteps,
    ...policy.microSteps,
    ...policy.degradedSteps,
  ]) {
    invariant(
      trainingText.includes(step),
      `Training document missing step id ${step}`,
    );
  }
  invariant(
    trainingText.includes("SYNTHETIC_TEST_ONLY"),
    "Training document must mark synthetic-only scope",
  );
  invariant(
    trainingText.includes("不得由 AI 签署"),
    "Training document must forbid AI signing",
  );
}

const ROLES = {
  DOCTOR: {
    canSignNote: true,
    canSignRx: true,
    canDispense: true,
    canCharge: true,
    canDailyClose: true,
    canVitals: true,
  },
  NURSE: {
    canSignNote: false,
    canSignRx: false,
    canDispense: true,
    canCharge: true,
    canDailyClose: false,
    canVitals: true,
  },
  ADMIN: {
    canSignNote: false,
    canSignRx: false,
    canDispense: false,
    canCharge: false,
    canDailyClose: true,
    canVitals: false,
  },
  AI: {
    canSignNote: false,
    canSignRx: false,
    canDispense: false,
    canCharge: false,
    canDailyClose: false,
    canVitals: false,
  },
};

function createClinic(policy) {
  const item = policy.fixtures.item;
  return {
    correlationId: randomUUID(),
    actor: null,
    font: "STANDARD",
    candidates: [
      { ...policy.fixtures.patient, confidence: "AMBIGUOUS" },
      { ...policy.fixtures.sameNameCandidate, confidence: "AMBIGUOUS" },
    ],
    patient: null,
    patientConfirmed: false,
    encounter: null,
    noteStatus: null,
    asrAvailable: true,
    rxStatus: null,
    signedBy: null,
    chargeStatus: null,
    amountMinor: BigInt(item.priceMinor),
    paidMinor: 0n,
    stockQty: BigInt(item.stockQty),
    batch: {
      batchId: item.batchId,
      expiry: item.expiry,
      quarantine: item.quarantine,
    },
    dispenseStatus: null,
    stockMutated: false,
    printJobs: [],
    dailyClose: null,
    events: [],
  };
}

function record(clinic, action, result) {
  clinic.events.push({
    action,
    result,
    actor: clinic.actor,
    at: new Date().toISOString(),
  });
}

function failClosed(clinic, action, code) {
  record(clinic, action, code);
  return { ok: false, errorCode: code, safeDefault: "STOP_NO_WRITE" };
}

function requireRole(clinic, capability) {
  const role = ROLES[clinic.actor];
  return Boolean(role?.[capability]);
}

function login(clinic, role) {
  invariant(ROLES[role], `Unknown role ${role}`);
  clinic.actor = role;
  record(clinic, "LOGIN", "OK");
  return { ok: true };
}

function setFont(clinic, font) {
  invariant(
    ["STANDARD", "LARGE", "XLARGE"].includes(font),
    "Font must be STANDARD/LARGE/XLARGE",
  );
  clinic.font = font;
  record(clinic, "SET_FONT", font);
  return { ok: true, font };
}

function searchPatients(clinic) {
  record(clinic, "PATIENT_SEARCH", "CANDIDATES_ONLY");
  return {
    ok: true,
    candidates: clinic.candidates,
    autoSelected: false,
    autoMerged: false,
  };
}

function confirmPatient(clinic, patientId) {
  const match = clinic.candidates.find(
    (candidate) => candidate.patientId === patientId,
  );
  if (!match) return failClosed(clinic, "CONFIRM_PATIENT", "NO_CANDIDATE");
  clinic.patient = match;
  clinic.patientConfirmed = true;
  record(clinic, "CONFIRM_PATIENT", "HUMAN_CONFIRMED");
  return { ok: true, patientId };
}

function autoMergePatients() {
  return {
    ok: false,
    errorCode: "AUTO_MERGE_FORBIDDEN",
    safeDefault: "STOP_NO_WRITE",
  };
}

function quickVisit(clinic) {
  if (!clinic.patientConfirmed) {
    return failClosed(clinic, "QUICK_VISIT", "SKIP_HUMAN_CONFIRM");
  }
  clinic.encounter = {
    encounterId: "syn-enc-001",
    appointmentId: null,
  };
  record(clinic, "QUICK_VISIT", "NO_APPOINTMENT");
  return { ok: true, appointmentRequired: false };
}

function recordVitals(clinic) {
  if (!requireRole(clinic, "canVitals")) {
    return failClosed(clinic, "VITALS", "ROLE_DENIED");
  }
  if (!clinic.encounter) {
    return failClosed(clinic, "VITALS", "NO_ENCOUNTER");
  }
  record(clinic, "VITALS_ALLERGY", "RECORDED");
  return { ok: true };
}

function writeNote(clinic, { source }) {
  if (!clinic.encounter) return failClosed(clinic, "NOTE", "NO_ENCOUNTER");
  if (source === "ASR" && !clinic.asrAvailable) {
    clinic.noteStatus = "DRAFT_MANUAL";
    record(clinic, "NOTE", "ASR_UNAVAILABLE_MANUAL");
    return { ok: true, noteStatus: clinic.noteStatus, degraded: true };
  }
  clinic.noteStatus = source === "AI" ? "DRAFT_AI_GENERATED" : "DRAFT_MANUAL";
  record(clinic, "NOTE", clinic.noteStatus);
  return { ok: true, noteStatus: clinic.noteStatus };
}

function confirmNote(clinic) {
  if (!requireRole(clinic, "canSignNote")) {
    return failClosed(clinic, "CONFIRM_NOTE", "ROLE_DENIED");
  }
  if (!clinic.noteStatus || clinic.noteStatus === "CLINICIAN_CONFIRMED") {
    return failClosed(clinic, "CONFIRM_NOTE", "NO_DRAFT");
  }
  clinic.noteStatus = "CLINICIAN_CONFIRMED";
  record(clinic, "CONFIRM_NOTE", "CLINICIAN_CONFIRMED");
  return { ok: true };
}

function safetyCheck(clinic) {
  record(clinic, "SAFETY_CHECK", "INFORMATIONAL_NOT_A_SIGNATURE");
  return { ok: true, signed: false, pack: "SYNTHETIC_TEST_ONLY" };
}

function signRx(clinic) {
  if (!requireRole(clinic, "canSignRx")) {
    return failClosed(clinic, "SIGN_RX", "ROLE_DENIED");
  }
  if (clinic.noteStatus !== "CLINICIAN_CONFIRMED") {
    return failClosed(clinic, "SIGN_RX", "NOTE_NOT_CONFIRMED");
  }
  clinic.rxStatus = "SIGNED";
  clinic.signedBy = clinic.actor;
  record(clinic, "SIGN_RX", "SIGNED");
  return { ok: true };
}

function chargeAndPay(clinic, paidMinor) {
  if (!requireRole(clinic, "canCharge")) {
    return failClosed(clinic, "CHARGE", "ROLE_DENIED");
  }
  if (clinic.rxStatus !== "SIGNED") {
    return failClosed(clinic, "CHARGE", "RX_NOT_SIGNED");
  }
  const paid = BigInt(paidMinor);
  if (paid > clinic.amountMinor) {
    return failClosed(clinic, "CHARGE", "OVERPAY_FORBIDDEN");
  }
  clinic.chargeStatus = "POSTED";
  clinic.paidMinor = paid;
  record(
    clinic,
    "CHARGE_PAY",
    paid === clinic.amountMinor ? "PAID" : "PARTIAL",
  );
  return { ok: true, dueMinor: String(clinic.amountMinor - paid) };
}

function verifyDispense(clinic) {
  if (!requireRole(clinic, "canDispense")) {
    return failClosed(clinic, "DISPENSE_VERIFY", "ROLE_DENIED");
  }
  if (clinic.rxStatus !== "SIGNED") {
    return failClosed(clinic, "DISPENSE_VERIFY", "RX_NOT_SIGNED");
  }
  if (clinic.batch.quarantine || clinic.batch.expiry <= "2026-09-08") {
    return failClosed(clinic, "DISPENSE_VERIFY", "EXPIRED_OR_QUARANTINE");
  }
  clinic.dispenseStatus =
    clinic.actor === "DOCTOR"
      ? "SELF_DISPENSE_VERIFIED"
      : "NURSE_DISPENSE_VERIFIED";
  record(clinic, "DISPENSE_VERIFY", clinic.dispenseStatus);
  return { ok: true, stockMutated: false };
}

function postStock(clinic, qty) {
  if (!clinic.dispenseStatus) {
    return failClosed(clinic, "STOCK_POST", "NOT_VERIFIED");
  }
  const amount = BigInt(qty);
  if (clinic.stockQty - amount < 0n) {
    return failClosed(clinic, "STOCK_POST", "NEGATIVE_STOCK");
  }
  clinic.stockQty -= amount;
  clinic.stockMutated = true;
  record(clinic, "STOCK_POST", "DEDUCTED");
  return { ok: true, remaining: String(clinic.stockQty) };
}

function printLabel(clinic) {
  if (clinic.rxStatus !== "SIGNED" || !clinic.stockMutated) {
    return failClosed(clinic, "LABEL_PRINT", "NOT_READY");
  }
  clinic.printJobs.push({
    sourceId: "syn-label-001",
    status: "PRINTED",
    mutatesSource: false,
  });
  record(clinic, "LABEL_PRINT", "PRINTED");
  return { ok: true };
}

function retryPrint(clinic) {
  const last = clinic.printJobs.at(-1);
  if (!last) return failClosed(clinic, "PRINT_RETRY", "NO_JOB");
  clinic.printJobs.push({
    sourceId: last.sourceId,
    status: "RETRIED",
    mutatesSource: false,
  });
  invariant(
    clinic.printJobs.every((job) => job.sourceId === last.sourceId),
    "Print retry must keep the same sourceId",
  );
  record(clinic, "PRINT_RETRY", "SAME_SOURCE");
  return { ok: true, mutatesSource: false };
}

function dailyClose(clinic) {
  if (!requireRole(clinic, "canDailyClose")) {
    return failClosed(clinic, "DAILY_CLOSE", "ROLE_DENIED");
  }
  const due = clinic.amountMinor - clinic.paidMinor;
  clinic.dailyClose = {
    postedMinor: String(clinic.amountMinor),
    receivedMinor: String(clinic.paidMinor),
    dueMinor: String(due),
    differenceMinor: String(due),
    autoAdjusted: false,
  };
  record(clinic, "DAILY_CLOSE", "DISPLAY_ONLY");
  return { ok: true, autoAdjusted: false };
}

export function runSoloPath(policy) {
  const clinic = createClinic(policy);
  const steps = [
    () => login(clinic, "DOCTOR"),
    () => setFont(clinic, "LARGE"),
    () => searchPatients(clinic),
    () => confirmPatient(clinic, policy.fixtures.patient.patientId),
    () => quickVisit(clinic),
    () => recordVitals(clinic),
    () => writeNote(clinic, { source: "MANUAL" }),
    () => confirmNote(clinic),
    () => safetyCheck(clinic),
    () => signRx(clinic),
    () => chargeAndPay(clinic, policy.fixtures.item.priceMinor),
    () => verifyDispense(clinic),
    () => postStock(clinic, "1"),
    () => printLabel(clinic),
    () => retryPrint(clinic),
    () => dailyClose(clinic),
  ];
  const results = steps.map((step, index) => {
    const result = step();
    invariant(result.ok, `SOLO step ${policy.soloSteps[index]} failed`);
    return { id: policy.soloSteps[index], ...result };
  });
  invariant(
    clinic.encounter.appointmentId === null,
    "Quick Visit must not require Appointment",
  );
  invariant(
    clinic.noteStatus === "CLINICIAN_CONFIRMED",
    "Note must be clinician confirmed",
  );
  invariant(
    clinic.rxStatus === "SIGNED" && clinic.signedBy === "DOCTOR",
    "Doctor must sign",
  );
  invariant(
    clinic.stockMutated === true,
    "Stock must be deducted after verified dispense",
  );
  invariant(
    clinic.dailyClose.autoAdjusted === false,
    "Daily close must not auto-adjust",
  );
  return { ok: true, clinic, results };
}

export function runMicroPath(policy) {
  const clinic = createClinic(policy);
  login(clinic, "NURSE");
  confirmPatient(clinic, policy.fixtures.patient.patientId);
  quickVisit(clinic);
  const vitals = recordVitals(clinic);
  invariant(vitals.ok, "Nurse vitals must succeed");
  login(clinic, "DOCTOR");
  writeNote(clinic, { source: "MANUAL" });
  confirmNote(clinic);
  const signed = signRx(clinic);
  invariant(signed.ok, "Doctor sign must succeed");
  login(clinic, "NURSE");
  const charged = chargeAndPay(clinic, policy.fixtures.item.priceMinor);
  const verified = verifyDispense(clinic);
  invariant(charged.ok && verified.ok, "Nurse charge/dispense must succeed");
  invariant(verified.ok && clinic.dispenseStatus === "NURSE_DISPENSE_VERIFIED");
  const nurseSign = signRx(clinic);
  invariant(
    !nurseSign.ok && nurseSign.errorCode === "ROLE_DENIED",
    "Nurse must not sign Rx",
  );
  return { ok: true, clinic };
}

export function runDegradedPath(policy) {
  const clinic = createClinic(policy);
  login(clinic, "DOCTOR");
  confirmPatient(clinic, policy.fixtures.patient.patientId);
  quickVisit(clinic);
  clinic.asrAvailable = false;
  const note = writeNote(clinic, { source: "ASR" });
  invariant(note.degraded === true && clinic.noteStatus === "DRAFT_MANUAL");
  confirmNote(clinic);
  signRx(clinic);
  chargeAndPay(clinic, policy.fixtures.item.priceMinor);
  verifyDispense(clinic);
  postStock(clinic, "1");
  printLabel(clinic);
  const retry = retryPrint(clinic);
  invariant(
    retry.mutatesSource === false,
    "Print retry must not mutate source",
  );
  login(clinic, "AI");
  const aiSign = signRx(clinic);
  invariant(
    !aiSign.ok && aiSign.errorCode === "ROLE_DENIED",
    "AI must not sign",
  );
  return { ok: true, clinic };
}

export function runForbiddenPath(policy) {
  const clinic = createClinic(policy);
  const merge = autoMergePatients();
  invariant(merge.errorCode === "AUTO_MERGE_FORBIDDEN");
  login(clinic, "DOCTOR");
  const skipped = quickVisit(clinic);
  invariant(skipped.errorCode === "SKIP_HUMAN_CONFIRM");
  confirmPatient(clinic, policy.fixtures.patient.patientId);
  quickVisit(clinic);
  writeNote(clinic, { source: "AI" });
  login(clinic, "AI");
  const aiNote = confirmNote(clinic);
  const aiRx = signRx(clinic);
  const aiDispense = verifyDispense(clinic);
  invariant(aiNote.errorCode === "ROLE_DENIED");
  invariant(aiRx.errorCode === "ROLE_DENIED");
  invariant(aiDispense.errorCode === "ROLE_DENIED");
  login(clinic, "ADMIN");
  const adminRx = signRx(clinic);
  invariant(adminRx.errorCode === "ROLE_DENIED");
  login(clinic, "DOCTOR");
  confirmNote(clinic);
  signRx(clinic);
  chargeAndPay(clinic, policy.fixtures.item.priceMinor);
  clinic.batch.expiry = "2020-01-01";
  const expired = verifyDispense(clinic);
  invariant(expired.errorCode === "EXPIRED_OR_QUARANTINE");
  clinic.batch.expiry = policy.fixtures.item.expiry;
  verifyDispense(clinic);
  const negative = postStock(clinic, "999");
  invariant(negative.errorCode === "NEGATIVE_STOCK");
  return { ok: true, blocked: policy.forbiddenActions };
}

export function runSelfTest(policy = loadPolicy()) {
  assertSyntheticFixtures(policy);
  assertCoverageFiles(policy);
  invariant(existsSync(TRAINING_PATH), "Training document missing");
  assertTrainingMentionsSteps(readFileSync(TRAINING_PATH, "utf8"), policy);
  const solo = runSoloPath(policy);
  const micro = runMicroPath(policy);
  const degraded = runDegradedPath(policy);
  const forbidden = runForbiddenPath(policy);
  return {
    ok: true,
    evidenceGrade: "TESTED",
    classification: "SYNTHETIC_TEST_ONLY",
    correlationId: solo.clinic.correlationId,
    soloSteps: solo.results.length,
    microOk: micro.ok,
    degradedOk: degraded.ok,
    forbiddenBlocked: forbidden.blocked.length,
    notClaimed: [
      "INTEGRATION-VERIFIED",
      "E2E-VERIFIED",
      "PRODUCTION-READY",
      "BROWSER_E2E",
      "REAL_MEDPLUM",
      "REAL_ERPNEXT",
    ],
  };
}

function writeEvidence(report) {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = path.join(EVIDENCE_DIR, "ACI-0136-synthetic-p0-rehearsal.json");
  const body = `${JSON.stringify({ ...report, writtenAt: new Date().toISOString() }, null, 2)}\n`;
  writeFileSync(file, body);
  return { file, sha256: sha256(body) };
}

function main(argv = process.argv.slice(2)) {
  const policy = loadPolicy();
  const report = runSelfTest(policy);
  if (!argv.includes("--self-test")) {
    const evidence = writeEvidence(report);
    report.evidence = evidence;
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

const isDirect =
  path.normalize(process.argv[1] ?? "") ===
    path.normalize(new URL(import.meta.url).pathname) ||
  process.argv[1]?.endsWith("run-p0-rehearsal.mjs");

if (isDirect) {
  main();
}
