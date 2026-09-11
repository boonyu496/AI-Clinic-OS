# ACI-0175 实施者自证（非独立复核）

- 工单：医生工作台收费与发药任务行接线
- 实施者：`codex@host`
- 隔离分支：`codex/aci-0175-billing-dispense-task-row`
- 实施提交：`eec362eeadc25b7760727a0f2f53aa1f9fcc47e2`
- 基线：`delivery/dlv00-clean-baseline@21ef835ed0fea04962fcd34f1ddac861383b1ca9`
- 时间：2026-09-11 +08:00

## 已证明

- `GET /v1/encounters/:encounterId/billing-status` 复用既有 `BILLING_CHARGE_READ` 服务端权限、tenant/clinic scope 与 `BILLING_CHARGE_READ` 审计，只返回 Encounter ID、聚合状态和单据数量，不返回金额或收费行。
- 聚合仅包含当前 Encounter 的 `VISIT_CHARGE`；其他 Encounter 与期初应收不进入。无单、草稿、待收、已结清、全部作废均有固定状态。
- Doctor Web 创建收费单时绑定当前 Encounter ID；刷新后可恢复任务行事实。
- 发药任务行只从既有正式签方、二次核验和库存过账状态派生；状态未知、过账失败或待对账均不会显示已发药。
- 收费、发药和接诊完成保持三个独立任务行；没有自动收费、付款、核验、扣库或结束 Encounter。诊断确认保持未接线。
- Integration：115 files passed / 10 skipped；756 tests passed / 20 skipped。定向 billing domain/routes：2 files / 29 tests PASS。typecheck PASS。
- Doctor Web：9 files / 66 tests PASS；定向 App：1 file / 28 tests PASS；typecheck 与 production build PASS。
- 全仓 lint、治理三检、敏感日志扫描、部署安全检查 PASS；`git diff --check` PASS。

## 已知基线问题

- 全仓 `format:check` 仍因基线中 11 个与 ACI-0175 无关的既有文件失败：ACI-0169 至 ACI-0174 agent-output、ACI-0109/0111/0156/0169 self-validation，以及 `infra/docker/cloud-test/seed-cloud-test-practitioner.mjs`。ACI-0175 所有变更文件已单独通过 Prettier。

## 未证明

- 非 `codex@host` 主体的独立 exact-SHA ValidationReport
- 真实 ERPNext/Medplum 集成或浏览器 E2E
- 诊断确认或 Encounter 完成动作
- merge、push origin、deploy 或生产切流

## 不是

- 不是第二套收费账或发药状态机
- 不是自动收费、自动发药、自动扣库或自动结束接诊
- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
