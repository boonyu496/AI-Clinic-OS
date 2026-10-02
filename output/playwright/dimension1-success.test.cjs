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
};
const safety = {
  tone: "success",
  overallOutcome: "PASS",
  coverageComplete: true,
  findings: [{ outcome: "PASS" }],
};
const stock = {
  encounterId: "enc-1",
  postingId: "post-1",
  postingStatus: "POSTED",
  stockMutated: true,
  batchId: "batch-1",
  batchNumber: "B2026",
};
const encounter = {
  encounterId: "enc-1",
  serverStatus: "finished",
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

test("server finished status can pass while the static nav badge stays unchanged", () => {
  assert.equal(
    encounterFinished({
      ...encounter,
      buttonText: "接诊已完成",
      navBadgeText: "接诊中",
    }).pass,
    true,
  );
  assert.equal(
    encounterFinished({
      ...encounter,
      encounterStatusText: "接诊中",
    }).pass,
    false,
  );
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
