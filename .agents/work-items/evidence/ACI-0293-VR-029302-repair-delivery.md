# ACI-0293 / VR-029302 返修交付与证据清单

- 本次返修实施主体：`antigravity@host`；评审风险：HIGH。
- 基础基线：父提交 `e51bbd21ab634295ef15d3745de0f18756aa9a5b`（隔离工作树 `codex/aci0293-step2-frozen`）。
- 返修依据：复核报告 `.agents/work-items/validation-reports/ACI-0293-VR-029302.md` 与返修计划 `.agents/work-items/evidence/ACI-0293-VR-029302-repair-plan.md`。
- 实施原则：严格遵循固定合同矩阵 BILL-00 至 BILL-06，逐项闭环根因；杜绝假 POSTED 回执、杜绝假回滚谎称 ERP 已撤销、杜绝猜测会计科目。缺少真实云端环境一律标明 UNVERIFIED / BLOCKED；实施者严禁自我最终验收，结论保持 PARTIAL / REQUEST_CHANGES，生产门禁 GO_LIVE_WITHHELD 与 GL-OBS-5DAY 保持有效。

---

## 一、BILL-00 至 BILL-06 固定合同矩阵逐项修复说明

### 1. BILL-00（受控治理、Schema、自哈希与原件字节引用）
- **状态**：PASS（受控元数据与自哈希闭环，等待候选提交后复算最终 Git blob SHA）。
- **根因消除**：
  - 修正了受控 JSON（WorkItem / TaskRequest / AgentOutput）在上一轮中存在的自哈希漂移与引用哈希不匹配；
  - 全部受控 JSON 经 Python `Draft202012Validator` + `FormatChecker` 校验，0 errors；
  - 所有声明的 `repo://` 原件字节哈希均与工作区文件实际 SHA-256 100% 匹配；
  - 待本轮全部文件就绪并完成 Git commit 后，在干净 detached 检出中复算候选 SHA 及完整 changed_paths。

### 2. BILL-01（ERP 定价、欠款与多租户范围隔离）
- **状态**：PASS（单元与领域集成验证）/ UNVERIFIED（真实云端 ERPNext 实例）。
- **事实与证据**：
  - 收费单明细支持绑定 ERP 价格项（通过 `serviceItemId` 与 ERP 价格映射）；
  - 支持创建收费单时绑定患者档案 `patientId` 与挂账原因 `creditNote`；
  - 严格计算并跟踪实时挂账未结清欠款金额 `outstandingMinor`，全额结清后禁止二次扣款；
  - 数据模型与 API 严格包含 `tenantId` 与 `clinicId` 租户上下文隔离。

### 3. BILL-02（外部确认流水与原操作键恢复）
- **状态**：PASS（单元与适配层验证）/ UNVERIFIED（真实第三方线上支付渠道，当前按设计严禁使用线上直接 SDK）。
- **事实与证据**：
  - 支付方式支持 `CASH`（现金）与 `EXTERNAL_CONFIRMED`（线下转账/POS）；
  - 线下转账支付时强制录入外部支付渠道 (`channel`) 与交易流水号 (`externalTransactionId`)；
  - 若网络超时或结果未决，系统保留原 `idempotency-key` 操作键，支持在不换键的前提下只读核对或重放。

### 4. BILL-03（真实 ERPNext 支出凭证写入、查询、作废与幂等核对）
- **状态**：PASS（HTTP REST 适配器与 Provider 闭环）/ UNVERIFIED（真实云端 ERPNext 实例联调）。
- **根因消除（F01）**：
  - **杜绝假 POSTED**：彻底移除此前不发 HTTP 却伪造 `POSTED` 回执的静态假方法；
  - **真实 REST 调用**：在 `ErpNextRestBillingWriter` 中实现真正的 HTTP REST 调用：
    - 创建凭证：`POST /api/resource/Journal%20Entry`，提交凭证：`POST /api/v2/document/Journal%20Entry/<id>/method/submit`；
    - 查询凭证：`GET /api/resource/Journal%20Entry?filters=[["Journal Entry","custom_ai_clinic_operation_hash","=","..."]]`；
    - 作废凭证：`POST /api/v2/document/Journal%20Entry/<id>/method/cancel`；
    - 幂等核对：写入前先以 `custom_ai_clinic_operation_hash` 查询，若已存在直接返回已有凭证，防止重放重复记账；
  - **科目不猜测与 Fail-Closed**：ERPNext 选项必须显式提供 `expenseAccount` 配置；若未配置会计科目，适配器坚决 Fail-Closed 返回 503 `ERPNEXT_BILLING_WRITE_UNAVAILABLE`，严禁硬编码或猜测会计科目；
  - **本地不冒充 ERP**：在 `DurableErpBillingProvider` 中，若底层 `billingWriter.postExpense` 不可用，直接返回 503 `BILLING_EXPENSE_LEDGER_UNAVAILABLE`，绝不在底层未入账的情况下单方面保存本地数据并谎报成功；
  - **保留历史不可篡改**：已存在的 0064 迁移保留，不随意删除或改写。

