# ACI-0271 N3 试点前门禁核验与现场行动包取证记录

- 报告编号：`EVID-ACI0271-N3-PRE-PILOT-GATES-20260923`
- 关联工单：`ACI-0271`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0271-N3-PRE-PILOT-GATES-20260923`
- 验证时间：2026-09-23 21:18 GMT+8
- 状态结论：**`SELF_TEST_PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**。这是实施者自测，不构成现场物理完成或独立验收。

---

## 1. 验证目标与交付物核验

| 项号 | 交付要求 | 实施落地结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **G-01** | 全量 N3 门禁审计脚本 | `infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs`，支持 `--self-test` 与 CLI 自动化测试 | **PASS** |
| **G-02** | 5 类标准应急纸质单据 | 规范化定义 `PAPER-VISIT`, `PAPER-RX`, `PAPER-CHARGE`, `PAPER-DISPENSE`, `PAPER-RECONCILE` 可打印模板及操作规约 | **PASS** |
| **G-03** | T-08 现场设备走查表 | 设备无关（D-06B）、通用打印/重打副本标识、HID 扫码无自动发药/收费、16/19/22px 字体与 200%/320px A11Y 走查清单 | **PASS** |
| **G-04** | T-04 告警与值守运营表 | 5 类 P0/P1 核心告警定义、15 分钟响应 SLA 与现场/技术值守登记规范 | **PASS** |
| **G-05** | 第 13.1 节准入清单对照 | 12 项准入清单全面核验，清晰划定机检通过项与待现场人类签字项 | **PASS** |

---

## 2. 自动化执行证据

```text
> node infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs --self-test
{
  "ok": true,
  "evidenceGrade": "TESTED",
  "classification": "SYNTHETIC_TEST_ONLY",
  "gateStatus": "N3_PRE_PILOT_GATES_AUDITED",
  "goLiveStatus": "GO_LIVE_WITHHELD",
  "formsCount": 5,
  "alertsCount": 5,
  "fieldChecksCount": 6,
  "machineVerified": {
    "opsAlertsPolicy": "PASS_SYNTHETIC",
    "fieldWalkthroughPolicy": "PASS_SYNTHETIC",
    "paperContinuityPolicy": "PASS_SYNTHETIC",
    "pilotMonitorSignals": "PASS_SYNTHETIC",
    "goLiveDecisionRules": "PASS_SYNTHETIC",
    "prePilotGateAudit": "PASS_SYNTHETIC"
  },
  "pendingHumanPhysicalExecution": {
    "physicalPrinterWiringAndPrintout": "PENDING_CLINIC_EXECUTION",
    "barcodeScannerPhysicalVerification": "PENDING_CLINIC_EXECUTION",
    "doctorFieldWalkthroughSignoff": "PENDING_DOCTOR_SIGNATURE",
    "paperContinuityOfflineDrill": "PENDING_CLINIC_EXECUTION",
    "section131PilotSignoff": "PENDING_HUMAN_SIGNATURE",
    "section132GoLiveSignoff": "PENDING_HUMAN_SIGNATURE"
  }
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
9. `prettier --check`、`eslint`：PASS

---

## 4. 关键文件与 SHA-256

- `infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs`
- `docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md`
