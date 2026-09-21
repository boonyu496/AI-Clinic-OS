# ACI-0256 独立复核报告（antigravity@host）

- 报告编号：`VR-025601`
- 工单：`ACI-0256`
- 实施主体：`cursor@host`
- 独立复核主体：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 20:28–20:35 +08:00
- 性质：环境配置对齐（无产品源码变更，无 commit candidate）；全部文件为工作树未跟踪新增

## 裁决

**`PASS / ACCEPTED / GO_LIVE_WITHHELD`**

ACI-0256 的四项验收标准全部通过，两项已知未解除的失败关闭面（FEFO 单位换算）在授权范围之外且已正确标记。本 PASS 不授权 POST 发药/库存/收费、push、改 DNS、开放公网端口或宣称 `PRODUCTION-READY`。

---

## 1. 授权完整性

| 检查项 | 结果 |
|---|---|
| 授权门禁文件存在 | ✅ |
| 授权门禁 SHA-256 与 AgentOutput 声明一致（`0ce88108...`）| ✅ |
| 授权类型 `OWNER_EXECUTION_AUTHORIZATION` | ✅ |
| 批准人 `project_owner@ai-clinic-os` | ✅ |
| 非实施者自验收 | ✅（独立复核主体为 `antigravity@host`）|

## 2. 文件完整性

| 文件 | 存在 | SHA-256 一致 |
|---|---|---|
| `ACI-0256.json` | ✅ | — |
| `agent-outputs/ACI-0256.json` | ✅ | — |
| `evidence/ACI-0256-clinic-erp-scope-alignment.md` | ✅ | `8fb9f53e...` ✅ |
| `handoffs/ACI-0256.md` | ✅ | — |
| `human-gates/ACI-0256-owner-...json` | ✅ | `0ce88108...` ✅ |
| `task-requests/ACI-0256.json` | ✅ | — |
| `output/playwright/aci-0256/load-and-run-get-only.cjs` | ✅ | — |

所有预期文件均存在，ACI-0254 文件未混入。

## 3. 验收标准核验（证据文件静态确认）

| 验收标准 | 证据 | 状态 |
|---|---|---|
| `CLINIC_ERP_TENANT_ID = CLN-PROD-001` | 证据第 2 节对齐表 | ✅ |
| `CLINIC_ERP_CLINIC_ID = CLN-MAIN-001` | 证据第 2 节对齐表 | ✅ |
| Integration 镜像 digest 对齐前后相同 | `sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da` | ✅ |
| `GET /v1/billing/service-items` 不再 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH` | HTTP 200 / `BILLING_ERROR_CODE=none` | ✅ |
| 公网 80/443 保持 DROP | 证据第 3 节健康与边界 | ✅ |
| 停在 `AWAITING_VALIDATION` | WorkItem status / 交接状态 | ✅ |
| 下游写入为零（`dispense_verification / stock_posting / billing_charge = 0`）| 证据第 5 节只读对账 | ✅ |

## 4. 新 FEFO 失败关闭面静态确认

对齐后 FEFO 从 `INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED`（时区门）前移到 `UNIT_CONVERSION_NOT_ESTABLISHED`（单位换算门），这是已知的第二道独立失败关闭面，在本授权范围外不修复：

- `dispensing.ts:440`、`dispensing.ts:330`、`dispensing.ts:516/632` 均定义 `UNIT_CONVERSION_NOT_ESTABLISHED`
- `domain/dispensing.ts:157/330/516/632`、`domain/inventory-batch-read-model.ts:226-408` 多处定义
- 时区阻断已解除（证据第 4 节第 57 行明确说明：前序时区阻断在本轮映射对齐后不再出现）

## 5. 治理检查

| 检查 | 结果 |
|---|---|
| `validate:agent-governance` | PASS（agents=13, schemas=5）|
| `validate:work-items` | PASS |
| `validate:handoffs` | PASS（tasks=129）|
| `scan:sensitive-logs` | PASS |
| Playwright helper `node --check` | PASS（1 文件）|
| 定向 Prettier（6 个关键文件）| PASS |
| ACI-0254 未混入 ACI-0256 范围 | PASS（完全分离）|

## 6. 未验证边界

- 实机 env 值与镜像 digest 本轮未独立登录服务器重算（基于实施者脱敏申报，无访问服务器权限）
- FEFO 单位换算阻断须另行授权修复
- 未执行发药核验、库存过账、收费、支付或完成接诊
- 不是完整 P0 `E2E-VERIFIED`，不是 `PRODUCTION-READY`；`GO_LIVE_WITHHELD` 继续有效

## 7. 合入授权来源

本复核通过后，项目所有者在本次对话中已授权「复核 ACI-0256，如果通过就授权合入」，此为合入的最终验收依据（`AP-025601`）。
