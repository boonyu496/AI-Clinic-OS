# ACI-0295 / VR-029505 返修交付记录（Candidate R6 — 方案 B 权威核验与处置回执全面闭环）

- **实施主体**：`antigravity@host`（接管并执行用户授权的方案 B）；基线 Candidate：`bcad27635b48b85e9ed8629413e15e6e7cb9b11a`；直接 Parent：`99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`。
- **审批主体**：`project_owner@ai-clinic-os`；**独立复核主体**：交由其他 AI（如 `copilot@host` 或 `codex@host`）独立复核（严禁实施主体自签验收）。
- **性质**：Candidate R6 交付实施证据；ACI-0295 保持 `AWAITING_VALIDATION`，生产门禁 `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持有效。

---

## 1. 阻断项修复与方案 B 实施详情

### F0 / F3 — 前置验证证据保真与全量 git diff --check
1. 新增 `.agents/work-items/evidence/ACI-0294-VR-029404-review/.gitattributes`，配置 `* -text -whitespace`，锁定原始 LF 字节并作为不可变二进制证据处理；
2. 递归扫描受控 JSON 中声明的 26 个 `repo://` 引用，包括前置 `pnpm-install.txt`（`93e5f6e92a379656c7c4d9dc2601cc670b2c366e983bffc8b7244a89e6992191`），26/26 匹配；
3. 全量 `git diff --check` 完全干净通过，消除所有 EOF 空白问题。

### F1 — 杜绝伪匹配与伪回执，建立五类纸单基于真实权威事实的核验契约（方案 B）
1. 彻底删除任何 ID 前缀、UUID 格式或本地哈希兜底；严禁本地生成的 ID 冒充官方回执；
2. 扩充 `DefaultAuthoritativeVerifierOptions` 契约，支持各业务领域专属权威端口：
   - `PAPER-VISIT`：通过 `ClinicalGateway.getEncounter` 精确核验就诊记录及患者归属，颁发 `fhir:Encounter/${id}`；
   - `PAPER-RX`：通过 `PrescriptionDraftRepository.findDraft` 核验真实处方草稿且状态必须为已签署（`SIGNED`），核对患者归属，颁发 `fhir:MedicationRequest/${id}`；
   - `PAPER-CHARGE`：通过 `BillingProvider.getCharge` 核验真实收费记录且状态必须为已过账（`POSTED`），租户、诊所与患者一致，颁发 `erp:BillingCharge/${id}`；
   - `PAPER-DISPENSE`：通过 `DispenseVerificationRepository` / `StockPostingRepository` 核验发药核验或扣库事实，核实必须为已过账/已扣库（`POSTED` / `stockMutated`），颁发 `erp:StockEntry/${id}` 或 `fhir:MedicationDispense/${id}`；
   - `PAPER-RECONCILE`：通过 `BillingProvider.getDailySummary` 核验指定业务日期的日结汇总记录真实存在，颁发 `erp:DailyClose/${date}`；
3. 依赖缺失、查无记录、查询异常、跨范围或状态未签署/未过账一律返回未匹配（`matched: false`），不颁发回执；
4. 在组合根 `services/integration/src/server.ts` 中完成各领域权威端口的装配。

### F2 — 差异处置真实查证与回执闭环
1. 实现 `verifyResolution`：
   - `FORMAL_CORRECTION_FILED`：必须经上述专属权威端口反查权威事实源，事实存在且状态有效（已签发、已过账、已扣库）才颁发 `corr:${officialReceiptId}` 正式更正回执；查无正式更正事实则拒绝（`verified: false`）；
   - `OVERWRITE_DENIED`：必须经权威端口查证原电子记录真实存在，才颁发驳回覆盖裁决回执 `adjudication:deny-overwrite:${officialReceiptId}`；若原电子记录不存在则拒绝；
   - `PAPER_VOIDED`：作废纸质单据并生成可审计的作废凭证 `audit:void:${paperDocType}:${paperSerialNo}`；
2. 未配置任何权威端口时，`verifyResolution` 保持未定义（路由层抛出 503 `AUTHORITATIVE_RESOLUTION_UNCONFIGURED`，差异保持开放）。

---

## 2. 执行与验证记录

- **单元测试**：`services/integration/src/adapters/stop-write/default-authoritative-reconciliation-verifier.test.ts` 14/14 tests 全部 PASS，覆盖 5 类纸单正反例及处置核验正反例；
- **停写定向测试**：stop-write 5 个文件（42 tests）全部 PASS：
  - `default-authoritative-reconciliation-verifier.test.ts` (14 passed)
  - `stop-write-latch.test.ts` (6 passed)
  - `stop-write-repository.test.ts` (6 passed)
  - `routes/stop-write.test.ts` (15 passed)
  - `app-stop-write-drill.test.ts` (1 passed)
- **代码规范与格式**：
  - `npx eslint` 检查通过（0 error, 0 warning）；
  - `npx prettier --check` 格式检查通过；
  - `git diff --check` 完全干净通过；
- **类型检查**：`corepack pnpm typecheck` 全工作区 5/5 项目通过（0 类型错误）；
- **治理四检**：`validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs` 4/4 PASS。

---

## 3. 安全边界与交接

1. **主体分离**：`antigravity@host` 作为方案 B 修复实施方，严禁自签验收报告；
2. **冻结交付**：本变更作为 Candidate R6 提交，交付由非实施方独立复核人（如 `copilot@host` 或 `codex@host`）进行独立技术复核；
3. **门禁声明**：工单 ACI-0295 保持 `AWAITING_VALIDATION`，`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格生效。
