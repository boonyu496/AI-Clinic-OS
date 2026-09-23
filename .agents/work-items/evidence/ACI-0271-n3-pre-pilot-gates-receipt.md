# ACI-0271 N3 试点前门禁核验与现场行动包取证记录

- 报告编号：`EVID-ACI0271-N3-PRE-PILOT-GATES-20260923-R1`
- 关联工单：`ACI-0271`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0271-N3-PRE-PILOT-GATES-20260923`
- 返修基准：`VR-027101`（`FAIL / REQUEST_CHANGES`）
- 验证时间：2026-09-23 21:47 GMT+8
- 状态结论：**`SELF_TEST_PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**。这是实施者自测，不构成现场物理完成或独立验收。

---

## 1. 验证目标与交付物核验

| 项号 | 交付要求 | 实施落地与 VR-027101 返修结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **G-01** | 全量 N3 门禁审计脚本 | `infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs`：绑定动态 `root` 形参，真实聚合 T-01/04/05/06/08、P0 彩排、试点监控与上线决策，包含不存在根目录负例测试，支持 CLI 直接执行与 `--self-test` | **PASS** |
| **G-02** | 5 类标准应急纸质单据 | 规范化定义 `PAPER-VISIT`, `PAPER-RX`, `PAPER-CHARGE`, `PAPER-DISPENSE`, `PAPER-RECONCILE`。`PAPER-CHARGE` 补全应收/实收/欠款及 ERP 价目补录；`PAPER-RECONCILE` 建立结构化逐单明细表，强制 Safety Engine 复验与 fail-closed 差异挂起 | **PASS** |
| **G-03** | T-08 现场设备走查表 | 设备无关（D-06B）、通用打印/重打副本标识、HID 扫码无自动发药/收费、16/19/22px 字体与 200%/320px A11Y 走查清单 | **PASS** |
| **G-04** | T-04 告警与值守运营表 | 5 类 P0/P1 核心告警定义、15 分钟响应 SLA 与现场/技术值守登记规范 | **PASS** |
| **G-05** | 第 13.1 与 13.2 节准入对照 | 严格对齐交付计划 §13.1 官方 9 项清单，区分软件切片验证与人类签字待办（状态保持 `PENDING_HUMAN_GATE / WITHHELD`，无虚假 PASS）；5 日门诊高峰连续观察期移入独立 §13.2 清单 | **PASS** |
| **G-06** | 权威文档索引与保留期依据 | `docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md` 编入 `docs/README.md`（状态 `DRAFT`）；纸质单据保留期改为依据病案法规与 ADR-026 / 18 号文档，由合规负责人签署确定 | **PASS** |

---

## 2. 自动化执行证据

```text
> node infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs --self-test
ACI-0134 deployment security validator self-test: PASS
{
  "ok": true,
  "selfTest": "PASS",
  "positiveVerified": true,
  "negativeMissingRootRejected": true,
  "correlationId": "5ef63bfe-74ef-43f4-a9fc-6c98b81c56d7",
  "machineVerified": {
    "deploymentSecurity": "PASS_SYNTHETIC",
    "productionBom": "PASS_SYNTHETIC",
    "opsAlertsPolicy": "PASS_SYNTHETIC",
    "fieldWalkthroughPolicy": "PASS_SYNTHETIC",
    "paperContinuityPolicy": "PASS_SYNTHETIC",
    "pilotMonitorSignals": "PASS_SYNTHETIC",
    "goLiveDecisionRules": "PASS_SYNTHETIC",
    "prePilotGateAudit": "PASS_SYNTHETIC",
    "recoveryLabDrill": "PASS_SYNTHETIC",
    "p0Rehearsal": "PASS_SYNTHETIC",
    "pilotMonitor": "PASS_SYNTHETIC",
    "goLiveDecision": "PASS_SYNTHETIC",
    "domainPoliciesVitest": "PASS_SYNTHETIC"
  }
}

> node infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs
ACI-0134 deployment security baseline: PASS (development/test scope only)
{
  "ok": true,
  "evidenceGrade": "TESTED",
  "classification": "SYNTHETIC_TEST_ONLY",
  "correlationId": "45595d9a-137a-4077-bce8-39f08a3e917c",
  "gateStatus": "N3_PRE_PILOT_GATES_AUDITED",
  "goLiveStatus": "GO_LIVE_WITHHELD",
  "formsCount": 5,
  "alertsCount": 5,
  "fieldChecksCount": 6,
  "machineVerified": {
    "deploymentSecurity": "PASS_SYNTHETIC",
    "productionBom": "PASS_SYNTHETIC",
    "opsAlertsPolicy": "PASS_SYNTHETIC",
    "fieldWalkthroughPolicy": "PASS_SYNTHETIC",
    "paperContinuityPolicy": "PASS_SYNTHETIC",
    "pilotMonitorSignals": "PASS_SYNTHETIC",
    "goLiveDecisionRules": "PASS_SYNTHETIC",
    "prePilotGateAudit": "PASS_SYNTHETIC",
    "recoveryLabDrill": "PASS_SYNTHETIC",
    "p0Rehearsal": "PASS_SYNTHETIC",
    "pilotMonitor": "PASS_SYNTHETIC",
    "goLiveDecision": "PASS_SYNTHETIC",
    "domainPoliciesVitest": "PASS_SYNTHETIC"
  },
  "pendingHumanPhysicalExecution": {
    "physicalPrinterWiringAndPrintout": "PENDING_CLINIC_EXECUTION",
    "barcodeScannerPhysicalVerification": "PENDING_CLINIC_EXECUTION",
    "doctorFieldWalkthroughSignoff": "PENDING_DOCTOR_SIGNATURE",
    "paperContinuityOfflineDrill": "PENDING_CLINIC_EXECUTION",
    "section131PilotSignoff": "PENDING_HUMAN_SIGNATURE",
    "section132GoLiveSignoff": "PENDING_HUMAN_SIGNATURE"
  },
  "notClaimed": [
    "CONTROLLED_PILOT_READY",
    "INTEGRATION-VERIFIED",
    "E2E-VERIFIED",
    "PRODUCTION-READY",
    "REAL_DOCTOR_WALKTHROUGH_COMPLETE",
    "PHYSICAL_DEVICES_ATTACHED"
  ]
}
```

---

## 3. 全量工程门禁执行记录

1. `corepack pnpm test:alert-ops`：8/8 PASS
2. `corepack pnpm test:field-walkthrough`：4/4 PASS
3. `corepack pnpm test:pilot-monitor`：15/15 PASS
4. `corepack pnpm test:p0-rehearsal`：16/16 PASS
5. `corepack pnpm test:go-live-decision`：13 criteria PASS
6. `corepack pnpm test:pre-pilot-gates`：PASS
7. `validate:agent-governance`、`validate:work-items`、`validate:handoffs`：PASS
8. `scan:sensitive-logs`、`validate:deployment-security`：PASS
9. `corepack pnpm lint`：0 problems, 0 errors, 100% PASS
10. `prettier --check`：PASS

---

## 4. 关键文件与 SHA-256

- `infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs`
  SHA-256: `bd35868659050c1381d0a94514eb02ef13c50c42a46d015e6ba88faf303ce087`
- `docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md`
  SHA-256: `d8a3f808b995604ca364221ce80d3bf533133bd5efaa94ecfc0fa9906f2e2aeb`
