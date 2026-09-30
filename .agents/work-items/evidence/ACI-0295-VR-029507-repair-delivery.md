# ACI-0295 / VR-029507 返修实施记录（Candidate R8 强核验与权威证据闭环）

- 实施者：`antigravity@host`；基线 Parent：`99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`；工作包：`G1-05-D / OPS-PAPER-01`。
- 依据：用户指令“继续修复”，针对第七轮独立技术复核报告 `VR-029507`（结论：`FAIL / REQUEST_CHANGES`，Candidate `01c863be33321bdb09913d0b69a2073dbb1b32d9` 未获技术放行）执行全面返修（Candidate R8）。
- 本记录是 Candidate R8 返修交付自测证据，保留 VR-029507 的 `FAIL / REQUEST_CHANGES` 历史；不是独立复核、owner acceptance 或生产放行。

## 核心阻断问题解决与闭环落实

### 1. F1 结构化纸单业务明细强核验（OPS-295-03，杜绝缺字段通过）
- **前端强类型采集与透传**：在 `apps/doctor-web/src/api/clinic-api.ts` 与 `apps/doctor-web/src/workspace/PaperContinuityPanel.tsx` 中定义并导出完整的强类型 `PaperBusinessDetails`，在表单中完整采集并必填透传 5 类纸单业务明细（接诊主诉体征与医生手签、处方药品行规格与用法、收费项目分金额、发药批号与基准扣减数量、日结实收金额分）；
- **后端 Fail-Closed 判定**：在 `domain/stop-write-latch.ts` 与 `adapters/stop-write/default-authoritative-reconciliation-verifier.ts` 中建立强规则，缺失、不全或任何字段不吻合一律判定为 `DISCREPANCY_FLAGGED`（`matched: false`），严禁颁发官方回执，严禁仅凭单据 ID 标记 `MATCHED`；
- **逐行双向严格比对**：
  - `PAPER-VISIT`：核对主诉、体征与医生手签，核验同患者与有效状态；
  - `PAPER-RX`：逐行双向比对行数、药品编码、整数数量、用法字符串；
  - `PAPER-CHARGE`：逐项与总金额、实收金额分逐分严格比对，明细数量与金额不符立即标记差异；
  - `PAPER-DISPENSE`：逐行核对批号与整数基准扣减数量，必须有二次核对人；
  - `PAPER-RECONCILE`：逐分核对日结金额与实收金额。

### 2. F2 外部权威凭单回执（OPS-295-03，杜绝本地投影/拼接伪造回执）
- 外部事实查无、未决或缺少正式凭证（如无 Medplum 官方 MedicationRequest、无 ERP 外部销售发票单号 `ACC-SINV-...`、无出库凭单号、无正式 POSClosingEntry 单号）时一律保留差异；
- 严禁将本地 charge ID、草稿 ID 或拼接日期字符串作为官方回执；仅在真实取得正式凭单编号时出具受控命名空间权威回执（`fhir:MedicationRequest/...`、`erp:SalesInvoice/...`、`erp:StockEntry/...`、`erp:POSClosingEntry/...`）。

### 3. F3 严格处置与防伪受控链（OPS-295-04，杜绝自证处置）
- **Schema 强校验**：`resolveDiscrepancySchema` 增加 `.superRefine`，强制校验 `FORMAL_CORRECTION_FILED` 必须传非空 `correctionReferenceId`，`OVERWRITE_DENIED` 与 `PAPER_VOIDED` 必须传不少于 10 个字符的专业裁决理由（`adjudicationReason`）；
- **跨患者与诊所边界拦截**：`verifyResolution` 严格查验更正单所属患者一致性（`patientId === expectedPatientId`，跨患者严格拦截）、诊所范围一致性、原单排除、外部生效事实；
- **防伪受控回执**：作废与拒绝覆盖生成单据绑定的防伪受控回执（`rcpt-void:TYPE:SERIAL:hash` / `rcpt-adjudicate:TYPE:SERIAL:hash`），杜绝任意填理由自证。

### 4. 测试验证结果
- 全工作区类型检查：`corepack pnpm typecheck`（5 个项目）全部 0 errors 通过；
- ESLint 检查：修改文件全部 0 errors, 0 warnings 通过；
- 差异与空白检查：`git diff --check` 全部 0 空白错误通过；
- 单元测试与端到端演练：
  - `default-authoritative-reconciliation-verifier.test.ts`：全套正向与对抗负例测试全部 PASS（覆盖缺字段拦截、无外部凭单拦截、行数数量不符拦截、金额差 1 分拦截、跨患者更正拦截、自证作废拦截）；
  - `stop-write.test.ts`：17/17 测试全部 PASS；
  - `app-stop-write-drill.test.ts`：停写、423 拦截、只读补录、更正处置、医生会签、解除停写演练全部 PASS；
  - 全套 integration 自动化测试：213 files, 1599 tests 全部 PASS；
  - Doctor Web 前端测试：54 files, 285 tests 全部 PASS（含 PaperContinuityPanel 4/4）。

## 生产与环境边界声明
- **软件契约与逻辑验证**：已在软件层面完整建立结构化纸单强校验、逐字段权威比对、外部正式凭证回执闭环与全生命周期双签解除演练。
- **物理与生产边界（UNVERIFIED）**：物理打印机实物出纸、纸质留样归档以及跨网络生产环境真实 Medplum/ERPNext 集群联调仍处于 `UNVERIFIED`，严格受 `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 门禁约束。
- **交付状态**：本任务保持 `AWAITING_VALIDATION`，等待下一任独立 AI（非实施主体）执行第八轮独立技术复审（VR-029508），严禁实施者自签验收。
