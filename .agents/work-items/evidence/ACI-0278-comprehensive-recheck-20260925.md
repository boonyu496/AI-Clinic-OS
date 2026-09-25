# ACI-0278 综合复查记录（2026-09-25）

- 执行身份：`codex@host`，也是本候选的软件返修实施者。本记录为重新展开的完整链路自查和辅助 AI 对抗核查，**不是非实施者独立 ValidationReport，也不是最终验收**。
- exact 候选：`f384115168e34d471f48cb65704c652599a6db95`；父提交：`180a47e0a6c2ff404de4b7144f78568d077afcbb`。在新建 `C:\Temp\aci0278-full-review-f384115-20260925` 中以干净 detached HEAD 检出。共享主树已有 VR-027811/VR-027812 与交接改动，未切换、重置或覆盖。
- 综合结论：**FAIL / REQUEST_CHANGES（对 ACI-0278 整体交付而言）**。此前 `VR-027812` 的 `CONDITIONAL_PASS` 仅覆盖已列的软件返修/离线检查；本次扩大到多行处方、部分外部成功、改稿恢复、并发和付款重放异载荷，发现下列可复现阻断。旧现场回执本身也未通过新验证器。
- 权威状态：WorkItem `AWAITING_VALIDATION`；§13.1-03 `UNVERIFIED_REAL_INTEGRATION / WITHHELD`；整体 `GO_LIVE_WITHHELD`。本记录不改变审批或授权。

## 已核对的范围和证据等级

- 工单、任务请求、所有者执行授权、AGENTS、文档索引与 BASELINE 的集成/审计合同、历轮 VR-027801～VR-027812、原始回执、主证据、现场签署包状态、候选代码及其路由→仓储→Medplum→审计调用链均已对照。`docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md` §13.1-03 仍为 WITHHELD；本轮没有把旧报告的局部通过升级为实机通过。
- exact SHA/父 SHA、18/18 `changed_paths`、WorkItem/TaskRequest/AgentOutput 自哈希 3/3、AgentOutput 证据引用 4/4、清单文件字节哈希 12/12 与 `git diff --check` 均通过。上述哈希只证明候选与归档一致，不证明来源或业务语义。
- 新 detached worktree 中 `corepack pnpm install --frozen-lockfile` 通过（267 包）；`corepack pnpm verify` 通过（Integration 1448 通过/36 跳过，Doctor Web 267 通过；治理、敏感日志、格式、Lint、类型、依赖审计、构建均通过）。验证器 `--self-test` 36 负例/3 正例通过；旧回执 `--verify-raw-receipts` 按预期退出 1、`FAIL_RAW_RECEIPTS_INVALID`，包括两笔临床 HTTP 503 与五笔缺逐笔读回。
- 对抗代码探针执行候选真实路由/仓储/Medplum 网关类，以内存 SQL/FHIR 模拟异常和并发；不等同真实 PostgreSQL、真实 Medplum 或双机 E2E。回执篡改探针只改系统临时副本并重算其清单哈希；候选归档未动。本轮未连接双机、部署、合入、推送或写入真实患者数据。

## 阻断发现与一次性返修要求

### F1 [P1] 外部成功后本地失败，原键可把旧正式药嘱绑定到已改稿处方

- 代码：`services/integration/src/adapters/medplum/medplum-clinical-gateway.ts:2339-2349` 仅按 tag 幂等键命中即返回 ID；`services/integration/src/routes/prescriptions.ts:741-762` 先写 Medplum、再本地签署；`services/integration/src/database/prescription-draft-repository.ts:434-450` 将返回 ID 绑定当前草稿。网关未核对医生、草稿版本/内容哈希、逐行身份和签署确认。
- 合成复现：处方药品 A 已写 Medplum，本地签署 `UPDATE` 注入失败，草稿仍 DRAFT；合法修改为 B 并重新完成安全核对后，用原键重试。实际第二次 HTTP 200 / 本地 SIGNED，响应药品 B，却绑定原药品 A 的 `MedicationRequest/mr-1`，并追加签署 SUCCEEDED。正式临床事实与签署草稿发生错配。
- 最小修复：在首次外部副作用前持久化不可变操作意图，绑定 tenant/clinic、Encounter/Patient、医生、草稿版本及规范化内容哈希、签署确认和原键；重试逐项比对，不一致返回冲突，不能借原键复用旧药嘱。增加“FHIR 成功—本地失败—改稿—原键重试”负例；必须证明没有错误签署、错误 ID 绑定或成功审计。

### F2 [P1] 多行处方部分同步后，同键重试可将缺行处方标为 SIGNED

- 代码：同一网关 `:2346-2349` 在查到任意一条原键药嘱时提前返回；`:2353-2401` 逐条普通创建。路由 `prescriptions.ts:753-779` 不要求返回 ID 数量及内容与草稿行完全一致即可签署并审计成功。
- 合成复现：两条处方中第一条创建成功、第二条失败；首次 HTTP 502、本地 DRAFT、FHIR 仅一条。原键重试得到 HTTP 200、本地 SIGNED、响应处方两行但 `medicationRequestIds` 仅一项，FHIR 仍只有第一条，随后记录 SUCCEEDED。
- 最小修复：给每条药嘱稳定且受作用域约束的身份；对恢复读回的行数、内容、主体逐项比对，只补缺失行；未确认全部正式药嘱一致之前禁止 SIGNED/SUCCEEDED。增加第一条成功/第二条失败及重试、错误行内容与重复行的负例。

### F3 [P1] 同键并发签署可创建重复正式药嘱

