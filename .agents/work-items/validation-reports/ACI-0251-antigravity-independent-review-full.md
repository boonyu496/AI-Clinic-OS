# ACI-0251 真实浏览器 P0 停止证据与数据库对账穿透独立复核

- 报告编号：`VR-025104`
- 工单：`ACI-0251`
- 实施主体：`cursor@host`
- 独立复核主体：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 15:35–15:45 +08:00
- 候选基线：ACI-0255 exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- 验证模式：实机 PostgreSQL 数据库只读穿透核验与浏览器停止源码边界审计

## 裁决

**`PASS_PARTIAL_EVIDENCE / FAIL_CLOSED / REQUEST_CHANGES_FOR_FULL_P0 / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

本次经实机数据库穿透核验，确认真实浏览器走查已成功完成登录、Dex 认证、TOTP 校验、会话建立、Quick Visit 患者确认与正式病历草稿/修订确认；在 `diagnosis_confirmation` 阶段，脚本因等待隐藏测试控件文案而超时停止，未作 force-click，未绕过 UI 直接调 API，下游处方/发药/库存/收费业务表严格为 0，属合规的失败关闭（Fail-closed）。但因完整 P0 全流程未打通，**不可认定为完整 P0 通过，不可宣称 `E2E-VERIFIED` 或 `PRODUCTION-READY`**。

## 数据库实机穿透对账

| 数据库表                       | 走查前水位 | 走查后实测水位 | 差值与分析                             | 判定     |
| :----------------------------- | :--------- | :------------- | :------------------------------------- | :------- |
| `staff_session`                | 9          | **10**         | **+1**（医师成功建立合法租户会话）     | **PASS** |
| `patient_confirmation_receipt` | 1          | **2**          | **+1**（Quick Visit 患者确认成功落盘） | **PASS** |
| `encounter_note_draft`         | 0          | **1**          | **+1**（正式病历草稿成功生成）         | **PASS** |
| `encounter_note_revision`      | 0          | **1**          | **+1**（正式病历修订成功生成）         | **PASS** |
| `prescription_draft`           | 0          | **0**          | **0**（未生成处方草稿，严格截断）      | **PASS** |
| `dispense_verification`        | 0          | **0**          | **0**（未产生发药核验，严格截断）      | **PASS** |
| `stock_posting`                | 0          | **0**          | **0**（未产生出库过账，严格截断）      | **PASS** |
| `billing_charge`               | 0          | **0**          | **0**（未产生计费核销，严格截断）      | **PASS** |

## 停止原因与防规避审计

1. **停止原因定位**：前端源码中，文案「确认签署当前诊断」封装在辅助测试控件 `details.visually-hidden` 内部，正常医生界面的可见交互入口为诊断面板金色条。走查脚本因定位隐藏控件超时而安全停止。
2. **防规避确认**：代码审查确认走查脚本中未设置 `force: true`，未强行触发隐藏 DOM 事件，亦未通过直接调用后台 API 偷跑数据。
3. **失败关闭成立**：系统在未获得明确医生显式可见交互的情况下拒绝继续流转，符合宪章临床安全要求。

## 后续建议与安全边界

1. **脚本调整要求**：若项目所有者授权继续打通完整浏览器 P0，脚本必须修改为定位界面上真实的可见金色诊断条，严禁 force-click 隐藏元素。
2. **重跑授权要求**：重跑全流程必须由项目所有者另行明确授权，并使用唯一的合成标识。
3. **保持状态锁定**：保持 `AWAITING_VALIDATION / GO_LIVE_WITHHELD`；严禁 push、改 DNS、开放公网端口或使用真实患者数据。
