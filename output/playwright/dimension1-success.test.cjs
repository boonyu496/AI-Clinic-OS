"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  assessDimension1,
  encounterFinished,
  prescriptionFormallySigned,
  safetyCleared,
  stockReconciled,
} = require("./dimension1-success.cjs");

const signed = {
  prescriptionStatus: "SIGNED",
  statusText: "处方\n已签署正式处方",
  tableText: "已签署 (SIGNED)",
};
const safety = {
  tone: "success",
  overallOutcome: "PASS",
  coverageComplete: true,
  findings: [{ outcome: "PASS" }],
  panelText: "适用规则已覆盖，没有阻断，没有弃答。",
};
const stock = {
  encounterId: "enc-1",
  postingId: "post-1",
  erpDocumentId: "STE-1",
  postingStatus: "POSTED",
  stockMutated: true,
  batchId: "batch-1",
  batchNumber: "B2026",
  uiBatchNumber: "B2026",
  uiPostingId: "post-1",
  uiErpDocumentId: "STE-1",
};
const encounter = {
  encounterId: "enc-1",
  serverStatus: "finished",
  encounterStatusText: "finished",
  navBadgeText: "已完结",
  completionNoticeText: "本次接诊已完结 FINISHED",
};

test("billing text and an unsigned draft are not a signature", () => {
  const result = prescriptionFormallySigned({
    prescriptionStatus: "DRAFT",
    statusText: "已写入处方草稿（非正式，须医生签署）进入收费结算",
  });
  assert.equal(result.pass, false);
});

test("formal signature requires SIGNED plus the signed label", () => {
  assert.equal(prescriptionFormallySigned(signed).pass, true);
  assert.equal(
    prescriptionFormallySigned({
      prescriptionStatus: "SIGNED",
      statusText: "进入收费结算",
    }).pass,
    false,
  );
  assert.equal(
    prescriptionFormallySigned({ ...signed, tableText: "已写入处方草稿（非正式）" }).pass,
    false,
  );
  assert.equal(
    prescriptionFormallySigned({
      prescriptionStatus: "DRAFT",
      statusText: "处方草稿",
      tableText: "非正式",
      companionText: "用药候选已由医生签署为正式处方。",
    }).pass,
    false,
  );
  assert.equal(
    prescriptionFormallySigned({
      ...signed,
      companionText: "本次接诊已有正式签署处方。下方仍是未生效用药候选。",
    }).pass,
    true,
  );
});

test("warning tone is not a cleared safety result", () => {
  const result = safetyCleared({
    tone: "warning",
    overallOutcome: "PASS",
    coverageComplete: true,
    findings: [],
  });
  assert.equal(result.pass, false);
  assert.match(result.reason, /warning/);
});

test("safety pass requires structured coverage and no block or abstain", () => {
  assert.equal(safetyCleared(safety).pass, true);
  assert.equal(
    safetyCleared({
      ...safety,
      findings: [{ outcome: "ABSTAIN" }],
    }).pass,
    false,
  );
  assert.equal(
    safetyCleared({
      ...safety,
      panelText: "确定性安全检查通过。库存仍待发药核验。本维通过",
    }).pass,
    false,
  );
});

test("POSTED text and a cumulative count are not this visit's FEFO posting", () => {
  assert.equal(
    stockReconciled({
      postingStatus: "POSTED",
      cumulativeStockPostingCount: 12,
    }).pass,
    false,
  );
  assert.equal(stockReconciled(stock).pass, true);
  assert.equal(stockReconciled({ ...stock, erpDocumentId: "" }).pass, false);
  assert.equal(stockReconciled({ ...stock, uiBatchNumber: "OTHER" }).pass, false);
  assert.equal(stockReconciled({ ...stock, uiErpDocumentId: "OTHER" }).pass, false);
});

test("the finish button is not a finished encounter", () => {
  const result = encounterFinished({
    encounterId: "enc-1",
    serverStatus: "in-progress",
    buttonText: "接诊已完成",
    navBadgeText: "接诊中",
  });
  assert.equal(result.pass, false);
});

test("server finished status also requires refreshed visit UI", () => {
  assert.equal(
    encounterFinished({
      ...encounter,
      buttonText: "接诊已完成",
      navBadgeText: "接诊中",
    }).pass,
    false,
  );
  assert.equal(
    encounterFinished({
      ...encounter,
      encounterStatusText: "接诊中",
    }).pass,
    false,
  );
  assert.equal(encounterFinished(encounter).pass, true);
});

test("dimension 1 does not mark the other rehearsal dimensions or go-live", () => {
  const blocked = assessDimension1({
    prescription: {
      prescriptionStatus: "DRAFT",
      statusText: "已写入处方草稿（非正式，须医生签署）",
    },
    safety: {
      tone: "warning",
      overallOutcome: "ABSTAINED",
      coverageComplete: false,
      findings: [],
    },
    stock: { postingStatus: "POSTED" },
    encounter: { buttonText: "接诊已完成", serverStatus: "in-progress" },
  });
  assert.equal(blocked.pass, false);
  assert.equal(blocked.section4.dimension2, "NOT_RUN");
  assert.equal(blocked.section4.goLive, "GO_LIVE_WITHHELD");

  const passed = assessDimension1({
    prescription: signed,
    safety,
    stock,
    encounter,
  });
  assert.equal(passed.pass, true);
  assert.equal(passed.section4.dimension1, "PASS");
  assert.equal(passed.section4.dimension5, "NOT_RUN");
});
