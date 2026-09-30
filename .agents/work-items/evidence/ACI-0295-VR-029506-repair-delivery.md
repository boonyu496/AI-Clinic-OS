# ACI-0295 / VR-029506 返修实施记录（Candidate R7 契约闭环）

- 实施者：`antigravity@host`；基线 Parent：`6c0a4a8aa4b22f54a7fa915d8651e9abd7295d67`；工作包：`G1-05-D / OPS-PAPER-01`。
- 依据：用户对 VR-029506 复核结论批准执行“方案 b：结构化纸单业务明细逐字段核验与正式权威事实源契约闭环”，并正式下达“授权实施”指令。
- 本记录是 Candidate R7 返修交付自测证据，保留 VR-029506 的 `FAIL / REQUEST_CHANGES` 历史；不是独立复核、owner acceptance 或生产放行。

## 核心阻断问题解决与闭环落实

### 1. F0 原件字节与引用哈希修复
- `ACI-0294-VR-029404-review/pnpm-install.txt` 恢复 CRLF 原始字节，SHA-256 为 `93e5f6e92a379656c7c4d9dc2601cc670b2c366e983bffc8b7244a89e6992191`；
- 所有受控 JSON（`ACI-0295.json`、`agent-outputs/ACI-0295.json`、`task-requests/ACI-0295.json` 等）中的 27 个嵌套 `repo://` 引用全部经校验保持 27/27 精确匹配；
- 治理检查脚本与哈希自检脚本均通过。

### 2. F1 结构化纸单业务明细扩充（Schema & Domain Contracts）
- 新建迁移文件 `services/integration/migrations/0067_paper_reconciliation_business_details.sql`，在 `paper_reconciliation_records` 表中增加 `business_details`（JSONB）、`correction_reference_id`（TEXT）、`adjudication_reason`（TEXT）；
- 在 `domain/stop-write-latch.ts` 中定义 `paperBusinessDetailsSchema`，支持 5 类单据的结构化明细：
  - `PAPER-VISIT`: `chiefComplaint`、`vitalSignsSummary`、`physicianSignature`；
  - `PAPER-RX`: `lines` 数组（`drugCode` / `catalogItemId`、`quantity`、`dosageInstruction`）、`physicianSignature`；
  - `PAPER-CHARGE`: `items` 数组（`itemId`、`quantity`、`amountCents`）、`totalAmountCents`、`settledAmountCents`；
  - `PAPER-DISPENSE`: `lines` 数组（`drugCode`、`batchNumber`、`quantity`）、`dispensedAt`、`secondaryChecker`；
  - `PAPER-RECONCILE`: `targetDate`、`expectedTotalCents`、`actualSettledCents`、`reconciledBy`。
- 在 `ports/stop-write-latch-repository.ts`、`database/stop-write-repository.ts` 与 `adapters/stop-write/in-memory-stop-write-repository.ts` 中完整支持存储与映射。

### 3. F2 权威事实源接入与逐字段核验（No Pseudo-Receipts）
- `DefaultAuthoritativeReconciliationVerifier` 恢复并接入 5 大核心业务事实源：
  - `EncounterReadPort`：核验主诉、患者、就诊状态（`in-progress` / `finished`）；
  - `PrescriptionDraftRepository`：核验患者、处方状态、药品行编码与基准数量；
  - `ChargePricingGateway`：核验账单已清算状态（`paid` / `posted` / `completed`）与金额分；
  - `StockPostingRecordRepository`：核验已提交出库单、批次号与扣减基准数量；
  - `BillingReconciliationGateway`：核验日结实收金额分（`reconciledCashAmountCents`）。
- 仅在事实源可查且生成正式外部资源 ID（`fhir:...` / `erp:...`）时颁发权威回执；若字段比对不符、未配置事实源或未生成外部 ID，则严格 Fail-Closed 并保留差异，严禁以本地 Integration 投影伪造正式回执。

### 4. F3 真实更正写入凭证与适格裁决核查（Resolution Enforcement）
- `verifyResolution` 拒绝无事实源配置的伪处置（返回 503 Fail-Closed）；
- 针对更正重走链条：查实 `correctionReferenceId` 在正式事实源中可读回，且出具该更正资源的正式权威回执；
- 针对作废与裁决：查验具备医生/药师等适格角色，且必须提供 $\ge 10$ 字符专业裁决理由（`adjudicationReason`）；
- 会签与解除停写前调用 `requireCurrentAuthorityReadback` 严密读回权威核验，阻断任何脱嵌或历史伪回执放行。

### 5. 测试验证结果
- 全工作区类型检查：`corepack pnpm typecheck`（5 个项目）全部 0 errors 通过；
- ESLint 检查：修改文件全部 0 errors, 0 warnings 通过；
- 单元测试与端到端演练：
  - `default-authoritative-reconciliation-verifier.test.ts`：26 项逐字段比对、状态校验、Fail-Closed、更正裁决测试全部 PASS；
  - `stop-write.test.ts`：56 项路由与生命周期演练全部 PASS（包含端到端金额差异标记、金额修正匹配、医生会签、解除停写生命周期闭环）；
  - 全套 integration 自动化测试 213 files, 1595 tests 全部 PASS。

## 生产与环境边界声明
- **软件契约与逻辑验证**：已在软件层面完整建立结构化纸单契约、逐字段权威比对、正式回执闭环与全生命周期双签解除演练。
- **物理与生产边界（UNVERIFIED）**：物理打印机实物出纸、纸质留样归档以及跨网络生产环境真实 Medplum/ERPNext 集群联调仍处于 `UNVERIFIED`，严格受 `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 门禁约束。
- **交付状态**：本任务保持 `AWAITING_VALIDATION`，等待下一任 AI 独立复核（VR-029507），严禁实施者自签验收。
