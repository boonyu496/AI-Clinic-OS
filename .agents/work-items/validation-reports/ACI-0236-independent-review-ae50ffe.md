# ACI-0236 独立复核 — VR-023601

- 复核者：`codex@host`，非实施者 `cursor@host`
- 时间：2026-09-18 19:19 GMT+8
- 结论：**FAIL / REQUEST_CHANGES**；工单保持 `AWAITING_VALIDATION`；证据上限仍为 `TESTED`，不得合入、push、部署或称生产就绪。
- 固定对象：`candidate/knowledge-phase2-wp21-official` 代码 `ae50ffe0dc1d67b28bfcc52fcc087cb6d28d4489`，直接父 `4ded989b054b60a1cc73e2c2847ee878437933e2`；后续治理 tip `142546a5a0e18d88208c9a41e9b6e921676019e4` 不改变被审代码。独立 worktree `C:\Temp\clinic-aci0236-review-ae50ffe` detached HEAD 核对一致；31 个变更路径与 AgentOutput 逐项一致。主线 `main` 当前不含代码 SHA。

## 阻断项与最小返修合同

1. **P1：未映射 NMPA 身份可被直接冒充为官方合并。** `services/integration/src/domain/knowledge-western-import-entry.ts:742-892` 仅查行的 `dataSource` 枚举、批准文号及 `generatedBy` 字符串，不验证 `NEDL_NMPA_PUBLIC` 对应的 `nedlCode → approvalNumber` 是否存在于显式 `productLinks`。`stage-western-knowledge.ts:93-108` 按可由 payload 自填的 `generatedBy` 分流。独立探针以 `NEDL-UNMAPPED-999`、未登记文号/厂家、伪造 `generatedBy` 调用真实入口，结果 `ok=true`，库中 `DRAFT/STAGED` 行带 `NEDL_NMPA_PUBLIC` 与该文号；这违反 ADR-038 的显式映射边界。`parse_nedl_identity.py:326-333` 还允许无侧车时从 NEDL 摘录直接携入 `approvalNumber`，而 `product_links_by_nedl` 的重复 code (`:84-97`) 后项覆盖前项。最小返修：在 Python 合并器及 TS 持久化入口对 NMPA 字段/数据源实施可信的显式映射核验；无侧车的纯 NEDL 行不应携带未核验批准文号/厂家；重复或冲突 link 拒绝。不要把 `generatedBy` 当来源证明，也不要让真实 794 行固化进 TS。负例：伪造官方 payload、无 link 的批准号、link 文号不符、重复 link、无侧车混入 NMPA 字段，均不产生 release/child；正例：纯 NEDL 与显式映射侧车分别 DRAFT/STAGED。
2. **P1：提交回执丢失被误报为失败审计，原操作结果不明状态未保留。** `services/integration/src/domain/knowledge-western-import-entry.ts:978-1012` 的 `saveStagedRelease` catch 不区分 `KnowledgeWriteOutcomeUnknownError`，直接用原 `auditId` 写 `IMPORT_FAILED`。独立探针令保存事务实际写成后抛结果不明、后续失败审计因同 ID 冲突：外部得到 `KnowledgeImportPersistError`，但 release 与 `KNOWLEDGE_RELEASE_IMPORTED` 已存在。若真实提交结果未定，该路径也可能写下与成功相矛盾的失败审计；CLI `stage-western-knowledge.ts:119-144` 只返失败/退出码 2，容易诱导换 ID 重试。最小返修：在新官方入口的共享持久化 helper 及现有合成同构路径优先传播专用 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN`，保留同一 `releaseId/auditId`，禁止误写失败审计；以原键只读核对成功审计与 release/行，核不实则持续结果不明并阻止新键盲重试。负例：提交已成但回执丢失、提交确实未成但回执丢失、只读核对超时、失败审计写入失败；不得把未知归类为确定失败。
3. **P1：官方来源版本不可追溯，审核者缺乏核验锚点。** `parse_nedl_identity.py:518-529` 仅输出固定 dataset 标签与行，未保留已核验公告 URL、版本或摘录哈希；`knowledge-western-import-entry.ts:895-931` 未传入 sourceUrl/sourceRevision，`knowledge-western-ingestion.ts:678-679` 最终写 `null`。成功探针确认官方 release 两字段皆 `null`。`OFFICIAL_PUBLIC_NOTICE` 与 `NEDL_2026` 因而只是自声明，后续 WP-2.3 审核无法从批次追溯具体公告与摘录。最小返修：为官方 DRAFT 批次保留可审核的权威来源链接/版本与输入摘录哈希（不能将测试夹具当真实公告）；缺失或不可信时明确标记测试/未核验，不得宣称官方已核验。补有/无来源、篡改输入、侧车不同来源的测试；保持 DRAFT 不自动发布。

## 独立验证与边界

- Node 24.19.0、pnpm 11.16.0；在隔离 worktree `install --frozen-lockfile` PASS。系统 Node 18 直接 `corepack` 失败，改用绝对路径 Node 24 运行固定 corepack 和本地工具。
- Python `test_ingestion_scaffold.py`：37 PASS；原定向 Vitest 5 文件 30 PASS；相关 knowledge catalog/review/retrieval 与独立探针合计 6 文件 30 PASS（其中独立探针 2 PASS，意为上述不安全行为可复现，并非安全门禁通过）。Integration `tsc --noEmit`、切片 ESLint/Prettier、治理三检与敏感日志 self-test/scan PASS。
- `git diff --check` 在代码和工具路径无报告；完整提交对 `AI-HANDOFF.md:5323-5371` 报告行尾空白（CRLF/行尾问题），非本次业务阻断项，返修时修正提交质量即可。路径清单 31/31 一致。
- **未验证**：`TEST_DATABASE_URL` 不存在，0058 物理迁移和真 PostgreSQL 提交回执/事务隔离未跑；未跑全量 `pnpm verify`、真实官方 794 行摘录、真实 NMPA/PDF、浏览器 E2E、部署。内存与探针不能升级为真实集成证据。
- 隔离 worktree 已注销，独立探针文件已移除。临时目录 `C:\Temp\clinic-aci0236-review-ae50ffe` 尚剩安装生成的 `node_modules` 空壳/依赖；递归清理命令被执行策略拒绝，未再跨 shell 强删。该残留不是候选的一部分。
- 数据仍属 Integration 知识参考层，非 Medplum 正式处方或 ERP 库存。当前正例固定 DRAFT/STAGED，合成入口定向回归通过；未发现自动审核或发布动作，但上述身份来源、审计结果不明与追溯缺陷阻止验收。

下一步：实施者在受控隔离候选一次性修复上述三项并自测、提交新 exact SHA/父链/变更路径；由非实施者对新 SHA 重审。所有者执行授权不等于最终接受；保持 `AWAITING_VALIDATION`，禁止自行签署、merge、push、deploy。
