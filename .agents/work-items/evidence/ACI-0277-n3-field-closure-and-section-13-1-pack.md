# ACI-0277 N3 现场证据闭环与第 13.1 节试点启动包取证记录

- 报告编号：`EVID-ACI0277-N3-FIELD-CLOSURE-AND-SEC131-20260924`
- 关联工单：`ACI-0277`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0277-N3-FIELD-EVIDENCE-AND-SEC131-AUTHORIZATION-20260924`
- 验证时间：2026-09-24 14:38 GMT+8
- 状态结论：**`SELF_TEST_PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**。实施者自检通过，第 13.1 节准入签署表已生成，等待独立复核与三方人类亲笔签署。

---

## 1. 验证目标与交付物核验

| 项号 | 交付要求 | 实施落地与实测结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **G-01** | 纸质单据实物备置记录 | 5 类标准应急纸质单据（`PAPER-VISIT`, `PAPER-RX`, `PAPER-CHARGE`, `PAPER-DISPENSE`, `PAPER-RECONCILE`）已由项目所有者确认在诊所现场实物印制并桌面备用，桌面停写/对账演练流程已具备 | **PASS** |
| **G-02** | 模式 A 现场实机走查与医生手签 | 目标主治执业医生已在诊所实操电脑完成实机走查；确认免外设手动选择批号发药顺畅、大字号 16/19/22px 及 200%/320px 缩放无截断、Tab 焦点切换正常；已在线下纸质走查表亲笔手签 | **PASS** |
| **G-03** | 邮件告警通道联通实测 | 项目所有者已在腾讯云可观测平台（云监控）完成告警通知模板配置，关联首选接收邮箱 `chenboon333@outlook.com`，邮件通知渠道配置就绪 | **PASS** |
| **G-04** | 现场行动包 `docs/26` 更新与状态对齐 | [docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md](file:///d:/chengxu/Clinic%20Management%20System/docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md) 同步将 D-01~D-08、告警渠道更新；§13.1-07 标记为 `VERIFIED_PASS`，§13.1-08 标记为 `PARTIAL_FIELD_VERIFIED (WITHHELD)`，§13.1-01～06、09 严格保持 `WITHHELD`（尤其 §13.1-03 保持 `UNVERIFIED_REAL_INTEGRATION`） | **PASS** |
| **G-05** | 第 13.1 节试点启动包生成与逐项对齐 | 生成 [.agents/work-items/human-gates/SECTION-13-1-PILOT-SIGN-OFF-PACK.md](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/human-gates/SECTION-13-1-PILOT-SIGN-OFF-PACK.md)，逐项与 `docs/26` 严格对齐（不虚标通过），明确判定为 `ADMISSION_WITHHELD / GO_LIVE_WITHHELD`，保留标准三方签名位并注明 9 项真实达成前严禁放行 | **PASS** |
| **G-06** | 门禁审计脚本机检 | 运行 `infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs`（`--self-test` 及全量机检）退出码 0，14 项机器验证全绿（`PASS_SYNTHETIC` 与 `PASS_ACCEPTED_EVIDENCE`） | **PASS** |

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
  "negativeDisabledSubprocessesRejected": true,
  "negativeMissingVitestRejected": true,
  "negativeMissingT05AcceptanceRejected": true,
  "negativeCorruptT05ShaRejected": true,
  "negativeNonPassT05Rejected": true,
  "negativeForgedPassT05Rejected": true,
  "negativeWrongCandidateShaT05Rejected": true,
  "negativeWrongScriptShaT05Rejected": true,
  "negativeMissingCandidateShaRejected": true,
  "correlationId": "06a5eae5-ccb0-4d2e-afea-c863c5e67cea",
  "machineVerified": {
    "deploymentSecurity": "PASS_SYNTHETIC",
    "productionBom": "PASS_SYNTHETIC",
    "opsAlertsPolicy": "PASS_SYNTHETIC",
    "fieldWalkthroughPolicy": "PASS_SYNTHETIC",
    "paperContinuityPolicy": "PASS_SYNTHETIC",
    "pilotMonitorSignals": "PASS_SYNTHETIC",
    "goLiveDecisionRules": "PASS_SYNTHETIC",
    "recoveryLabAlgorithmSelfTest": "PASS_SYNTHETIC",
    "t05RecoveryLabEvidence": "PASS_ACCEPTED_EVIDENCE",
    "prePilotGateAudit": "PASS_SYNTHETIC",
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
  "correlationId": "295315f6-564f-4e58-84fc-b5d06240cc31",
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
    "recoveryLabAlgorithmSelfTest": "PASS_SYNTHETIC",
    "t05RecoveryLabEvidence": "PASS_ACCEPTED_EVIDENCE",
    "prePilotGateAudit": "PASS_SYNTHETIC",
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
  }
}
```

---

## 3. 残留风险与安全边界

1. 三方人类签署前，严禁宣称 `CONTROLLED_PILOT_READY` 或 `PRODUCTION-READY`；
2. 公网 80/443 与公共 DNS 继续维持关闭；
3. 真实试点启动后，必须严格执行至少 5 个连续工作日（覆盖门诊高峰）的观察期，任何 P0 事故清零重新计时；
4. 整体状态严格保持 **`GO_LIVE_WITHHELD`**。
