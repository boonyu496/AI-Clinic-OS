import fs from "node:fs";
import crypto from "node:crypto";

const mdPath = ".agents/work-items/validation-reports/ACI-0302-VR-030203.md";
const jsonPath = ".agents/work-items/validation-reports/ACI-0302-VR-030203.json";
const mdHash = crypto.createHash("sha256").update(fs.readFileSync(mdPath)).digest("hex");
const report = {
  schema_version: "2.1.0",
  report_id: "VR-030203",
  work_item_id: "ACI-0302",
  risk_level: "HIGH",
  scope: { scope_type: "PROJECT", tenant_id: "GLOBAL", clinic_id: "GLOBAL" },
  implementation_principal: "antigravity@host",
  validation_principal: "cursor@host",
  approval_principal: "project_owner@ai-clinic-os",
  validation_mode: "MIXED",
  commit_or_tree_ref:
    "448832a642e1a525ec05d127fc2e6e2ce490fef9 dirty; candidate 176202dc48be031f05405d14a8af5c766d2964d4 excludes the rehearsal artifacts",
  commands: [
    "Visual read of output/playwright/evidence/liu_jun/01,05,06,07,08,09 PNG",
    "Static read of output/playwright/simulate-patient-liu-jun.cjs assertion waits",
    "Confirm rehearsal artifacts are absent from commit 176202dc48be031f05405d14a8af5c766d2964d4",
  ],
  results: [
    {
      command:
        "Dimension 1 screenshots show formal signature, safety pass, FEFO deduction, and finished encounter",
      status: "FAIL",
      evidence_ref: {
        uri: "repo://.agents/work-items/validation-reports/ACI-0302-VR-030203.md",
        integrity_sha256: mdHash,
      },
    },
    {
      command:
        "Independent re-query of Medplum encounter status and this-visit ERP stock/billing rows",
      status: "NOT_RUN",
      evidence_ref: {
        uri: "repo://.agents/work-items/validation-reports/ACI-0302-VR-030203.md",
        integrity_sha256: mdHash,
      },
    },
    {
      command:
        "Section 4 dimensions 2-5 live negatives, IAM/port scan, RPO/RTO, peak and devices",
      status: "NOT_RUN",
      evidence_ref: {
        uri: "repo://.agents/work-items/validation-reports/ACI-0302-VR-030203.md",
        integrity_sha256: mdHash,
      },
    },
  ],
  coverage: [
    "Screenshot 05 shows confirmed diagnosis K05.0 and a saved note, with the footer still saying safety evaluation is incomplete.",
    "Screenshot 06 still shows an unsigned prescription draft.",
    "Screenshot 07 shows a 1.00 cash settlement while the same frame still shows the draft.",
    "Screenshot 08 shows stock status POSTED without a visible FEFO batch, and the draft remains on screen.",
    "Screenshot 09 shows the finish button text while the sidebar still says the visit is in progress and the panel still requires a server check.",
  ],
  unverified_items: [
    "Exact candidate SHA does not contain the rehearsal script or screenshots.",
    "Medplum encounter finished and cumulative stock_posting=12 billing_charge=24 were not independently re-queried.",
    "Section 4 dimensions 2 through 5 remain without independent evidence.",
    "Host iptables change and ss listener check were not re-run.",
    "GO_LIVE_WITHHELD and GL-OBS-5DAY stay in force.",
  ],
  conclusion: "BLOCKED",
  evidence: [
    {
      uri: "repo://.agents/work-items/validation-reports/ACI-0302-VR-030203.md",
      integrity_sha256: mdHash,
    },
  ],
};
report.integrity_sha256 = crypto.createHash("sha256").update(JSON.stringify(report)).digest("hex");
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2) + "\n");
const raw = crypto.createHash("sha256").update(fs.readFileSync(jsonPath)).digest("hex");
const wiPath = ".agents/work-items/ACI-0302.json";
const wi = JSON.parse(fs.readFileSync(wiPath, "utf8"));
wi.validation_report_ref = {
  uri: "repo://.agents/work-items/validation-reports/ACI-0302-VR-030203.json",
  integrity_sha256: raw,
};
delete wi.integrity_sha256;
wi.integrity_sha256 = crypto.createHash("sha256").update(JSON.stringify(wi)).digest("hex");
fs.writeFileSync(wiPath, JSON.stringify(wi, null, 2) + "\n");
console.log(JSON.stringify({ mdHash, self: report.integrity_sha256, raw, wi: wi.integrity_sha256 }));