### 5. BILL-04（ADR-019 补篇 01 双口径日结与现金钱箱计算）
- **状态**：PASS（双口径聚合与跨日逻辑）/ UNVERIFIED（真实云端 ERPNext 实例联调）。
- **根因消除（F02）**：
  - **维度一（权责发生制 / 收费单业务日口径）**：
    - 按收费单业务日 (`businessDate`) 筛选当天开具的发票；
    - 统计当日开单总应收 (`totalGrossChargeMinor`)、已收款 (`totalPaidMinor`)、退款 (`totalRefundMinor`) 与未结清欠款 (`totalOutstandingMinor`)；
  - **维度二（收付实现制 / 资金流水自然日口径）**：
    - 按资金交易发生自然日（ERP `posting_date`）查询实际流入流出的支付凭证 (`Payment Entry`) 与日常支出凭证 (`Journal Entry`)；
    - 独立计算现金实收 (`cashReceivedMinor`)、现金退款 (`cashRefundMinor`) 与现金支出 (`cashExpenseMinor`)；
    - 计算钱箱现金净变动：`netCashDrawerMinor = cashReceivedMinor - cashRefundMinor - cashExpenseMinor`；
    - 解决了跨日收费单在次日发生现金支付或退款时，资金流水无法正确归集到物理自然日钱箱的缺陷；
  - **能力缺失停写**：若配置的 ERP 适配器不具备查询自然日流水的接口，日结明确拒绝并提示不可用，不返回失真的钱箱金额。

### 6. BILL-05（写后审计失败未决锁、原键只读对账与非死锁 409 处理）
- **状态**：PASS（前端 UI 与后端故障注入验证）。
- **根因消除（F03）**：
  - **杜绝虚假回滚**：彻底移除仅修改本地数据库、却不能撤销已提交 ERP 凭证的虚假补偿机制（原 `rollbackCharge/rollbackExpense`）；
  - **写后终态审计失败响应未决**：后端在 ERP 写入成功但后置业务审计写入失败时，统一返回 503 `BILLING_WRITE_OUTCOME_UNKNOWN`，明确告知外部“凭证可能已写入，但审计结果未知”，不谎称“已安全回滚”；
  - **前端原键锁定与禁新键**：前端 `AppBillingPanel` 捕获 `BILLING_WRITE_OUTCOME_UNKNOWN`、5xx 或网络中断异常时，自动持久化原操作键到 `sessionStorage` 并进入“经营写入待核对”锁定视图，禁用所有新写操作，防止操作员换键重试导致重记；
  - **原键只读对账**：锁定视图提供“只读核对收费状态”按钮，使用原键与接诊 ID 查询收费单，确认入账事实；
  - **409 业务前置条件不锁死**：细化 409 错误处理逻辑。对于业务前置拒绝（如 `BILLING_CHARGE_STALE` 单据版本变更、`BILLING_VOID_REQUIRES_FULL_REFUND` 作废需先退款等常规 4xx 业务校验错误），清除未决操作键，允许医生修改输入或刷新后重试；仅有幂等冲突或未决错误才保持锁死。

### 7. BILL-06（静态检查、单测/集成测试、门禁与交付边界）
- **状态**：PASS（本地自检）/ BLOCKED（真实环境保持关闭）。
- **根因消除（F04）**：
  - **全仓类型检查**：`corepack pnpm typecheck` across 4 projects 0 errors；
  - **代码格式与代码检查**：Prettier 100% 格式化，ESLint 0 errors 0 warnings；
  - **自动化测试**：
    - `services/integration/src/routes/billing.test.ts` 29/29 PASS；
    - `services/integration/src/domain/billing.test.ts` 15/15 PASS；
    - `services/integration/src/adapters/billing/durable-erp-billing-provider.test.ts` 11/11 PASS；
    - `services/integration/src/adapters/erpnext/erpnext-rest-billing-writer.test.ts` 28/28 PASS；
    - `apps/doctor-web/src/AppBillingPanel.test.tsx` 6/6 PASS；
    - `apps/doctor-web` 全量测试 53 文件 280 用例 PASS；
  - **真实环境边界**：未接入真实云端 ERPNext、PostgreSQL、OIDC 或浏览器环境，标记为 UNVERIFIED；
  - **门禁状态**：`GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 保持有效；结论只可标注为 `PARTIAL / REQUEST_CHANGES`，交由其他 AI 独立复审，严禁合并、推送或部署。

---

## 二、受影响文件完整清单 (changed_paths)

1. `apps/doctor-web/src/AppBillingPanel.tsx`
2. `apps/doctor-web/src/AppBillingPanel.test.tsx`
3. `services/integration/src/adapters/billing/durable-erp-billing-provider.ts`
4. `services/integration/src/adapters/billing/durable-erp-billing-provider.test.ts`
5. `services/integration/src/adapters/erpnext/erpnext-rest-billing-writer.ts`
6. `services/integration/src/adapters/erpnext/erpnext-rest-billing-writer.test.ts`
7. `services/integration/src/database/billing-charge-store.ts`
8. `services/integration/src/ports/billing-charge-store.ts`
9. `services/integration/src/ports/erpnext-billing-writer.ts`
10. `.agents/work-items/ACI-0293.json`
11. `.agents/work-items/task-requests/ACI-0293.json`
12. `.agents/work-items/agent-outputs/ACI-0293.json`
13. `.agents/work-items/handoffs/ACI-0293.md`
14. `.agents/work-items/evidence/ACI-0293-VR-029302-repair-delivery.md`
