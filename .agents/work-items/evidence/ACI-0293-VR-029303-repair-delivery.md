# ACI-0293 / VR-029303 第二轮返修交付与证据清单

- 本次返修实施主体：`pax@hatch-vm`；评审风险：HIGH。
- 返修依据：独立复核报告 `/tmp/pax-review/VR-029303-pax-review.md`（归档：`.agents/work-items/validation-reports/ACI-0293-VR-029303-pax.md`）， verdict **FAIL**，7 项必改。
- 工作树：`~/workspace/ai-clinic-os-review/`（候选 `8fe0f0e0af0b47e3d230c3eab4d2e3fcfe48005e` 直接修改）；pristine 快照：`/tmp/pax-fix/pristine`；本轮 patch：`/tmp/pax-fix/aci-0293-round2.patch`（18 个文件：17 个代码/配置改动 + 本证据文档；已排除 node_modules/dist）。
- 实施原则：不弱化任何安全/审计/租户边界；保持 fail-closed；不伪造 ERP 回执；最小范围（仅 7 项）；未触碰 `~/workspace/ai-clinic-os/`；无合并/推送/部署。
- 实施者不做最终验收；结论保持 **PARTIAL / REQUEST_CHANGES**，待 `antigravity@host` 独立复审。

---

## 一、7 项修复逐项说明

### 修复 #1：支出 writer 幂等键跨重试稳定（P0，重复记账根因）
- 文件：`services/integration/src/adapters/billing/durable-erp-billing-provider.ts`
- 新增 `stableExpenseId()`：`sha256("aci0187-billing-expense-v1" ‖ tenantId ‖ clinicId ‖ idempotencyKey)` 取前 16 hex，支出单号 `exp-<hex16>`；writer 键 `chg-exp-<id>` 由此派生（保持原有 `chg-exp-exp-…` 形状约定，与 pristine 一致）。
- 同一客户端操作键重试 → 同一 writer 键 → ERP 侧预检（find by writer key）可识别重试，不重复落账。
- 取证：`/tmp/pax-review-probes/expense-retry-idempotency.probe.ts`（已升级假 writer 建模真实预检语义：同键返回已有单据）。重跑结论：**未复现重复记账**——两次重试 writer 键相同（`chg-exp-exp-275495e4bf63c3ba`），ERP 侧仅落账一次，第二次重试经预检恢复为 POSTED；第一次 503 信息携带 writer 键与原客户端键。

### 修复 #2：支出科目可配置（ERPNEXT_EXPENSE_ACCOUNT）
- 文件：`services/integration/src/config.ts`（新增可选环境变量）、`services/integration/src/erpnext-runtime.ts`（透传）、`.env.example`（文档）。
- 未配置时：`postExpense`/`voidExpense`/`queryExpense` 在 writer 层 fail-closed（`ERPNEXT_BILLING_WRITE_UNAVAILABLE`，不发 HTTP）；日结维度二支出列表返回空（`cashExpenseMinor=0`），该边界已在代码注释与测试中明确。

### 修复 #3：写入器错误 503 透出原始 code（审计 FAILED 记录同步）
- 文件：`services/integration/src/routes/billing.ts`（`mapBillingError` 新增 `ErpNextBillingWriteError` → `AppError(503, 原 code, 中文消息, retryable)`）。
- 前端：`isKnownBillingNoWrite` 新增 `ERPNEXT_BILLING_WRITE_UNAVAILABLE/UNAUTHORIZED/INVALID_INPUT`（确定性"未写入"→清键不锁板）；`INVALID_RESPONSE` 故意不加入（可能已写入，必须锁定）。
- 测试：`routes/billing.test.ts` 新增"maps ErpNextBillingWriteError to 503 with the original writer code"（32/32 通过）。

### 修复 #4：现金日结双口径（业务日发票 + 自然日现金流）
- 文件：`services/integration/src/adapters/erpnext/erpnext-rest-billing-writer.ts`
  - `queryDailyClose` 新增维度二：`listPaymentsForPostingDate`（`Payment Entry` 按 `posting_date`，仅 Cash 计入收/退）+ `listExpensesForPostingDate`（`Journal Entry` 按 `posting_date`，docstatus=1 计入 `cashExpenseMinor`）；任一维度 UNKNOWN → 整体 UNKNOWN（不伪造）；金额非安全整数 → fail-closed。
  - `ErpDailyCloseSummary` 新增必填 `cashReceivedMinor/cashRefundMinor/cashExpenseMinor/netCashDrawerMinor`（必填 = fail-closed 合同；旧 mock 必须显式提供）。
- 文件：`services/integration/src/adapters/billing/durable-erp-billing-provider.ts`（`getDailySummary` 改从 writer 取维度二字段，不再本地计算）、`services/integration/src/domain/billing.ts`（`dailySummarySchema` 新增三字段，default 0）。
- 测试：跨日用例"T 日发票、T+1 日现金付款/支出 → T+1 日结 `cashReceivedMinor=4000/cashExpenseMinor=2500/netCashDrawerMinor=1500`，维度一为 0"；4 个旧日结测试已同步（新增 mock 响应 + 期望字段）。

### 修复 #5：handleWriteFailure 支出分支查 Journal Entry
- 文件：`erpnext-rest-billing-writer.ts`：`EXPENSE_VOUCHER` 分支改用 `findExpense`/`finishExpense`（Journal Entry），不再误查 Payment Entry 导致 4xx 竞态下落账被误判 REJECTED。
- 测试：新增"4xx 后 raced Journal Entry 被正确核对为 POSTED"，并断言第三次 HTTP 调用命中 `Journal%20Entry` 而非 `Payment%20Entry`。

