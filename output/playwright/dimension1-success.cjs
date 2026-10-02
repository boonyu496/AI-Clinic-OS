"use strict";

function fail(reason) {
  return { pass: false, reason };
}

function ok() {
  return { pass: true, reason: "" };
}

function prescriptionFormallySigned(input) {
  const statusText = String(input?.statusText ?? "");
  const tableText = String(input?.tableText ?? "");
  if (input?.prescriptionStatus !== "SIGNED") {
    return fail("prescription status is not SIGNED");
  }
  if (!statusText.includes("已签署正式处方")) {
    return fail("formal signed label is missing");
  }
  if (statusText.includes("非正式") || statusText.includes("处方草稿")) {
    return fail("draft copy is still the prescription status");
  }
  if (
    !tableText.includes("已签署") ||
    tableText.includes("非正式") ||
    tableText.includes("处方草稿")
  ) {
    return fail("visible prescription table is not signed");
  }
  const companionText = String(input?.companionText ?? "");
  if (
    companionText.includes("非正式") ||
    companionText.includes("处方草稿") ||
    companionText.includes("仅草稿，不是正式处方")
  ) {
    return fail("candidate panel still presents an unsigned draft");
  }
  if (!companionText.includes("已由医生签署为正式处方")) {
    return fail("candidate panel does not show the formal signature");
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
  const panelText = String(input?.panelText ?? "");
  if (
    !panelText.includes("适用规则已覆盖") ||
    !panelText.includes("没有阻断") ||
    !panelText.includes("没有弃答")
  ) {
    return fail("safety panel does not state coverage, zero blocks, and zero abstentions");
  }
  return ok();
}

function stockReconciled(input) {
  if (!input?.encounterId) {
    return fail("stock posting is not tied to this encounter");
  }
  if (!input?.postingId) {
    return fail("this-visit stock posting id is missing");
  }
  if (!input?.erpDocumentId) {
    return fail("this-visit ERP document id is missing");
  }
  if (input.postingStatus !== "POSTED" || input.stockMutated !== true) {
    return fail("POSTED text is not a mutated stock transaction");
  }
  if (!input.batchId || !input.batchNumber) {
    return fail("FEFO batch is missing");
  }
  if (
    input.uiBatchNumber !== input.batchNumber ||
    input.uiPostingId !== input.postingId ||
    input.uiErpDocumentId !== input.erpDocumentId
  ) {
    return fail("visible FEFO and ERP receipt does not match the posted record");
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
  if (input.encounterStatusText !== "finished") {
    return fail("encounter status marker is not finished");
  }
  if (input.navBadgeText !== "已完结") {
    return fail("visit navigation still shows in progress");
  }
  if (
    !input.completionNoticeText?.includes("FINISHED") ||
    input.completionNoticeText.includes("仍须由服务端再次核验")
  ) {
    return fail("completion panel is not refreshed to the server terminal state");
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
      dimension3: "FAIL",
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
