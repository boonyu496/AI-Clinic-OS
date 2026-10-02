"use strict";

function fail(reason) {
  return { pass: false, reason };
}

function ok() {
  return { pass: true, reason: "" };
}

function prescriptionFormallySigned(input) {
  const statusText = String(input?.statusText ?? "");
  if (input?.prescriptionStatus !== "SIGNED") {
    return fail("prescription status is not SIGNED");
  }
  if (!statusText.includes("已签署正式处方")) {
    return fail("formal signed label is missing");
  }
  if (statusText.includes("非正式") || statusText.includes("处方草稿")) {
    return fail("draft copy is still the prescription status");
  }
  return ok();
}

function safetyCleared(input) {
  if (input?.tone === "warning") {
    return fail("warning tone is not zero blockers");
  }
  if (input?.tone !== "success") {
    return fail("safety tone is not success");
  }
  if (input?.overallOutcome !== "PASS") {
    return fail("safety overall outcome is not PASS");
  }
  if (input?.coverageComplete !== true) {
    return fail("safety coverage is incomplete");
  }
  if (!Array.isArray(input?.findings)) {
    return fail("structured safety findings are missing");
  }
  if (
    input.findings.some(
      (item) => item?.outcome === "BLOCK" || item?.outcome === "ABSTAIN",
    )
  ) {
    return fail("safety findings still block or abstain");
  }
  return ok();
}

function stockReconciled(input) {
  if (!input?.encounterId) {
    return fail("stock posting is not tied to this encounter");
  }
  if (!input?.postingId) {
    return fail("this-visit ERP transaction id is missing");
  }
  if (input.postingStatus !== "POSTED" || input.stockMutated !== true) {
    return fail("POSTED text is not a mutated stock transaction");
  }
  if (!input.batchId || !input.batchNumber) {
    return fail("FEFO batch is missing");
  }
  return ok();
}

function encounterFinished(input) {
  if (input?.serverStatus !== "finished") {
    return fail("button text is not a finished encounter");
  }
  if (!input?.encounterId) {
    return fail("finished encounter id is missing");
  }
  if (input.encounterStatusText === "接诊中") {
    return fail("encounter status still says in progress");
  }
  return ok();
}

function assessDimension1(input) {
  const checks = {
    prescription: prescriptionFormallySigned(input?.prescription),
    safety: safetyCleared(input?.safety),
    stock: stockReconciled(input?.stock),
    encounter: encounterFinished(input?.encounter),
  };
  const pass = Object.values(checks).every((item) => item.pass);
  return {
    pass,
    checks,
    section4: {
      dimension1: pass ? "PASS" : "FAIL",
      dimension2: "NOT_RUN",
      dimension3: "NOT_RUN",
      dimension4: "NOT_RUN",
      dimension5: "NOT_RUN",
      dedicatedPrinter: "NOT_REQUIRED",
      goLive: "GO_LIVE_WITHHELD",
    },
  };
}

module.exports = {
  assessDimension1,
  encounterFinished,
  prescriptionFormallySigned,
  safetyCleared,
  stockReconciled,
};