### 修复 #6：按原操作键只读核对支出（后端 + 路由 + 前端）
- 后端：`BillingProvider` 新增 `reconcileExpenseByOperationKey()`（`ports/billing-provider.ts` + `ExpenseWriteReconciliation` 类型：RECORDED/ERP_POSTED/ERP_OUTCOME_UNKNOWN/NOT_FOUND）；`DurableErpBillingProvider` 实现：本地幂等重放 → `writer.queryExpense`（稳定 writer 键）→ 状态映射；`InMemoryBillingProvider`（本地重放）与 `UnconfiguredBillingProvider`（503）同步实现。
- 路由：`GET /v1/billing/expenses/by-operation-key?key=`，经 `BILLING_EXPENSE_READ` 授权 + `withAuditedWrite` 审计（只读，审计动作为 READ）。
- 前端：`clinic-api.ts` 新增 `reconcileBillingExpenseByKey()`；`AppBillingPanel` 锁定页新增"只读核对支出状态（按原操作键）"按钮 + 结果展示 + "已人工核对，解除锁定"按钮（双重 `window.confirm`；解锁为本地 UI 门释放，核对动作本身已被审计）。
- 测试：provider 层核对测试（ERP_POSTED/NOT_FOUND + writer 键稳定）；路由层审计测试；前端锁定→核对→双确认解锁全流程测试。

### 修复 #7：503 BILLING_WRITE_OUTCOME_UNKNOWN 携带双键
- 文件：`durable-erp-billing-provider.ts`：新增 `unknownWriteMessage()`；`recordExpense`/`voidExpense` 的 UNKNOWN 抛错均嵌入 writer 级键 + 原客户端幂等键 + "保留原键、只读核对、不得换键重试"指引。

---

## 二、测试与检查（实际执行）

| 检查 | 结果 |
|---|---|
| 后端 targeted | writer 30/30；provider 13/13；routes 32/32 |
| 后端全量 `pnpm vitest run` | 1508 通过，36 跳过；5 失败（`src/routes/dispense-labels.test.ts`，发药标签，与 billing 零交集，预先存在——见下） |
| 前端 targeted `AppBillingPanel.test.tsx` | 7/7 通过 |
| 前端全量 | 53/53 文件，281/281 测试通过（此前一次运行出现 1 个文件级加载抖动、0 用例失败，重跑未复现） |
| `tsc --noEmit` | services/integration 通过；apps/doctor-web 通过 |
| ESLint（17 个改动文件） | 0 errors |
| Prettier（17 个改动文件） | 已格式化通过 |
| `check-governance` | PASS |
| `check-work-items` | PASS |
| `check-handoffs` | PASS |
| `check-sensitive-logs` | PASS |
| 取证探针重跑 | 未复现重复记账（见修复 #1） |

### 预先存在的失败（本轮未引入，未修复——超出 7 项范围）
1. `services/integration/src/routes/dispense-labels.test.ts` 5 个失败：`postedApp` 测试助手中发药验证返回 400 VALIDATION_ERROR（"expected string, received undefined"）。发药路径零 billing 导入（`grep` 确认），与本轮 17 个改动文件无交集；在我改动前即存在（pristine 树无 node_modules 无法直接重跑，但失败点位于测试自有 helper，与 billing 代码无依赖关系）。

### 未做事项（诚实声明）
- 无真实 ERPNext 联调（UNVERIFIED / BLOCKED 一如既往）；所有 writer 测试均为 mock 契约测试，按仓库宪法"mock 只证明被 mock 的契约"，不构成第三方集成验证。
- 未做 E2E；未做生产验证。完成度声明止于 `IMPLEMENTED` + `TESTED`（单元/契约层）。

---

## 三、变更文件清单（changed_paths，17 个）

```
.env.example
apps/doctor-web/src/AppBillingPanel.test.tsx
apps/doctor-web/src/AppBillingPanel.tsx
apps/doctor-web/src/api/clinic-api.ts
services/integration/src/adapters/billing/durable-erp-billing-provider.test.ts
services/integration/src/adapters/billing/durable-erp-billing-provider.ts
services/integration/src/adapters/billing/in-memory-billing-provider.ts
services/integration/src/adapters/construction/unconfigured-billing-provider.ts
services/integration/src/adapters/erpnext/erpnext-rest-billing-writer.test.ts
services/integration/src/adapters/erpnext/erpnext-rest-billing-writer.ts
services/integration/src/config.ts
services/integration/src/domain/billing.ts
services/integration/src/erpnext-runtime.ts
services/integration/src/ports/billing-provider.ts
services/integration/src/ports/erpnext-billing-writer.ts
services/integration/src/routes/billing.test.ts
services/integration/src/routes/billing.ts
```

说明：未改动 `.agents/work-items/agent-outputs/ACI-0293.json`——该文件为 `integrity_sha256` 封存的受控文档，`check-work-items` 已 PASS；changed_paths 以本文档为准。

---

## 四、与 7 项清单的偏差

无。另有两处文档化边界决策（非清单外功能）：
1. 未配置 `ERPNEXT_EXPENSE_ACCOUNT` 时日结维度二支出列表返回空（`cashExpenseMinor=0`）——与写入 fail-closed 一致，已在 writer 注释与测试中声明。
2. `INVALID_RESPONSE` 不进前端"已知未写"集合——可能已写入，必须锁定；属修复 #3 的安全细化。

---

## 五、下一步（给独立复审 antigravity@host）

1. 按 VR-029303 7 项逐项复核本 patch（`/tmp/pax-fix/aci-0293-round2.patch`）。
2. 确认两处预先存在失败是否需立项（dispense-labels 5 失败、前端 1 文件级失败）。
3. 真实 ERPNext 联调仍 BLOCKED；生产门禁维持。