- 代码：网关 `:2333-2354` 查询后普通创建，Medplum transport `:421` 使用无条件 `createResource`；仓储 `prescription-draft-repository.ts:492-495` 读取无行锁，`:434-439` UPDATE 无状态/版本 CAS；外部同步发生在仓储事务前。
- 合成并发探针让两次查询同时见空：两次同键调用分别得到 `mr-1`、`mr-2`，创建 2 条带相同 `key:0` identifier 的正式药嘱。真实 Medplum 并发压测未执行，但代码没有可靠序列化或条件创建保护。
- 最小修复：持久化操作占用/串行化与逐行条件创建或等效受控事务机制；不能仅给本地 UPDATE 加锁。增加并发同键/超时后成功/重试测试，实际 Medplum 读回必须只有一组正式药嘱。

### F4 [P1] 回执验证器可接受同键异金额及伪造的逐笔读回

- 代码：`infra/operations/dual-host-integration/verify-dual-host-integration-reconciliation.mjs:1516-1635` 核对操作名、键、路径、HTTP 200、原单据 ID 及水位数值，但未把各笔请求 body 与首次执行载荷、审计终态绑定；`:1559-1582` 只要求逐笔 before/after 都等于一个最终水位。自测会把旧 503 在临时副本改写为合成 200 并复制最终水位。
- 对抗复现：仅在临时副本按自测造出 5 笔 200，再将付款重放请求 `amountMinor` 从 100 改 9999；响应仍是原金额 100 和原付款单。重算清单两处 SHA-256 后，`--verify-raw-receipts <temp>` 仍退出 0，`ok=true / SYNTHETIC_RAW_RECEIPTS_CONSISTENT / sourceVerification=UNVERIFIED`。原 Integration 快照仍含 `PRESCRIPTION_SIGN:FAILED`，也未阻止通过。
- 最小修复：固定首次请求与重放的规范化请求哈希/原键、金额/药嘱/库存关键字段及原响应；每笔读回包含来源、采集时间、操作关联和原始查询结果，与审计终态及正式资源交叉核对。加入重算哈希后异金额、旧 FAILED 审计、复制最终水位的负例。离线自洽仍只能输出 `sourceVerification=UNVERIFIED`；真实来源需非实施者双机读回。

### F5 [P2] 重复不合法重放把原本 409 掩盖成审计 503

- 新保护位于 `prescription-draft-repository.ts:383-395`、`encounter-note-repository.ts:409-420`；路由 `prescriptions.ts:782-795` 每次追加 FAILED；审计仓储 `clinical-record-audit-repository.ts:41-48` 仅对 SUCCEEDED 复用；迁移 `0011_create_note_confirmation_correction.sql:85-88` 对同操作同终态 FAILED 也设唯一约束。
- 合成探针：已签处方用另一位医生和原键连续请求，第一次 HTTP 409 `IDEMPOTENCY_KEY_REUSED`，第二次 HTTP 503 `PRESCRIPTION_AUDIT_FAILED`。这既掩盖稳定业务冲突，也无法为第二次敏感尝试新增审计事实。
- 最小修复：为每次拒绝写可区分、追加式的失败审计，或严格限定匹配后复用既有失败终态；真正审计不可用仍须 503 失败关闭。测试连续异主体、异确认文本和真实审计故障。

### F6 [P2] 主证据文本仍将历史失败判为 PASS

- `ACI-0278-dual-host-integration-reconciliation.md:121-122` 把病历和签方的 HTTP 503 标成 `PASS`；`:187-196` 保存旧验证器 `ok=true`，而当前候选对同一归档退出 1。AgentOutput 仍引用该主证据。新的返修记录承认旧回执无效，但未更正主证据的当前叙述。
- 最小修复：保留原始回执字节不变；将主证据清楚标注为历史运行与 **FAIL**，同步解释新旧验证器版本和未闭环项目，避免把“无重复单据”写成“5/5 成功重放”。权威 field pack 与签署包继续 WITHHELD。

### G1 [P2] 受控路径清单未覆盖候选合同文档

- WorkItem `ACI-0278.json` 的 `allowed_paths` 列出 `docs/26-*`，候选实际还修改 `docs/05-INTEGRATION-CONTRACT.md` 与 `docs/10-AUDIT-SPEC.md`。`changed_paths` 本身 18/18 准确，但范围声明不完整。
- 最小修复：在新的受控返修范围中明确纳入两份 BASELINE 文档并由合适主体确认，或把其变更独立处理；保持既有报告与历史哈希不可覆写。

## 未完成门禁与通过标准

1. 先一次性修复 F1～F5 并用新的 exact SHA 冻结候选；对 F1～F3 用真实 PostgreSQL/Medplum 或等价的正式集成测试补足合成探针边界，特别核实部分成功、异载荷恢复和并发只创建一组正式药嘱。修复 F4/F6/G1 后重跑全仓门禁、逐项对抗负例和治理哈希。
2. 由**非本候选实施者**重新进行代码及证据独立复核。`VR-027812` 的条件通过不能覆盖本次扩展发现，也不能当作整项工单通过。
3. 只有在另行受控的双机合成运行中部署新候选并取得 5/5 HTTP 200 原键同载荷回放、逐笔原始读回/审计、库存零二次扣减及 Medplum/Integration/ERP 对账，再由另一主体独立核验来源，才可讨论 §13.1-03。真实患者试点的其他人类与现场门禁仍分别保留。

无法给出“保证绝无问题”的承诺；本轮复查给出的是已检查范围、可重复的失败条件及尚未执行的真实外部验证。
